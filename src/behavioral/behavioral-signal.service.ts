/**
 * BehavioralSignalService
 *
 * Derives behavioral patterns from existing task/habit data already stored in
 * Supabase. Runs 5 parallel queries, upserts results into behavioral_profiles.
 *
 * Called by:
 *  - ProactiveSchedulerService (Sunday 06:00 UTC cron)
 *  - BehavioralController (GET /behavioral/profile — on-demand refresh)
 */
import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';

export interface UserBehaviorProfile {
  /** Hours (0-23) where task completion rate > 70% */
  preferred_hours: number[];
  /** Hours (0-23) where task completion rate < 30% */
  skip_hours: number[];
  /** Day-of-week numbers (0=Sun) where completion rate < 40% */
  skip_days: number[];
  /** Whether the user can reliably complete high-energy tasks */
  high_energy_viable: boolean;
  /**
   * Average days between milestone creation date and completion_at.
   * Negative = ahead of schedule. Positive = behind schedule.
   */
  avg_completion_day_offset: number;
  /** taskId → current 7-day rolling streak count */
  habit_streaks: Record<string, number>;
  /** Number of tasks/habits analysed — profile is reliable only when >= 10 */
  sample_size: number;
  computed_at: string;
}

@Injectable()
export class BehavioralSignalService {
  private readonly logger = new Logger(BehavioralSignalService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /**
   * Run all 5 signal queries in parallel and return a UserBehaviorProfile.
   * Does NOT write to DB — caller decides whether to persist.
   */
  async analyzeUserPatterns(userId: string): Promise<UserBehaviorProfile> {
    const [hourResult, dowResult, energyResult, habitResult, velocityResult] =
      await Promise.allSettled([
        this.queryHourlyCompletion(userId),
        this.queryDowCompletion(userId),
        this.queryEnergyCompletion(userId),
        this.queryHabitStreaks(userId),
        this.queryVelocityBaseline(userId),
      ]);

    // ── Hour-of-day completion ────────────────────────────────────────────
    let preferred_hours: number[] = [];
    let skip_hours: number[] = [];
    let sampleFromHours = 0;
    if (hourResult.status === 'fulfilled') {
      const rows = hourResult.value;
      sampleFromHours = rows.reduce((s, r) => s + r.total, 0);
      for (const r of rows) {
        if (r.total < 3) continue; // too few data points
        if (r.rate >= 0.7) preferred_hours.push(r.hour);
        else if (r.rate < 0.3) skip_hours.push(r.hour);
      }
    }

    // ── Day-of-week completion ────────────────────────────────────────────
    let skip_days: number[] = [];
    if (dowResult.status === 'fulfilled') {
      for (const r of dowResult.value) {
        if (r.total < 3) continue;
        if (r.rate < 0.4) skip_days.push(r.dow);
      }
    }

    // ── Energy level viability ────────────────────────────────────────────
    let high_energy_viable = true;
    if (energyResult.status === 'fulfilled') {
      const highRow = energyResult.value.find((r) => r.level === 'high');
      if (highRow && highRow.total >= 3) {
        high_energy_viable = highRow.rate > 0.6;
      }
    }

    // ── Habit streaks ─────────────────────────────────────────────────────
    let habit_streaks: Record<string, number> = {};
    if (habitResult.status === 'fulfilled') {
      habit_streaks = habitResult.value;
    }

    // ── Velocity baseline ─────────────────────────────────────────────────
    let avg_completion_day_offset = 0;
    if (velocityResult.status === 'fulfilled') {
      avg_completion_day_offset = velocityResult.value;
    }

    return {
      preferred_hours,
      skip_hours,
      skip_days,
      high_energy_viable,
      avg_completion_day_offset,
      habit_streaks,
      sample_size: sampleFromHours,
      computed_at: new Date().toISOString(),
    };
  }

  /**
   * Compute and persist behavioral profile for a user.
   * Skips if fewer than 10 tasks are available (no reliable signal).
   */
  async computeAndPersist(userId: string): Promise<boolean> {
    // Quick count guard — don't waste compute on brand-new users
    const { count } = await this.supabase.admin
      .from('tasks')
      .select('task_id', { count: 'exact', head: true })
      .eq('user_id', userId);

    if (!count || count < 10) {
      this.logger.debug(
        `BehavioralSignal: user=${userId} has only ${count ?? 0} tasks — skipping`,
      );
      return false;
    }

    const profile = await this.analyzeUserPatterns(userId);

    await this.supabase.admin
      .from('behavioral_profiles')
      .upsert(
        {
          user_id: userId,
          preferred_hours: profile.preferred_hours,
          skip_hours: profile.skip_hours,
          skip_days: profile.skip_days,
          high_energy_viable: profile.high_energy_viable,
          avg_completion_day_offset: profile.avg_completion_day_offset,
          habit_streaks: profile.habit_streaks,
          sample_size: profile.sample_size,
          last_computed_at: profile.computed_at,
        },
        { onConflict: 'user_id' },
      );

    this.logger.log(
      `BehavioralSignal: persisted profile for user=${userId} sample=${profile.sample_size}`,
    );
    return true;
  }

  /**
   * Load the most recently persisted profile from DB (no recompute).
   * Returns null if no profile exists yet.
   */
  async loadProfile(userId: string): Promise<UserBehaviorProfile | null> {
    const { data } = await this.supabase.admin
      .from('behavioral_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (!data) return null;

    const row = data as {
      preferred_hours: number[];
      skip_hours: number[];
      skip_days: number[];
      high_energy_viable: boolean;
      avg_completion_day_offset: number;
      habit_streaks: Record<string, number>;
      sample_size: number;
      last_computed_at: string;
    };

    return {
      preferred_hours: row.preferred_hours ?? [],
      skip_hours: row.skip_hours ?? [],
      skip_days: row.skip_days ?? [],
      high_energy_viable: row.high_energy_viable ?? true,
      avg_completion_day_offset: row.avg_completion_day_offset ?? 0,
      habit_streaks: row.habit_streaks ?? {},
      sample_size: row.sample_size ?? 0,
      computed_at: row.last_computed_at,
    };
  }

  // ── Private query helpers ────────────────────────────────────────────────

  private async queryHourlyCompletion(
    userId: string,
  ): Promise<Array<{ hour: number; rate: number; total: number }>> {
    // Using Supabase RPC isn't set up for this — raw SQL via rpc or fallback
    // to client-side aggregation from the last 90 days of tasks.
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 90);

    const { data, error } = await this.supabase.admin
      .from('tasks')
      .select('due_at, status')
      .eq('user_id', userId)
      .neq('task_type', 'HABIT')
      .not('due_at', 'is', null)
      .gte('due_at', cutoff.toISOString())
      .in('status', ['DONE', 'SKIPPED']);

    if (error || !data) return [];

    // Aggregate client-side
    const byHour = new Map<number, { done: number; skipped: number }>();
    for (const row of data as Array<{ due_at: string; status: string }>) {
      const hour = new Date(row.due_at).getUTCHours();
      if (!byHour.has(hour)) byHour.set(hour, { done: 0, skipped: 0 });
      const bucket = byHour.get(hour)!;
      if (row.status === 'DONE') bucket.done++;
      else bucket.skipped++;
    }

    return Array.from(byHour.entries()).map(([hour, { done, skipped }]) => ({
      hour,
      rate: done / (done + skipped),
      total: done + skipped,
    }));
  }

  private async queryDowCompletion(
    userId: string,
  ): Promise<Array<{ dow: number; rate: number; total: number }>> {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 90);

    const { data, error } = await this.supabase.admin
      .from('tasks')
      .select('due_at, status')
      .eq('user_id', userId)
      .neq('task_type', 'HABIT')
      .not('due_at', 'is', null)
      .gte('due_at', cutoff.toISOString())
      .in('status', ['DONE', 'SKIPPED']);

    if (error || !data) return [];

    const byDow = new Map<number, { done: number; skipped: number }>();
    for (const row of data as Array<{ due_at: string; status: string }>) {
      const dow = new Date(row.due_at).getUTCDay();
      if (!byDow.has(dow)) byDow.set(dow, { done: 0, skipped: 0 });
      const bucket = byDow.get(dow)!;
      if (row.status === 'DONE') bucket.done++;
      else bucket.skipped++;
    }

    return Array.from(byDow.entries()).map(([dow, { done, skipped }]) => ({
      dow,
      rate: done / (done + skipped),
      total: done + skipped,
    }));
  }

  private async queryEnergyCompletion(
    userId: string,
  ): Promise<Array<{ level: string; rate: number; total: number }>> {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 90);

    const { data, error } = await this.supabase.admin
      .from('tasks')
      .select('energy_level_required, status')
      .eq('user_id', userId)
      .neq('task_type', 'HABIT')
      .not('energy_level_required', 'is', null)
      .gte('created_at', cutoff.toISOString())
      .in('status', ['DONE', 'SKIPPED']);

    if (error || !data) return [];

    const byLevel = new Map<string, { done: number; skipped: number }>();
    for (const row of data as Array<{
      energy_level_required: string;
      status: string;
    }>) {
      const level = row.energy_level_required;
      if (!byLevel.has(level)) byLevel.set(level, { done: 0, skipped: 0 });
      const bucket = byLevel.get(level)!;
      if (row.status === 'DONE') bucket.done++;
      else bucket.skipped++;
    }

    return Array.from(byLevel.entries()).map(([level, { done, skipped }]) => ({
      level,
      rate: done / (done + skipped),
      total: done + skipped,
    }));
  }

  private async queryHabitStreaks(
    userId: string,
  ): Promise<Record<string, number>> {
    // Get the last 7 days of habit logs
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 7);
    const cutoffDate = cutoff.toISOString().split('T')[0];

    const { data, error } = await this.supabase.admin
      .from('habit_logs')
      .select('task_id, logged_date')
      .eq('user_id', userId)
      .gte('logged_date', cutoffDate)
      .order('logged_date', { ascending: false });

    if (error || !data) return {};

    // Count consecutive days per task (simplified: count unique days logged in window)
    const byTask = new Map<string, Set<string>>();
    for (const row of data as Array<{ task_id: string; logged_date: string }>) {
      if (!byTask.has(row.task_id)) byTask.set(row.task_id, new Set());
      byTask.get(row.task_id)!.add(row.logged_date);
    }

    const streaks: Record<string, number> = {};
    for (const [taskId, days] of byTask.entries()) {
      streaks[taskId] = days.size; // days logged in last 7 days
    }
    return streaks;
  }

  private async queryVelocityBaseline(userId: string): Promise<number> {
    // Average days between milestone week_start and completed_at
    const { data, error } = await this.supabase.admin
      .from('milestones')
      .select('week_start_date, completed_at')
      .eq('user_id', userId)
      .eq('completed', true)
      .not('completed_at', 'is', null)
      .not('week_start_date', 'is', null)
      .order('completed_at', { ascending: false })
      .limit(20);

    if (error || !data || data.length === 0) return 0;

    const offsets = (
      data as Array<{ week_start_date: string; completed_at: string }>
    ).map((row) => {
      const start = new Date(row.week_start_date).getTime();
      const done = new Date(row.completed_at).getTime();
      return (done - start) / 86_400_000; // days
    });

    const avg = offsets.reduce((s, v) => s + v, 0) / offsets.length;
    // Shift by 3.5 (mid-week baseline) so negative = ahead, positive = behind
    return Math.round((avg - 3.5) * 10) / 10;
  }
}
