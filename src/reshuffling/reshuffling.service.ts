import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import { CalendarService } from '../calendar/calendar.service.js';
import { StagnationService } from './stagnation.service.js';
import { ConstraintService } from './constraint.service.js';
import {
  MILESTONE_PRIORITY_RANK_SYSTEM,
  buildMilestonePriorityRankMessage,
} from '../llm/prompts/milestone-priority-rank.prompt.js';
import {
  DAILY_SCHEDULE_SYSTEM,
  buildDailyScheduleMessage,
} from '../llm/prompts/daily-schedule.prompt.js';
import type {
  ReshuffleProposal,
  WeeklyPlanSnapshot,
  MilestoneSummary,
  ReshuffleChanges,
  ScheduledBlockProposal,
} from './interfaces/reshuffle.interface.js';

// Average milestones per week used for capacity estimation
const AVG_MILESTONES_PER_WEEK = 3;

@Injectable()
export class ReshufflingService {
  private readonly logger = new Logger(ReshufflingService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
    private readonly calendar: CalendarService,
    private readonly stagnation: StagnationService,
    private readonly constraints: ConstraintService,
  ) {}

  // ── Strategic Reshuffle ──────────────────────────────────────────────────

  /**
   * 5-step hybrid pipeline:
   *  1. Rule-based state analysis  (<100ms)
   *  2. Constraint collection       (<200ms)
   *  3. Constraint solver / COMPRESS (<500ms)
   *  4. LLM priority ranking        (~1-2s)
   *  5. Build proposal + persist
   *
   * Does NOT apply the plan. Returns a proposal for user approval.
   */
  async strategicReshuffle(
    goalId: string,
    userId: string,
    reason: string,
  ): Promise<ReshuffleProposal> {
    // ── Step 1: State analysis ─────────────────────────────────────────────
    const stagnationAnalysis = await this.stagnation.analyze(goalId, userId);
    this.logger.log(
      `[reshuffle] goal=${goalId} severity=${stagnationAnalysis.severity} ` +
        `remaining=${stagnationAnalysis.remaining_milestones} output_first=${stagnationAnalysis.output_first_mode}`,
    );

    // ── Step 2: Constraint collection ──────────────────────────────────────
    const [hard, soft] = await Promise.all([
      this.constraints.collectHard(goalId, userId),
      this.constraints.collectSoft(userId),
    ]);

    // ── Step 3: Load goal + pending milestones ──────────────────────────────
    const { data: goalData } = await this.supabase.admin
      .from('user_goals')
      .select('title, domain, subdomain, target_date, start_date')
      .eq('id', goalId)
      .single();

    const goal = goalData as {
      title: string;
      domain: string;
      subdomain: string | null;
      target_date: string;
      start_date: string;
    } | null;

    if (!goal) throw new NotFoundException('Goal not found');

    const pendingMilestones = await this.loadPendingMilestones(goalId, userId);
    if (pendingMilestones.length === 0) {
      throw new BadRequestException('No pending milestones to reshuffle');
    }

    // Old plan snapshot (current week assignments)
    const oldPlan = this.buildPlanSnapshot(pendingMilestones);

    // ── Step 4: LLM priority ranking ────────────────────────────────────────
    const today = new Date();
    const daysRemaining = Math.max(
      1,
      Math.ceil((hard.deadline.getTime() - today.getTime()) / 86_400_000),
    );

    const rankedIds = await this.rankByPriority({
      goalTitle: goal.title,
      domain: goal.domain,
      subdomain: goal.subdomain ?? undefined,
      targetDate: goal.target_date,
      daysRemaining,
      reason,
      milestones: pendingMilestones,
    });

    // ── Step 5: Constraint solver (COMPRESS) ────────────────────────────────
    const remainingWeeks = Math.max(1, Math.ceil(daysRemaining / 7));
    const capacity = remainingWeeks * AVG_MILESTONES_PER_WEEK;

    // Apply output-first cap: if output_first_mode, cap to 25% of remaining work
    const effectiveCapacity = stagnationAnalysis.output_first_mode
      ? Math.max(1, Math.ceil(pendingMilestones.length * 0.25))
      : capacity;

    // Order all milestones by LLM ranking
    const ranked = this.applyRanking(pendingMilestones, rankedIds);

    // Split into kept vs dropped
    const kept = ranked.slice(0, effectiveCapacity);
    const dropped = ranked.slice(effectiveCapacity);

    // Redistribute kept milestones across remaining weeks
    const startDate = new Date(goal.start_date);
    const newPlan = this.redistributeToWeeks(
      kept,
      today,
      daysRemaining,
      startDate,
    );

    // Build changes diff (preserved/compressed populated below after movedMs calc)
    const changes: ReshuffleChanges = {
      preserved: [],
      compressed: [],
      dropped: dropped.map((m) => toMilestoneSummary(m)),
    };

    // Simplify: preserved = all kept, compressed = those that changed weeks
    const movedMs = kept.filter((m) => {
      const newWeekMs = newPlan
        .flatMap((w) => w.milestones)
        .find((nm) => nm.id === m.id);
      return newWeekMs && newWeekMs.week_number !== m.week_number;
    });
    changes.compressed = movedMs.map((m) => toMilestoneSummary(m));
    changes.preserved = kept
      .filter((m) => !movedMs.some((mm) => mm.id === m.id))
      .map((m) => toMilestoneSummary(m));

    // LLM explanation for tradeoffs
    const llmExplanation =
      dropped.length > 0
        ? `Dropped ${dropped.length} lower-priority milestone(s) to keep the goal viable within ${daysRemaining} days. ` +
          `Prioritized: ${kept
            .slice(0, 3)
            .map((m) => `"${m.title}"`)
            .join(', ')}.`
        : `Redistributed all ${kept.length} milestones across the remaining ${remainingWeeks} week(s).`;

    const tradeoffs = {
      preserved_outcomes: changes.preserved
        .slice(0, 3)
        .map((m) => `"${m.title}" (week ${m.week_number ?? '?'})`),
      sacrificed: dropped
        .slice(0, 3)
        .map((m) => `"${m.title}" — dropped to preserve deadline`),
      llm_explanation: stagnationAnalysis.output_first_mode
        ? `Output-First Mode activated: only ${effectiveCapacity} milestone(s) can realistically be completed. ` +
          llmExplanation
        : llmExplanation,
    };

    // ── Persist to reshuffle_history ─────────────────────────────────────
    const { data: historyRow, error: histErr } = await this.supabase.admin
      .from('reshuffle_history')
      .insert({
        goal_id: goalId,
        user_id: userId,
        reason,
        strategy: 'COMPRESS',
        old_plan: oldPlan,
        new_plan: newPlan,
        changes,
        tradeoffs,
        llm_reasoning: llmExplanation,
        output_first_mode: stagnationAnalysis.output_first_mode,
        status: 'proposed',
      })
      .select('id, created_at')
      .single();

    if (histErr || !historyRow) {
      this.logger.error(`reshuffle_history insert failed: ${histErr?.message}`);
      throw new Error('Failed to save reshuffle proposal');
    }

    const history = historyRow as { id: string; created_at: string };

    // Store history reference on the goal
    await this.supabase.admin
      .from('user_goals')
      .update({
        proposed_reshuffle_json: {
          history_id: history.id,
          strategy: 'COMPRESS',
          dropped_count: dropped.length,
          kept_count: kept.length,
          output_first_mode: stagnationAnalysis.output_first_mode,
        },
      })
      .eq('id', goalId);

    return {
      history_id: history.id,
      strategy: 'COMPRESS',
      reason,
      old_plan: oldPlan,
      new_plan: newPlan,
      changes,
      tradeoffs,
      output_first_mode: stagnationAnalysis.output_first_mode,
      created_at: history.created_at,
    };
  }

  /**
   * Apply the proposed reshuffle.
   * Then auto-chains plan-week for the current week (Option A).
   *
   * Returns { goal, weekly_schedule }.
   */
  async confirmReshuffle(
    goalId: string,
    userId: string,
  ): Promise<{
    goal: Record<string, unknown>;
    weekly_schedule: ScheduledBlockProposal[];
  }> {
    // Load the proposed reshuffle
    const { data: goalData } = await this.supabase.admin
      .from('user_goals')
      .select('proposed_reshuffle_json, start_date, title, domain, target_date')
      .eq('id', goalId)
      .eq('user_id', userId)
      .single();

    const goal = goalData as {
      proposed_reshuffle_json: { history_id: string } | null;
      start_date: string;
      title: string;
      domain: string;
      target_date: string;
    } | null;

    if (!goal?.proposed_reshuffle_json?.history_id) {
      throw new BadRequestException(
        'No pending reshuffle proposal for this goal',
      );
    }

    const historyId = goal.proposed_reshuffle_json.history_id;

    const { data: histData } = await this.supabase.admin
      .from('reshuffle_history')
      .select('new_plan, changes')
      .eq('id', historyId)
      .single();

    const hist = histData as {
      new_plan: WeeklyPlanSnapshot[];
      changes: {
        dropped: MilestoneSummary[];
        compressed: MilestoneSummary[];
        preserved: MilestoneSummary[];
      };
    } | null;

    if (!hist) throw new NotFoundException('Reshuffle history not found');

    // Apply dropped milestones
    const droppedIds = hist.changes.dropped.map((m) => m.id);
    if (droppedIds.length > 0) {
      await this.supabase.admin
        .from('milestones')
        .update({ status: 'dropped' })
        .in('id', droppedIds)
        .eq('user_id', userId);
    }

    // Apply new week assignments to kept milestones
    for (const week of hist.new_plan) {
      for (const ms of week.milestones) {
        await this.supabase.admin
          .from('milestones')
          .update({
            week_number: week.week_number,
            week_start_date: week.week_start,
            week_end_date: week.week_end,
            status: 'active',
          })
          .eq('id', ms.id)
          .eq('user_id', userId);
      }
    }

    // Upsert weekly_outcomes
    for (const week of hist.new_plan) {
      await this.supabase.admin.from('weekly_outcomes').upsert(
        {
          goal_id: goalId,
          user_id: userId,
          week_number: week.week_number,
          week_start: week.week_start,
          week_end: week.week_end,
          status: 'pending',
          milestones_total: week.milestones.length,
          milestones_completed: 0,
        },
        { onConflict: 'goal_id,week_number' },
      );
    }

    // Delete existing scheduled_blocks for weeks affected by the reshuffle (they'll be re-planned)
    const affectedWeekStarts = hist.new_plan.map((w) => w.week_start);
    if (affectedWeekStarts.length > 0) {
      await this.supabase.admin
        .from('scheduled_blocks')
        .delete()
        .eq('goal_id', goalId)
        .in('scheduled_date', this.expandDates(hist.new_plan));
    }

    // Mark history as applied
    await this.supabase.admin
      .from('reshuffle_history')
      .update({ status: 'applied', applied_at: new Date().toISOString() })
      .eq('id', historyId);

    // Clear proposed_reshuffle_json, set last_reshuffle_at
    const { data: updatedGoal } = await this.supabase.admin
      .from('user_goals')
      .update({
        proposed_reshuffle_json: null,
        last_reshuffle_at: new Date().toISOString(),
        stagnation_flagged_at: null,
      })
      .eq('id', goalId)
      .select()
      .single();

    // ── Auto-chain: plan-week for the current week ────────────────────────
    let weeklySchedule: ScheduledBlockProposal[] = [];
    try {
      weeklySchedule = await this.planWeek(goalId, userId);
    } catch (err) {
      this.logger.warn(`Auto plan-week after confirm failed: ${String(err)}`);
    }

    return {
      goal: (updatedGoal as Record<string, unknown>) ?? {},
      weekly_schedule: weeklySchedule,
    };
  }

  /** Reject the pending proposal — marks it rejected, clears proposed_reshuffle_json. */
  async rejectReshuffle(goalId: string, userId: string): Promise<void> {
    const { data: goalData } = await this.supabase.admin
      .from('user_goals')
      .select('proposed_reshuffle_json')
      .eq('id', goalId)
      .eq('user_id', userId)
      .single();

    const proposed = (
      goalData as {
        proposed_reshuffle_json: { history_id?: string } | null;
      } | null
    )?.proposed_reshuffle_json;

    if (proposed?.history_id) {
      await this.supabase.admin
        .from('reshuffle_history')
        .update({ status: 'rejected' })
        .eq('id', proposed.history_id);
    }

    await this.supabase.admin
      .from('user_goals')
      .update({ proposed_reshuffle_json: null })
      .eq('id', goalId)
      .eq('user_id', userId);
  }

  /** Get the current pending diff (for side-by-side UI display). */
  async getDiff(
    goalId: string,
    userId: string,
  ): Promise<ReshuffleProposal | null> {
    const { data: goalData } = await this.supabase.admin
      .from('user_goals')
      .select('proposed_reshuffle_json')
      .eq('id', goalId)
      .eq('user_id', userId)
      .single();

    const proposed = (
      goalData as {
        proposed_reshuffle_json: { history_id?: string } | null;
      } | null
    )?.proposed_reshuffle_json;

    if (!proposed?.history_id) return null;

    const { data } = await this.supabase.admin
      .from('reshuffle_history')
      .select('*')
      .eq('id', proposed.history_id)
      .single();

    return data as ReshuffleProposal | null;
  }

  // ── Tactical: Plan Week ──────────────────────────────────────────────────

  /**
   * Plan the current week: take this week's milestones, fetch free slots,
   * call DAILY_SCHEDULE LLM, save scheduled_blocks, return schedule.
   */
  async planWeek(
    goalId: string,
    userId: string,
    overrideWeekStart?: string,
  ): Promise<ScheduledBlockProposal[]> {
    // Determine current week bounds
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let weekStart: Date;
    if (overrideWeekStart) {
      weekStart = new Date(overrideWeekStart + 'T12:00:00Z');
    } else {
      weekStart = new Date(today);
    }
    // Snap to Sunday (matches savePlan week boundaries)
    weekStart.setUTCHours(0, 0, 0, 0);
    weekStart.setUTCDate(weekStart.getUTCDate() - weekStart.getUTCDay());
    const weekEnd = new Date(weekStart);
    weekEnd.setUTCDate(weekStart.getUTCDate() + 6);

    const weekStartStr = weekStart.toISOString().slice(0, 10);
    const weekEndStr = weekEnd.toISOString().slice(0, 10);

    // ── 1. Get this week's milestones ────────────────────────────────────
    const thisWeekMs = await this.loadCurrentWeekMilestones(
      goalId,
      userId,
      weekStartStr,
      weekEndStr,
    );

    if (thisWeekMs.length === 0) {
      this.logger.debug(`planWeek: no milestones for week ${weekStartStr}`);
      return [];
    }

    // ── 2. Get free slots from calendar ──────────────────────────────────
    const freeSlots = await this.calendar.getWeekFreeSlots(
      userId,
      weekStartStr,
      weekEndStr,
    );

    // ── 3. Get soft preferences ───────────────────────────────────────────
    const soft = await this.constraints.collectSoft(userId);

    // ── 4. Call DAILY_SCHEDULE LLM ────────────────────────────────────────
    const userMessage = buildDailyScheduleMessage({
      weekStart: weekStartStr,
      weekEnd: weekEndStr,
      milestones: thisWeekMs.map((m) => ({
        ...m,
        energy_level_required: m.energy_level_required ?? 'medium',
      })),
      freeSlots,
      energyPatterns: soft.energy_patterns,
      workingHours: soft.working_hours,
    });

    let scheduleProposals: ScheduledBlockProposal[] = [];
    try {
      const raw = await this.llm.complete({
        taskType: LlmTaskType.DAILY_SCHEDULE,
        systemPrompt: DAILY_SCHEDULE_SYSTEM,
        userMessage,
        maxTokens: 2048,
      });

      const jsonStr = raw
        .replace(/```json?\n?/g, '')
        .replace(/```/g, '')
        .trim();
      const parsed = JSON.parse(jsonStr) as ScheduledBlockProposal[];
      scheduleProposals = Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      this.logger.error(`DAILY_SCHEDULE LLM failed: ${String(err)}`);
      // Fall back to simple heuristic schedule
      scheduleProposals = this.heuristicSchedule(thisWeekMs, freeSlots);
    }

    // ── 5. Delete existing scheduled_blocks for this week and save new ones ─
    await this.supabase.admin
      .from('scheduled_blocks')
      .delete()
      .eq('goal_id', goalId)
      .eq('user_id', userId)
      .gte('scheduled_date', weekStartStr)
      .lte('scheduled_date', weekEndStr);

    if (scheduleProposals.length > 0) {
      const inserts = scheduleProposals
        .filter((p) => p.milestone_id && p.date && p.start_time && p.end_time)
        .map((p) => ({
          milestone_id: p.milestone_id,
          goal_id: goalId,
          user_id: userId,
          title: p.milestone_title ?? `Work on milestone`,
          scheduled_date: p.date,
          start_time: p.start_time,
          end_time: p.end_time,
          duration_minutes: p.duration_minutes,
          energy_level: p.energy_level ?? 'medium',
        }));

      const { error } = await this.supabase.admin
        .from('scheduled_blocks')
        .insert(inserts);

      if (error) {
        this.logger.error(`scheduled_blocks insert failed: ${error.message}`);
      }
    }

    return scheduleProposals;
  }

  // ── Private helpers ──────────────────────────────────────────────────────

  private async loadPendingMilestones(goalId: string, userId: string) {
    const phaseIds = await this.supabase.admin
      .from('goal_phases')
      .select('id')
      .eq('goal_id', goalId)
      .then((r) => (r.data ?? []).map((p: { id: string }) => p.id));

    const { data } = await this.supabase.admin
      .from('milestones')
      .select(
        'id, title, description, effort_score, estimated_duration_minutes, energy_level_required, week_number, week_start_date, week_end_date, status',
      )
      .eq('user_id', userId)
      .in('phase_id', phaseIds)
      .in('status', ['pending', 'active'])
      .order('week_number', { ascending: true });

    return (data ?? []) as Array<{
      id: string;
      title: string;
      description: string | null;
      effort_score: number;
      estimated_duration_minutes: number;
      energy_level_required: string | null;
      week_number: number | null;
      week_start_date: string | null;
      week_end_date: string | null;
      status: string;
    }>;
  }

  private async loadCurrentWeekMilestones(
    goalId: string,
    userId: string,
    weekStart: string,
    weekEnd: string,
  ) {
    const phaseIds = await this.supabase.admin
      .from('goal_phases')
      .select('id')
      .eq('goal_id', goalId)
      .then((r) => (r.data ?? []).map((p: { id: string }) => p.id));

    const { data } = await this.supabase.admin
      .from('milestones')
      .select(
        'id, title, description, effort_score, estimated_duration_minutes, energy_level_required',
      )
      .eq('user_id', userId)
      .in('phase_id', phaseIds)
      .in('status', ['pending', 'active'])
      // Overlap check: milestone's week window intersects the requested week
      .lte('week_start_date', weekEnd)
      .gte('week_end_date', weekStart);

    return (data ?? []) as Array<{
      id: string;
      title: string;
      description: string | null;
      effort_score: number;
      estimated_duration_minutes: number;
      energy_level_required: string | null;
    }>;
  }

  private buildPlanSnapshot(
    milestones: Awaited<ReturnType<typeof this.loadPendingMilestones>>,
  ): WeeklyPlanSnapshot[] {
    const weekMap = new Map<number, WeeklyPlanSnapshot>();
    for (const m of milestones) {
      const wn = m.week_number ?? 0;
      if (!weekMap.has(wn)) {
        weekMap.set(wn, {
          week_number: wn,
          week_start: m.week_start_date ?? '',
          week_end: m.week_end_date ?? '',
          milestones: [],
        });
      }
      weekMap.get(wn)!.milestones.push(toMilestoneSummary(m));
    }
    return Array.from(weekMap.values()).sort(
      (a, b) => a.week_number - b.week_number,
    );
  }

  private async rankByPriority(params: {
    goalTitle: string;
    domain: string;
    subdomain?: string;
    targetDate: string;
    daysRemaining: number;
    reason: string;
    milestones: Array<{
      id: string;
      title: string;
      description: string | null;
      effort_score: number;
      estimated_duration_minutes: number;
    }>;
  }): Promise<string[]> {
    try {
      const raw = await this.llm.complete({
        taskType: LlmTaskType.MILESTONE_PRIORITY_RANK,
        systemPrompt: MILESTONE_PRIORITY_RANK_SYSTEM,
        userMessage: buildMilestonePriorityRankMessage(params),
        maxTokens: 512,
      });

      const jsonStr = raw
        .replace(/```json?\n?/g, '')
        .replace(/```/g, '')
        .trim();
      const parsed = JSON.parse(jsonStr) as string[];
      if (Array.isArray(parsed)) return parsed;
    } catch (err) {
      this.logger.warn(
        `MILESTONE_PRIORITY_RANK failed, using effort-score fallback: ${String(err)}`,
      );
    }

    // Fallback: sort by effort_score ascending (cheapest wins in a crunch)
    return [...params.milestones]
      .sort((a, b) => a.effort_score - b.effort_score)
      .map((m) => m.id);
  }

  private applyRanking<T extends { id: string }>(
    milestones: T[],
    rankedIds: string[],
  ): T[] {
    const rankMap = new Map(rankedIds.map((id, i) => [id, i]));
    return [...milestones].sort((a, b) => {
      const ra = rankMap.get(a.id) ?? milestones.length;
      const rb = rankMap.get(b.id) ?? milestones.length;
      return ra - rb;
    });
  }

  private redistributeToWeeks(
    milestones: Array<{
      id: string;
      title: string;
      effort_score: number;
      estimated_duration_minutes: number;
      energy_level_required: string | null;
      description: string | null;
      week_number: number | null;
      week_start_date: string | null;
      week_end_date: string | null;
    }>,
    today: Date,
    daysRemaining: number,
    _goalStartDate: Date,
  ): WeeklyPlanSnapshot[] {
    const remainingWeeks = Math.max(1, Math.ceil(daysRemaining / 7));
    const weeks: WeeklyPlanSnapshot[] = [];

    // Snap to Sunday (matches savePlan week boundaries)
    const currentWeekStart = new Date(today);
    currentWeekStart.setUTCHours(0, 0, 0, 0);
    currentWeekStart.setUTCDate(
      currentWeekStart.getUTCDate() - currentWeekStart.getUTCDay(),
    );

    for (let w = 0; w < remainingWeeks; w++) {
      const ws = new Date(currentWeekStart);
      ws.setUTCDate(currentWeekStart.getUTCDate() + w * 7);
      const we = new Date(ws);
      we.setUTCDate(ws.getUTCDate() + 6);
      weeks.push({
        week_number: w + 1,
        week_start: ws.toISOString().slice(0, 10),
        week_end: we.toISOString().slice(0, 10),
        milestones: [],
      });
    }

    // Distribute milestones round-robin across weeks
    milestones.forEach((m, idx) => {
      const weekIdx = idx % remainingWeeks;
      weeks[weekIdx].milestones.push(toMilestoneSummary(m));
    });

    return weeks.filter((w) => w.milestones.length > 0);
  }

  private expandDates(plan: WeeklyPlanSnapshot[]): string[] {
    const dates: string[] = [];
    for (const week of plan) {
      const start = new Date(week.week_start);
      const end = new Date(week.week_end);
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        dates.push(d.toISOString().slice(0, 10));
      }
    }
    return dates;
  }

  /**
   * Mark a scheduled_block as completed and record the completion hour
   * to improve future energy pattern learning.
   */
  async completeBlock(
    blockId: string,
    userId: string,
  ): Promise<Record<string, unknown>> {
    const completedAt = new Date().toISOString();

    const { data: block, error } = await this.supabase.admin
      .from('scheduled_blocks')
      .update({ is_completed: true, completed_at: completedAt })
      .eq('id', blockId)
      .eq('user_id', userId)
      .select(
        'id, milestone_id, goal_id, scheduled_date, start_time, end_time, duration_minutes, energy_level, is_completed, completed_at',
      )
      .single();

    if (error || !block) {
      throw new NotFoundException(
        'Scheduled block not found or not authorised',
      );
    }

    // ── Energy pattern learning ───────────────────────────────────────────
    // Record which hour of the day the user actually completes work.
    // We store the hour in user_profiles.energy_patterns as a frequency map
    // (e.g. { "09": 12, "10": 8, "14": 3 }) for future personalization.
    try {
      const hour = String(new Date(completedAt).getHours()).padStart(2, '0');

      const { data: profile } = await this.supabase.admin
        .from('user_profiles')
        .select('energy_completion_hours')
        .eq('user_id', userId)
        .maybeSingle();

      const existing =
        (profile as { energy_completion_hours?: Record<string, number> } | null)
          ?.energy_completion_hours ?? {};
      existing[hour] = (existing[hour] ?? 0) + 1;

      await this.supabase.admin
        .from('user_profiles')
        .upsert({ user_id: userId, energy_completion_hours: existing });
    } catch (e) {
      this.logger.warn(
        `Energy learning update failed (non-critical): ${String(e)}`,
      );
    }

    return block as Record<string, unknown>;
  }

  /** Simple heuristic schedule when LLM fails: spread milestones across available slots. */
  private heuristicSchedule(
    milestones: Array<{
      id: string;
      title: string;
      estimated_duration_minutes: number;
      energy_level_required: string | null;
    }>,
    freeSlots: Array<{
      date: string;
      start_time: string;
      end_time: string;
      duration_minutes: number;
    }>,
  ): ScheduledBlockProposal[] {
    const result: ScheduledBlockProposal[] = [];
    let slotIdx = 0;

    for (const m of milestones) {
      const needed = Math.min(m.estimated_duration_minutes, 90);
      while (slotIdx < freeSlots.length) {
        const slot = freeSlots[slotIdx];
        if (slot.duration_minutes >= needed) {
          const [h, mi] = slot.start_time.split(':').map(Number);
          const endMin = (h ?? 0) * 60 + (mi ?? 0) + needed;
          const endH = Math.floor(endMin / 60);
          const endMi = endMin % 60;
          result.push({
            milestone_id: m.id,
            milestone_title: m.title,
            date: slot.date,
            start_time: slot.start_time,
            end_time: `${String(endH).padStart(2, '0')}:${String(endMi).padStart(2, '0')}`,
            duration_minutes: needed,
            energy_level: m.energy_level_required ?? 'medium',
            reason: 'Heuristic fallback — first available slot',
          });
          slotIdx++;
          break;
        }
        slotIdx++;
      }
    }
    return result;
  }
}

function toMilestoneSummary(m: {
  id: string;
  title: string;
  effort_score: number;
  energy_level_required?: string | null;
  estimated_duration_minutes: number;
  week_number?: number | null;
  week_start_date?: string | null;
  week_end_date?: string | null;
}): MilestoneSummary {
  return {
    id: m.id,
    title: m.title,
    effort_score: m.effort_score,
    energy_level_required: m.energy_level_required ?? 'medium',
    estimated_duration_minutes: m.estimated_duration_minutes,
    week_number: m.week_number ?? null,
    week_start_date: m.week_start_date ?? null,
    week_end_date: m.week_end_date ?? null,
  };
}
