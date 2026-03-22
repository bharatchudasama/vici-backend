/**
 * VelocityService
 *
 * Computes how fast a user is progressing through a goal's milestones
 * vs the planned schedule, and projects whether the deadline is viable.
 *
 * Called by:
 *  - VelocityController (GET /velocity/:goalId, GET /velocity/all)
 *  - ProactiveSchedulerService (daily 06:30 UTC cron)
 *  - AgentRunnerService (injects context when session has goalId)
 */
import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';

export interface GoalVelocity {
  goalId: string;
  goalTitle: string;
  scheduledMilestonesPerWeek: number;
  actualMilestonesPerWeek: number;
  paceDeltaPercent: number;
  milestonesRemaining: number;
  weeksRemaining: number;
  weeksNeededAtCurrentPace: number;
  isOnTrack: boolean;
  daysAheadOrBehind: number; // negative = behind
  deadlineViable: boolean;
  confidencePercent: number;
}

@Injectable()
export class VelocityService {
  private readonly logger = new Logger(VelocityService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /**
   * Compute velocity for a single goal and persist a snapshot.
   * Returns the computed velocity.
   */
  async computeAndPersist(
    userId: string,
    goalId: string,
  ): Promise<GoalVelocity | null> {
    const velocity = await this.computeVelocity(userId, goalId);
    if (!velocity) return null;

    const today = new Date().toISOString().split('T')[0];
    await this.supabase.admin
      .from('goal_velocity_snapshots')
      .upsert(
        {
          user_id: userId,
          goal_id: goalId,
          snapshot_date: today,
          computed_at: new Date().toISOString(),
          scheduled_per_week: velocity.scheduledMilestonesPerWeek,
          actual_per_week: velocity.actualMilestonesPerWeek,
          pace_delta_percent: velocity.paceDeltaPercent,
          milestones_remaining: velocity.milestonesRemaining,
          weeks_remaining: velocity.weeksRemaining,
          weeks_needed_at_pace: velocity.weeksNeededAtCurrentPace,
          is_on_track: velocity.isOnTrack,
          days_ahead_or_behind: velocity.daysAheadOrBehind,
          deadline_viable: velocity.deadlineViable,
          confidence_percent: velocity.confidencePercent,
        },
        { onConflict: 'goal_id,snapshot_date' },
      );

    return velocity;
  }

  /**
   * Compute velocity without persisting.
   * Returns null if goal doesn't exist or has no milestones.
   */
  async computeVelocity(
    userId: string,
    goalId: string,
  ): Promise<GoalVelocity | null> {
    // Fetch goal + all milestones in a single join
    const [goalResult, milestonesResult] = await Promise.allSettled([
      this.supabase.admin
        .from('user_goals')
        .select('id, title, target_date, created_at')
        .eq('id', goalId)
        .eq('user_id', userId)
        .single(),
      this.supabase.admin
        .from('milestones')
        .select(
          'id, completed, completed_at, week_start_date, week_end_date, goal_phases!inner(goal_id)',
        )
        .eq('goal_phases.goal_id', goalId)
        .eq('user_id', userId),
    ]);

    if (goalResult.status === 'rejected' || goalResult.value.error) return null;
    if (milestonesResult.status === 'rejected' || milestonesResult.value.error) return null;

    const goal = goalResult.value.data as {
      id: string; title: string; target_date: string | null; created_at: string;
    } | null;
    if (!goal) return null;

    const milestones = (milestonesResult.value.data ?? []) as Array<{
      id: string;
      completed: boolean;
      completed_at: string | null;
      week_start_date: string | null;
      week_end_date: string | null;
    }>;

    if (milestones.length === 0) return null;

    const now = new Date();
    const totalMilestones = milestones.length;
    const completedMilestones = milestones.filter((m) => m.completed);
    const remainingMilestones = milestones.filter((m) => !m.completed);
    const sampleSize = completedMilestones.length;

    // ── Scheduled pace: milestones spread over planned timeline ────────────
    const goalStart = new Date(goal.created_at);
    const goalEnd = goal.target_date ? new Date(goal.target_date) : null;
    const plannedWeeks = goalEnd
      ? Math.max(1, (goalEnd.getTime() - goalStart.getTime()) / (7 * 86_400_000))
      : 12; // default 12 weeks if no deadline
    const scheduledPerWeek = totalMilestones / plannedWeeks;

    // ── Actual pace: completed milestones / elapsed weeks ─────────────────
    const elapsedWeeks = Math.max(0.5, (now.getTime() - goalStart.getTime()) / (7 * 86_400_000));
    const actualPerWeek = sampleSize < 2
      ? scheduledPerWeek // not enough data — assume on-track
      : sampleSize / elapsedWeeks;

    // ── Pace delta ────────────────────────────────────────────────────────
    const paceDeltaPercent = scheduledPerWeek > 0
      ? ((actualPerWeek - scheduledPerWeek) / scheduledPerWeek) * 100
      : 0;

    // ── Weeks remaining until deadline ───────────────────────────────────
    const weeksRemaining = goalEnd
      ? Math.max(0, (goalEnd.getTime() - now.getTime()) / (7 * 86_400_000))
      : Infinity;

    // ── Weeks needed at current pace ─────────────────────────────────────
    const weeksNeededAtCurrentPace = actualPerWeek > 0
      ? remainingMilestones.length / actualPerWeek
      : Infinity;

    // ── Days ahead/behind: positive = ahead ──────────────────────────────
    // Compare scheduled completion point vs actual completion point
    const expectedCompletedByNow = scheduledPerWeek * elapsedWeeks;
    const completedDelta = sampleSize - expectedCompletedByNow;
    const daysAheadOrBehind = scheduledPerWeek > 0
      ? (completedDelta / scheduledPerWeek) * 7
      : 0;

    // ── Viability check ───────────────────────────────────────────────────
    const isOnTrack = weeksNeededAtCurrentPace <= weeksRemaining || sampleSize < 3;
    const deadlineViable = !goalEnd || weeksNeededAtCurrentPace <= weeksRemaining * 1.2; // 20% buffer

    // ── Confidence: higher with more data points ──────────────────────────
    const confidencePercent = sampleSize === 0 ? 0
      : sampleSize < 3 ? 30
      : sampleSize < 6 ? 60
      : sampleSize < 10 ? 80
      : 95;

    return {
      goalId: goal.id,
      goalTitle: goal.title,
      scheduledMilestonesPerWeek: Math.round(scheduledPerWeek * 100) / 100,
      actualMilestonesPerWeek: Math.round(actualPerWeek * 100) / 100,
      paceDeltaPercent: Math.round(paceDeltaPercent * 10) / 10,
      milestonesRemaining: remainingMilestones.length,
      weeksRemaining: Math.round(weeksRemaining * 10) / 10,
      weeksNeededAtCurrentPace: Math.round(weeksNeededAtCurrentPace * 10) / 10,
      isOnTrack,
      daysAheadOrBehind: Math.round(daysAheadOrBehind * 10) / 10,
      deadlineViable,
      confidencePercent,
    };
  }

  /**
   * Load the most recent snapshot for a goal (no recompute).
   */
  async loadSnapshot(
    userId: string,
    goalId: string,
  ): Promise<GoalVelocity | null> {
    const { data } = await this.supabase.admin
      .from('goal_velocity_snapshots')
      .select('*')
      .eq('user_id', userId)
      .eq('goal_id', goalId)
      .order('computed_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!data) return null;

    const row = data as {
      goal_id: string;
      scheduled_per_week: number;
      actual_per_week: number;
      pace_delta_percent: number;
      milestones_remaining: number;
      weeks_remaining: number;
      weeks_needed_at_pace: number;
      is_on_track: boolean;
      days_ahead_or_behind: number;
      deadline_viable: boolean;
      confidence_percent: number;
    };

    return {
      goalId: row.goal_id,
      goalTitle: '', // not stored in snapshot
      scheduledMilestonesPerWeek: row.scheduled_per_week,
      actualMilestonesPerWeek: row.actual_per_week,
      paceDeltaPercent: row.pace_delta_percent,
      milestonesRemaining: row.milestones_remaining,
      weeksRemaining: row.weeks_remaining,
      weeksNeededAtCurrentPace: row.weeks_needed_at_pace,
      isOnTrack: row.is_on_track,
      daysAheadOrBehind: row.days_ahead_or_behind,
      deadlineViable: row.deadline_viable,
      confidencePercent: row.confidence_percent,
    };
  }

  /**
   * Load the most recent snapshots for all active goals of a user.
   */
  async loadAllSnapshots(userId: string): Promise<GoalVelocity[]> {
    // Subquery trick: get distinct goal_id with latest snapshot
    const { data } = await this.supabase.admin
      .from('goal_velocity_snapshots')
      .select('*, user_goals!inner(title)')
      .eq('user_id', userId)
      .order('computed_at', { ascending: false });

    if (!data) return [];

    // Deduplicate: keep only latest per goal
    const seen = new Set<string>();
    const snapshots: GoalVelocity[] = [];
    for (const row of data as unknown as Array<{
      goal_id: string;
      scheduled_per_week: number;
      actual_per_week: number;
      pace_delta_percent: number;
      milestones_remaining: number;
      weeks_remaining: number;
      weeks_needed_at_pace: number;
      is_on_track: boolean;
      days_ahead_or_behind: number;
      deadline_viable: boolean;
      confidence_percent: number;
      user_goals: { title: string };
    }>) {
      if (seen.has(row.goal_id)) continue;
      seen.add(row.goal_id);
      snapshots.push({
        goalId: row.goal_id,
        goalTitle: row.user_goals?.title ?? '',
        scheduledMilestonesPerWeek: row.scheduled_per_week,
        actualMilestonesPerWeek: row.actual_per_week,
        paceDeltaPercent: row.pace_delta_percent,
        milestonesRemaining: row.milestones_remaining,
        weeksRemaining: row.weeks_remaining,
        weeksNeededAtCurrentPace: row.weeks_needed_at_pace,
        isOnTrack: row.is_on_track,
        daysAheadOrBehind: row.days_ahead_or_behind,
        deadlineViable: row.deadline_viable,
        confidencePercent: row.confidence_percent,
      });
    }
    return snapshots;
  }
}
