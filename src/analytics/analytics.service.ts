import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';

export interface AnalyticsSnapshot {
  date: string;
  tasks_completed: number;
  tasks_planned: number;
  habits_logged: number;
  milestones_completed: number;
  skill_level_snapshot: number;
  active_streak_days: number;
  growth_score: number;
}

export interface GrowthSummary {
  current_score: number;
  current_streak: number;
  skill_level: number;
  today: AnalyticsSnapshot;
  trend_7day: number[]; // daily scores for last 7 days
  rolling_7day_avg: number;
  score_breakdown: {
    skill_component: number; // 0-40
    task_component: number; // 0-30
    habit_component: number; // 0-20
    milestone_component: number; // 0-10
  };
}

/**
 * AnalyticsService — computes and persists the VICI Growth Score.
 *
 * Growth Score formula (0-100):
 *   skill_component     (0-40): skill_level × 0.40
 *   task_component      (0-30): min(tasks_completed, 5) / 5 × 30
 *   habit_component     (0-20): min(habits_logged, 10) × 2
 *   milestone_component (0-10): min(milestones_completed, 1) × 10
 */
@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /**
   * Compute today's growth snapshot, persist it, and return a full summary.
   */
  async computeAndSave(userId: string): Promise<GrowthSummary> {
    const today = new Date().toISOString().split('T')[0];
    const snapshot = await this.buildSnapshot(userId, today);

    await this.supabase.admin.from('daily_analytics').upsert(
      {
        user_id: userId,
        date: snapshot.date,
        tasks_completed: snapshot.tasks_completed,
        tasks_planned: snapshot.tasks_planned,
        habits_logged: snapshot.habits_logged,
        milestones_completed: snapshot.milestones_completed,
        skill_level_snapshot: snapshot.skill_level_snapshot,
        active_streak_days: snapshot.active_streak_days,
        growth_score: snapshot.growth_score,
        computed_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,date' },
    );

    const history = await this.getHistory(userId, 7);
    const trend7day = history.map((r) => r.growth_score);
    const rolling7dayAvg =
      trend7day.length > 0
        ? Math.round(
            (trend7day.reduce((a, b) => a + b, 0) / trend7day.length) * 10,
          ) / 10
        : 0;

    const breakdown = this.scoreBreakdown(snapshot);

    return {
      current_score: snapshot.growth_score,
      current_streak: snapshot.active_streak_days,
      skill_level: snapshot.skill_level_snapshot,
      today: snapshot,
      trend_7day: trend7day,
      rolling_7day_avg: rolling7dayAvg,
      score_breakdown: breakdown,
    };
  }

  /**
   * Return the cached growth summary for today.
   * If no row exists yet, compute on-demand and save.
   */
  async getGrowthSummary(userId: string): Promise<GrowthSummary> {
    const today = new Date().toISOString().split('T')[0];

    const { data } = await this.supabase.admin
      .from('daily_analytics')
      .select('*')
      .eq('user_id', userId)
      .eq('date', today)
      .single();

    if (!data) {
      return this.computeAndSave(userId);
    }

    const snapshot: AnalyticsSnapshot = {
      date: data['date'] as string,
      tasks_completed: data['tasks_completed'] as number,
      tasks_planned: data['tasks_planned'] as number,
      habits_logged: data['habits_logged'] as number,
      milestones_completed: data['milestones_completed'] as number,
      skill_level_snapshot: data['skill_level_snapshot'] as number,
      active_streak_days: data['active_streak_days'] as number,
      growth_score: Number(data['growth_score']),
    };

    const history = await this.getHistory(userId, 7);
    const trend7day = history.map((r) => r.growth_score);
    const rolling7dayAvg =
      trend7day.length > 0
        ? Math.round(
            (trend7day.reduce((a, b) => a + b, 0) / trend7day.length) * 10,
          ) / 10
        : 0;

    return {
      current_score: snapshot.growth_score,
      current_streak: snapshot.active_streak_days,
      skill_level: snapshot.skill_level_snapshot,
      today: snapshot,
      trend_7day: trend7day,
      rolling_7day_avg: rolling7dayAvg,
      score_breakdown: this.scoreBreakdown(snapshot),
    };
  }

  /**
   * Return daily_analytics rows for the last N days (newest first).
   */
  async getHistory(userId: string, days = 30): Promise<AnalyticsSnapshot[]> {
    const since = new Date();
    since.setDate(since.getDate() - days);
    const sinceStr = since.toISOString().split('T')[0];

    const { data } = await this.supabase.admin
      .from('daily_analytics')
      .select('*')
      .eq('user_id', userId)
      .gte('date', sinceStr)
      .order('date', { ascending: false });

    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      date: r['date'] as string,
      tasks_completed: r['tasks_completed'] as number,
      tasks_planned: r['tasks_planned'] as number,
      habits_logged: r['habits_logged'] as number,
      milestones_completed: r['milestones_completed'] as number,
      skill_level_snapshot: r['skill_level_snapshot'] as number,
      active_streak_days: r['active_streak_days'] as number,
      growth_score: Number(r['growth_score']),
    }));
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private async buildSnapshot(
    userId: string,
    date: string,
  ): Promise<AnalyticsSnapshot> {
    const dayStart = `${date}T00:00:00.000Z`;
    const dayEnd = `${date}T23:59:59.999Z`;

    // Fetch all metrics in parallel
    const [
      profileResult,
      completedResult,
      plannedResult,
      habitsResult,
      milestonesResult,
    ] = await Promise.allSettled([
      this.supabase.admin
        .from('user_profiles')
        .select('skill_level')
        .eq('user_id', userId)
        .single(),

      this.supabase.admin
        .from('tasks')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .not('completed_at', 'is', null)
        .gte('completed_at', dayStart)
        .lte('completed_at', dayEnd),

      this.supabase.admin
        .from('tasks')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .or(`due_at.gte.${dayStart},due_at.is.null`)
        .lte('due_at', dayEnd),

      this.supabase.admin
        .from('habit_logs')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('logged_date', date),

      this.supabase.admin
        .from('milestones')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
        .not('completed_at', 'is', null)
        .gte('completed_at', dayStart)
        .lte('completed_at', dayEnd),
    ]);

    const skillLevel =
      profileResult.status === 'fulfilled'
        ? (((profileResult.value.data as Record<string, unknown> | null)?.[
            'skill_level'
          ] as number | undefined) ?? 10)
        : 10;

    const tasksCompleted =
      completedResult.status === 'fulfilled'
        ? (completedResult.value.count ?? 0)
        : 0;

    const tasksPlanned =
      plannedResult.status === 'fulfilled'
        ? (plannedResult.value.count ?? 0)
        : 0;

    const habitsLogged =
      habitsResult.status === 'fulfilled' ? (habitsResult.value.count ?? 0) : 0;

    const milestonesCompleted =
      milestonesResult.status === 'fulfilled'
        ? (milestonesResult.value.count ?? 0)
        : 0;

    const streak = await this.computeStreak(userId, date);
    const growthScore = this.calculateScore({
      skillLevel,
      tasksCompleted,
      habitsLogged,
      milestonesCompleted,
    });

    return {
      date,
      tasks_completed: tasksCompleted,
      tasks_planned: tasksPlanned,
      habits_logged: habitsLogged,
      milestones_completed: milestonesCompleted,
      skill_level_snapshot: skillLevel,
      active_streak_days: streak,
      growth_score: growthScore,
    };
  }

  private calculateScore(params: {
    skillLevel: number;
    tasksCompleted: number;
    habitsLogged: number;
    milestonesCompleted: number;
  }): number {
    const skill = (params.skillLevel / 100) * 40;
    const tasks = (Math.min(params.tasksCompleted, 5) / 5) * 30;
    const habits = Math.min(params.habitsLogged, 10) * 2;
    const milestones = Math.min(params.milestonesCompleted, 1) * 10;
    return Math.round(skill + tasks + habits + milestones);
  }

  private scoreBreakdown(
    snapshot: AnalyticsSnapshot,
  ): GrowthSummary['score_breakdown'] {
    return {
      skill_component:
        Math.round((snapshot.skill_level_snapshot / 100) * 40 * 10) / 10,
      task_component:
        Math.round((Math.min(snapshot.tasks_completed, 5) / 5) * 30 * 10) / 10,
      habit_component: Math.min(snapshot.habits_logged, 10) * 2,
      milestone_component: Math.min(snapshot.milestones_completed, 1) * 10,
    };
  }

  /**
   * Count consecutive active days ending on `date` (inclusive).
   * An "active" day is any day with a daily_analytics row where
   * tasks_completed + habits_logged + milestones_completed > 0.
   */
  private async computeStreak(userId: string, date: string): Promise<number> {
    try {
      // Look back 90 days max
      const since = new Date(date);
      since.setDate(since.getDate() - 90);
      const sinceStr = since.toISOString().split('T')[0];

      const { data } = await this.supabase.admin
        .from('daily_analytics')
        .select('date, tasks_completed, habits_logged, milestones_completed')
        .eq('user_id', userId)
        .gte('date', sinceStr)
        .lte('date', date)
        .order('date', { ascending: false });

      if (!data || data.length === 0) return 1; // today counts as day 1

      const activeDates = new Set<string>(
        (data as Record<string, unknown>[])
          .filter(
            (r) =>
              (r['tasks_completed'] as number) +
                (r['habits_logged'] as number) +
                (r['milestones_completed'] as number) >
              0,
          )
          .map((r) => r['date'] as string),
      );

      // Walk backwards from date
      let streak = 1; // today always counts (we're computing it)
      const cursor = new Date(date);
      cursor.setDate(cursor.getDate() - 1);

      while (cursor >= since) {
        const d = cursor.toISOString().split('T')[0];
        if (activeDates.has(d)) {
          streak++;
          cursor.setDate(cursor.getDate() - 1);
        } else {
          break;
        }
      }

      return streak;
    } catch (err) {
      this.logger.warn('Streak computation failed', err);
      return 1;
    }
  }
}
