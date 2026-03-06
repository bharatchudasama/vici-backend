import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import type { StagnationAnalysis } from './interfaces/reshuffle.interface.js';

/**
 * StagnationService — rule-based only, no LLM.
 *
 * Stagnation is a "Multi-Missed Deadline State" triggered by ANY of:
 *   1. 4 consecutive scheduled_blocks missed (past due, not completed)
 *   2. Projected completion > 25% past the current week's end date
 *   3. Projected completion > 15% past the hard goal deadline
 *
 * Output-First Mode activates when remaining capacity < 25% of remaining work.
 * In this mode, the reshuffling engine optimises for the closest viable deliverable,
 * not full completion. User is notified that scope will be reduced.
 *
 * Target: <100ms (pure DB queries, no LLM calls).
 */
@Injectable()
export class StagnationService {
  private readonly logger = new Logger(StagnationService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async analyze(goalId: string, userId: string): Promise<StagnationAnalysis> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // ── 1. Load goal ──────────────────────────────────────────────────────
    const { data: goal } = await this.supabase.admin
      .from('user_goals')
      .select('target_date, start_date, created_at')
      .eq('id', goalId)
      .eq('user_id', userId)
      .single();

    const deadline = new Date(
      (goal as { target_date: string } | null)?.target_date ??
        today.toISOString().slice(0, 10),
    );
    const startDate = new Date(
      (goal as { start_date: string } | null)?.start_date ??
        (goal as { created_at: string } | null)?.created_at ??
        today.toISOString().slice(0, 10),
    );
    const totalDurationDays = Math.max(
      1,
      (deadline.getTime() - startDate.getTime()) / 86_400_000,
    );
    const daysElapsed = Math.max(
      1,
      (today.getTime() - startDate.getTime()) / 86_400_000,
    );

    // ── 2. Milestone counts ──────────────────────────────────────────────
    const { data: allMs } = await this.supabase.admin
      .from('milestones')
      .select('id, status, completed, completed_at, week_number, week_end_date')
      .eq('user_id', userId)
      .in('status', ['pending', 'active', 'completed', 'missed'])
      .in(
        'phase_id',
        await this.supabase.admin
          .from('goal_phases')
          .select('id')
          .eq('goal_id', goalId)
          .then((r) => (r.data ?? []).map((p: { id: string }) => p.id)),
      );

    const milestones = (allMs ?? []) as Array<{
      id: string;
      status: string;
      completed: boolean;
      completed_at: string | null;
      week_number: number | null;
      week_end_date: string | null;
    }>;

    const completedMs = milestones.filter(
      (m) => m.status === 'completed' || m.completed,
    );
    const pendingMs = milestones.filter(
      (m) => m.status === 'pending' || m.status === 'active',
    );
    const remainingCount = pendingMs.length;
    const completedCount = completedMs.length;

    // ── 3. Velocity (milestones per day) ────────────────────────────────
    const velocity = daysElapsed > 0 ? completedCount / daysElapsed : 0;

    // ── 4. Projected completion date ─────────────────────────────────────
    let projectedDate: Date | null = null;
    let hardDeadlineSlipPct = 0;
    let weeklySlipPct = 0;

    if (velocity > 0 && remainingCount > 0) {
      const daysToFinish = remainingCount / velocity;
      projectedDate = new Date(today);
      projectedDate.setDate(today.getDate() + Math.ceil(daysToFinish));

      // Slip vs hard deadline
      if (projectedDate > deadline) {
        hardDeadlineSlipPct =
          (projectedDate.getTime() - deadline.getTime()) /
          (totalDurationDays * 86_400_000);
      }
    }

    // ── 5. Current week slip ──────────────────────────────────────────────
    const currentWeekNum = Math.floor(daysElapsed / 7) + 1;
    const currentWeekEnd = new Date(startDate);
    currentWeekEnd.setDate(startDate.getDate() + currentWeekNum * 7 - 1);

    if (projectedDate && projectedDate > currentWeekEnd) {
      const weekDuration = 7 * 86_400_000;
      weeklySlipPct =
        (projectedDate.getTime() - currentWeekEnd.getTime()) / weekDuration;
    }

    // ── 6. Consecutive missed scheduled_blocks ────────────────────────────
    const consecutiveMissed = await this.countConsecutiveMissedBlocks(userId);

    // ── 7. Missed weeks ──────────────────────────────────────────────────
    const missedWeeks = await this.getMissedWeeks(goalId, userId, today);

    // ── 8. Output-first mode: capacity < 25% of remaining work ──────────
    const remainingDays = Math.max(
      0,
      (deadline.getTime() - today.getTime()) / 86_400_000,
    );
    // Estimate capacity assuming avg 1 milestone per working day
    const workingDaysRemaining = remainingDays * (5 / 7);
    const outputFirstMode =
      remainingCount > 0 && workingDaysRemaining < remainingCount * 0.25;

    // ── 9. Determine severity ────────────────────────────────────────────
    const triggers = [
      consecutiveMissed >= 4,
      weeklySlipPct > 0.25,
      hardDeadlineSlipPct > 0.15,
    ];
    const triggerCount = triggers.filter(Boolean).length;

    let severity: StagnationAnalysis['severity'] = 'none';
    if (triggerCount >= 3 || outputFirstMode) severity = 'severe';
    else if (triggerCount === 2) severity = 'moderate';
    else if (triggerCount === 1) severity = 'mild';

    const is_stagnant = severity !== 'none';

    return {
      is_stagnant,
      severity,
      consecutive_missed_blocks: consecutiveMissed,
      velocity_per_day: Math.round(velocity * 100) / 100,
      projected_completion_date:
        projectedDate?.toISOString().slice(0, 10) ?? null,
      weekly_slip_pct: Math.round(weeklySlipPct * 100) / 100,
      hard_deadline_slip_pct: Math.round(hardDeadlineSlipPct * 100) / 100,
      output_first_mode: outputFirstMode,
      missed_weeks: missedWeeks,
      remaining_milestones: remainingCount,
      completed_milestones: completedCount,
    };
  }

  // ── Private helpers ──────────────────────────────────────────────────────

  private async countConsecutiveMissedBlocks(userId: string): Promise<number> {
    const today = new Date().toISOString().slice(0, 10);

    const { data } = await this.supabase.admin
      .from('scheduled_blocks')
      .select('is_completed, scheduled_date')
      .eq('user_id', userId)
      .lt('scheduled_date', today)
      .order('scheduled_date', { ascending: false })
      .limit(20);

    const blocks = (data ?? []) as Array<{ is_completed: boolean }>;

    let count = 0;
    for (const block of blocks) {
      if (!block.is_completed) count++;
      else break; // streak broken
    }
    return count;
  }

  private async getMissedWeeks(
    goalId: string,
    userId: string,
    today: Date,
  ): Promise<number[]> {
    const todayStr = today.toISOString().slice(0, 10);

    const { data } = await this.supabase.admin
      .from('weekly_outcomes')
      .select(
        'week_number, week_end, status, milestones_total, milestones_completed',
      )
      .eq('goal_id', goalId)
      .eq('user_id', userId)
      .lt('week_end', todayStr)
      .order('week_number');

    const weeks = (data ?? []) as Array<{
      week_number: number;
      status: string;
      milestones_total: number;
      milestones_completed: number;
    }>;

    return weeks
      .filter(
        (w) =>
          w.status === 'missed' ||
          (w.milestones_completed < w.milestones_total &&
            w.status !== 'completed'),
      )
      .map((w) => w.week_number);
  }
}
