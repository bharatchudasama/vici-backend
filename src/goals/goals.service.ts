import {
  Injectable,
  Logger,
  NotFoundException,
  InternalServerErrorException,
  BadRequestException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { MemoryService } from '../memory/memory.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import {
  GOAL_VALIDATION_SYSTEM,
  buildGoalValidationUserMessage,
} from '../llm/prompts/goal-validation.prompt.js';
import {
  GOAL_BREAKDOWN_SYSTEM,
  buildGoalBreakdownUserMessage,
} from '../llm/prompts/goal-breakdown.prompt.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import type { CreateGoalDto } from './dto/create-goal.dto.js';
import type { UpdateGoalDto } from './dto/update-goal.dto.js';
import {
  GoalDomain,
  ACTIVE_GOAL_QUOTA,
  type GoalValidationResult,
  type GoalRow,
  type PhaseRow,
  type MilestoneRow,
  type BreakdownPlanJson,
  type GoalDashboardItem,
} from './interfaces/goal.interface.js';

@Injectable()
export class GoalsService {
  private readonly logger = new Logger(GoalsService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
    private readonly memory: MemoryService,
  ) {}

  // ── Unified Create + Stream ────────────────────────────────────────────────
  /**
   * Single SSE generator that:
   *   1. Validates + infers domain (Tier 1 — gpt-4o-mini)
   *   2a. If vague/infeasible: yields a validation_error event and returns.
   *   2b. If valid: enforces quota, saves goal, yields goal_created event,
   *       then immediately streams the AI breakdown (Tier 3 — Haiku).
   *
   * Event types emitted:
   *   {type:'validating'}                           — optional progress signal
   *   {type:'validation_error', code, ...fields}    — goal rejected; stream ends
   *   {type:'goal_created', goal:{...GoalRow}}      — goal saved; breakdown starts
   *   {type:'token', text}                          — live LLM token
   *   {type:'done', phases:[...]}                   — final persisted plan
   *   {type:'error', message}                       — unexpected server error
   */
  async *createAndStream(
    user: AuthUser,
    dto: CreateGoalDto,
  ): AsyncGenerator<Record<string, unknown>, void, unknown> {
    // Compute today once — used for validation, deadline inference, and breakdown
    const todayDate = new Date();
    const todayIso = todayDate.toISOString().slice(0, 10);

    // ── 1. Validate + infer domain + extract deadline (single Tier 1 call) ─
    yield { type: 'validating' };

    let validation: GoalValidationResult;
    try {
      validation = await this.validateAndInferGoal(
        dto.title,
        dto.description,
        dto.target_date,
        '', // Mem0 context injected in Sprint 2
        todayIso,
      );
    } catch (err) {
      this.logger.error(`Validation LLM call failed: ${String(err)}`);
      yield {
        type: 'error',
        message: 'Goal validation service unavailable. Please try again.',
      };
      return;
    }

    // ── 2. Gate: reject vague goals ───────────────────────────────────────
    if (!validation.is_clear) {
      yield {
        type: 'validation_error',
        code: 'GOAL_TOO_VAGUE',
        message:
          'Your goal needs more specificity. Try one of these or write your own:',
        options: [
          ...(validation.clarification_options ?? []),
          'Let me specify something else',
        ],
      };
      return;
    }

    // ── 3. Gate: reject genuinely infeasible goals ────────────────────────
    if (!validation.is_feasible) {
      yield {
        type: 'validation_error',
        code: 'GOAL_NOT_FEASIBLE',
        reason: validation.infeasibility_reason,
        suggestion: validation.infeasibility_suggestion,
      };
      return;
    }

    // ── 4. Resolve target_date (user-provided → inferred → 90-day default) ─
    let resolvedTargetDate: string;
    if (dto.target_date) {
      resolvedTargetDate = dto.target_date;
    } else if (validation.inferred_target_date) {
      resolvedTargetDate = validation.inferred_target_date;
      this.logger.log(
        `Deadline inferred from goal text: ${resolvedTargetDate}`,
      );
    } else {
      const fallback = new Date(todayDate);
      fallback.setDate(fallback.getDate() + 90);
      resolvedTargetDate = fallback.toISOString().slice(0, 10);
      this.logger.log(
        `No deadline found — defaulting to 90 days: ${resolvedTargetDate}`,
      );
    }

    // ── 5. Enforce active goal quota ──────────────────────────────────────
    const limit = ACTIVE_GOAL_QUOTA[user.subscription_tier] ?? Infinity;
    if (isFinite(limit)) {
      const { count, error: countErr } = await this.supabase.admin
        .from('user_goals')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('status', 'active');

      if (countErr) {
        yield {
          type: 'error',
          message: 'Failed to check goal quota. Please try again.',
        };
        return;
      }

      if ((count ?? 0) >= limit) {
        yield {
          type: 'validation_error',
          code: 'QUOTA_EXCEEDED',
          message: `You've reached the active goal limit. Upgrade to Pro for unlimited goals.`,
        };
        return;
      }
    }

    // ── 6. Persist goal to DB ─────────────────────────────────────────────
    const { data: goalRow, error: insertErr } = await this.supabase.admin
      .from('user_goals')
      .insert({
        user_id: user.id,
        title: dto.title.trim(),
        description: dto.description?.trim() ?? null,
        domain: validation.domain,
        subdomain: validation.subdomain ?? null,
        target_date: resolvedTargetDate,
        start_date: todayIso,
        status: 'draft',
      })
      .select()
      .single();

    if (insertErr || !goalRow) {
      this.logger.error(`Goal insert failed: ${insertErr?.message}`);
      yield {
        type: 'error',
        message: 'Failed to save goal. Please try again.',
      };
      return;
    }

    const goal = goalRow as GoalRow;

    // ── 7. Emit goal_created — client stores the goal ID immediately ───────
    yield { type: 'goal_created', goal };

    // ── 8. Fetch other active goals for cross-goal constraint context ──────
    let otherActiveGoals: Array<{
      title: string;
      domain: string;
      targetDate: string;
      estimatedWeeklyHours: number;
      currentMilestoneTitles: string[];
    }> = [];

    try {
      const { data: otherGoals } = await this.supabase.admin
        .from('user_goals')
        .select(
          'id, title, domain, target_date, goal_phases(milestones(title, estimated_duration_minutes, status))',
        )
        .eq('user_id', user.id)
        .eq('status', 'active')
        .neq('id', goal.id);

      if (otherGoals && otherGoals.length > 0) {
        otherActiveGoals = (
          otherGoals as Array<{
            id: string;
            title: string;
            domain: string;
            target_date: string;
            goal_phases: Array<{
              milestones: Array<{
                title: string;
                estimated_duration_minutes: number;
                status: string;
              }>;
            }>;
          }>
        ).map((g) => {
          const allMs = g.goal_phases.flatMap((ph) => ph.milestones);
          const totalMins = allMs.reduce(
            (sum, m) => sum + (m.estimated_duration_minutes ?? 60),
            0,
          );
          const remainingDays = Math.max(
            7,
            Math.ceil(
              (new Date(g.target_date).getTime() - todayDate.getTime()) /
                86_400_000,
            ),
          );
          const weeklyHours = Math.max(
            1,
            Math.round(totalMins / 60 / Math.ceil(remainingDays / 7)),
          );
          // Grab the first 4 pending/active milestone titles so LLM knows WHAT the user is doing
          const currentMilestoneTitles = allMs
            .filter((m) => m.status === 'pending' || m.status === 'active')
            .slice(0, 4)
            .map((m) => m.title);
          return {
            title: g.title,
            domain: g.domain,
            targetDate: g.target_date,
            estimatedWeeklyHours: weeklyHours,
            currentMilestoneTitles,
          };
        });
      }
    } catch (err) {
      this.logger.warn(
        `Could not fetch other active goals for constraints: ${String(err)}`,
      );
    }

    // ── 9. Build breakdown prompt ──────────────────────────────────────────
    const deadline = new Date(goal.target_date);
    const daysUntilDeadline = Math.max(
      1,
      Math.ceil((deadline.getTime() - todayDate.getTime()) / 86_400_000),
    );

    const userMessage = buildGoalBreakdownUserMessage({
      title: goal.title,
      description: goal.description ?? undefined,
      domain: goal.domain,
      subdomain: goal.subdomain ?? undefined,
      today: todayIso,
      targetDate: goal.target_date,
      daysUntilDeadline,
      userContext: '', // Mem0 context injected in Sprint 2
      otherActiveGoals,
    });

    // ── 10. Stream tokens live; persist plan after LLM finishes ───────────
    // If the client disconnects mid-stream (generator .return() called),
    // the finally block fires a background save so milestones are never lost.
    let fullText = '';
    let planSaved = false;
    const startDate = goal.start_date ?? todayIso;

    try {
      for await (const token of this.llm.stream({
        taskType: LlmTaskType.GOAL_BREAKDOWN,
        systemPrompt: GOAL_BREAKDOWN_SYSTEM,
        userMessage,
        maxTokens: 16384,
      })) {
        fullText += token;
        yield { type: 'token', text: token };
      }

      // LLM finished — parse and persist before emitting done
      let plan: BreakdownPlanJson;
      try {
        plan = this.extractPlanJson(fullText);
      } catch (err) {
        this.logger.error(`Plan JSON parse failed: ${String(err)}`);
        yield {
          type: 'error',
          message:
            'AI returned malformed JSON. Your goal was saved — retry breakdown from Goal Operations.',
        };
        return;
      }

      const savedPhases = await this.savePlan(
        goal.id,
        user.id,
        plan,
        startDate,
      );
      planSaved = true;

      yield { type: 'plan_ready', goalId: goal.id, phases: savedPhases };

      const phasesSummary = savedPhases
        .map(
          (p) =>
            `Phase ${(p as { phase_number: number }).phase_number}: ${(p as { title: string }).title}`,
        )
        .join('; ');

      void this.memory
        .extractAndStore({
          userId: user.id,
          sourceType: 'goal_created',
          sourceId: goal.id,
          content: `User created goal: "${goal.title}". Domain: ${goal.domain}${goal.subdomain ? ` / ${goal.subdomain}` : ''}. Target: ${goal.target_date}. Plan: ${phasesSummary}`,
          goalId: goal.id,
        })
        .catch((err: unknown) => {
          this.logger.error(
            `Memory extraction failed silently: ${String(err)}`,
          );
        });
    } catch (err) {
      this.logger.error(`Breakdown stream failed: ${String(err)}`);
      yield {
        type: 'error',
        message:
          'AI breakdown failed. Your goal was saved — retry breakdown from Goal Operations.',
      };
    } finally {
      // Client disconnected mid-stream but we accumulated enough text — save in background
      if (!planSaved && fullText.length > 100) {
        void (async () => {
          try {
            const plan = this.extractPlanJson(fullText);
            await this.savePlan(goal.id, user.id, plan, startDate);
            this.logger.log(
              `Background savePlan completed for goal ${goal.id} after client disconnect`,
            );
          } catch {
            // Partial text without sentinels — nothing we can save
          }
        })();
      }
    }
  }

  // ── Retry breakdown for an existing goal ──────────────────────────────────
  /**
   * Standalone SSE generator for re-streaming breakdown on an existing goal.
   * Keeps GET /goals/:id/breakdown alive for retry scenarios.
   *
   * Deletes existing phases/milestones before re-saving so retries don't
   * hit duplicate key violations on (goal_id, phase_number).
   *
   * Collects all tokens before persisting to guarantee milestones are saved
   * even if the client disconnects during token replay.
   */
  async *streamBreakdown(
    userId: string,
    goalId: string,
  ): AsyncGenerator<Record<string, unknown>, void, unknown> {
    const goal = await this.findOne(userId, goalId);

    const todayDate = new Date();
    const todayIso = todayDate.toISOString().slice(0, 10);
    const deadline = new Date(goal.target_date);
    const daysUntilDeadline = Math.max(
      1,
      Math.ceil((deadline.getTime() - todayDate.getTime()) / 86_400_000),
    );

    const userMessage = buildGoalBreakdownUserMessage({
      title: goal.title,
      description: goal.description ?? undefined,
      domain: goal.domain,
      subdomain: goal.subdomain ?? undefined,
      today: todayIso,
      targetDate: goal.target_date,
      daysUntilDeadline,
      userContext: '',
    });

    // ── Collect ALL tokens first (no streaming yet) ────────────────────────
    const tokens: string[] = [];
    try {
      for await (const token of this.llm.stream({
        taskType: LlmTaskType.GOAL_BREAKDOWN,
        systemPrompt: GOAL_BREAKDOWN_SYSTEM,
        userMessage,
        maxTokens: 16384,
      })) {
        tokens.push(token);
      }
    } catch (err) {
      this.logger.error(`Breakdown retry stream failed: ${String(err)}`);
      yield {
        type: 'error',
        message: 'AI breakdown failed. Please try again.',
      };
      return;
    }

    // ── Parse JSON before touching the DB ─────────────────────────────────
    let plan: BreakdownPlanJson;
    try {
      plan = this.extractPlanJson(tokens.join(''));
    } catch (err) {
      this.logger.error(`Plan JSON parse failed on retry: ${String(err)}`);
      yield {
        type: 'error',
        message: 'AI returned malformed JSON. Please try again.',
      };
      return;
    }

    // ── Delete existing phases (cascades to milestones + weekly_outcomes) ──
    const { error: deleteErr } = await this.supabase.admin
      .from('goal_phases')
      .delete()
      .eq('goal_id', goalId)
      .eq('user_id', userId);

    if (deleteErr) {
      this.logger.error(`Phase delete failed on retry: ${deleteErr.message}`);
      yield {
        type: 'error',
        message: 'Failed to clear old plan. Please try again.',
      };
      return;
    }

    // Also clear weekly_outcomes — they'll be re-seeded by savePlan
    await this.supabase.admin
      .from('weekly_outcomes')
      .delete()
      .eq('goal_id', goalId)
      .eq('user_id', userId);

    // ── Persist new plan ───────────────────────────────────────────────────
    const savedPhases = await this.savePlan(
      goalId,
      userId,
      plan,
      goal.start_date ?? todayIso,
    );

    // ── Replay tokens then emit done ───────────────────────────────────────
    for (const token of tokens) {
      yield { type: 'token', text: token };
    }

    yield { type: 'plan_ready', goalId, phases: savedPhases };
  }

  // ── Confirm draft goal (activate) ─────────────────────────────────────────

  async confirmGoal(userId: string, goalId: string): Promise<{ id: string; status: string }> {
    const goal = await this.findOne(userId, goalId);
    if (goal.status !== 'draft') {
      return { id: goal.id, status: goal.status };
    }
    const { error } = await this.supabase.admin
      .from('user_goals')
      .update({ status: 'active' })
      .eq('id', goalId)
      .eq('user_id', userId);
    if (error) throw new Error(`Failed to confirm goal: ${error.message}`);
    return { id: goalId, status: 'active' };
  }

  // ── Read ─────────────────────────────────────────────────────────────────

  /**
   * Multi-goal weekly dashboard — returns all active goals with:
   *   - Full phase list + milestone counts
   *   - current_week_milestones (week window contains today)
   *   - next_week_milestones (week window is 7-13 days from today)
   */
  async getDashboard(userId: string): Promise<GoalDashboardItem[]> {
    const { data, error } = await this.supabase.admin
      .from('user_goals')
      .select(
        `
        id, title, domain, subdomain, target_date, start_date, status,
        goal_phases (
          id, phase_number, title, description, estimated_duration_days, status,
          milestones (
            id, title, description, effort_score, estimated_duration_minutes,
            energy_level_required, executor, produces, requires,
            week_number, week_start_date, week_end_date,
            status, completed
          )
        )
      `,
      )
      .eq('user_id', userId)
      .eq('status', 'active')
      .order('created_at', { ascending: false });

    if (error) {
      this.logger.error(`Dashboard query failed: ${error.message}`);
      throw new InternalServerErrorException('Failed to fetch dashboard');
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const nextWeekStart = new Date();
    nextWeekStart.setDate(nextWeekStart.getDate() + 7);
    const nextWeekStartIso = nextWeekStart.toISOString().slice(0, 10);
    const nextWeekEnd = new Date(nextWeekStart);
    nextWeekEnd.setDate(nextWeekEnd.getDate() + 6);
    const nextWeekEndIso = nextWeekEnd.toISOString().slice(0, 10);

    return (data ?? []).map((g) => {
      const goal = g as GoalRow & {
        goal_phases: Array<PhaseRow & { milestones: MilestoneRow[] }>;
      };

      const allMilestones = goal.goal_phases.flatMap(
        (ph) => ph.milestones ?? [],
      );

      const currentWeekMilestones = allMilestones.filter(
        (m) =>
          m.week_start_date != null &&
          m.week_end_date != null &&
          m.week_start_date <= todayIso &&
          m.week_end_date >= todayIso,
      );

      const nextWeekMilestones = allMilestones.filter(
        (m) =>
          m.week_start_date != null &&
          m.week_end_date != null &&
          m.week_start_date <= nextWeekEndIso &&
          m.week_end_date >= nextWeekStartIso &&
          !(m.week_start_date <= todayIso && m.week_end_date >= todayIso),
      );

      const totalPhases = goal.goal_phases.length;
      const completedPhases = goal.goal_phases.filter(
        (p) => p.status === 'completed',
      ).length;

      return {
        id: goal.id,
        title: goal.title,
        domain: goal.domain,
        subdomain: goal.subdomain ?? null,
        target_date: goal.target_date,
        start_date: goal.start_date,
        phases: goal.goal_phases,
        phase_progress: { total: totalPhases, completed: completedPhases },
        current_week_milestones: currentWeekMilestones,
        next_week_milestones: nextWeekMilestones,
      };
    });
  }

  async findAll(
    userId: string,
  ): Promise<(GoalRow & { phase_count: number })[]> {
    const { data, error } = await this.supabase.admin
      .from('user_goals')
      .select('*, goal_phases(count)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      this.logger.error(`List goals failed: ${error.message}`);
      throw new InternalServerErrorException('Failed to fetch goals');
    }

    return (data ?? []).map((g) => {
      const row = g as Record<string, unknown>;
      const phases = Array.isArray(row['goal_phases'])
        ? (row['goal_phases'] as Array<{ count: number }>)
        : [];
      const phase_count = phases[0]?.count ?? 0;
      const { goal_phases: _gp, ...rest } = row; // strip the raw count field
      return { ...(rest as unknown as GoalRow), phase_count };
    });
  }

  async findOne(userId: string, goalId: string): Promise<GoalRow> {
    const { data, error } = await this.supabase.admin
      .from('user_goals')
      .select('*')
      .eq('id', goalId)
      .eq('user_id', userId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Goal ${goalId} not found`);
    }

    return data as GoalRow;
  }

  async findOneWithPhases(userId: string, goalId: string) {
    const goal = await this.findOne(userId, goalId);

    const { data: phases, error: phaseError } = await this.supabase.admin
      .from('goal_phases')
      .select('*, milestones(*)')
      .eq('goal_id', goalId)
      .order('phase_number', { ascending: true });

    if (phaseError) {
      this.logger.error(`Fetch phases failed: ${phaseError.message}`);
      throw new InternalServerErrorException('Failed to fetch goal phases');
    }

    return { ...goal, phases: phases ?? [] };
  }

  // ── Goal tracking stats ──────────────────────────────────────────────────

  async getGoalStats(userId: string, goalId: string) {
    await this.findOne(userId, goalId); // ownership check

    const todayIso = new Date().toISOString().slice(0, 10);
    // Monday of current week
    const d = new Date();
    const day = d.getUTCDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setUTCDate(d.getUTCDate() + diff);
    const weekStart = d.toISOString().slice(0, 10);
    const weekEndDate = new Date(d);
    weekEndDate.setUTCDate(weekEndDate.getUTCDate() + 6);
    const weekEnd = weekEndDate.toISOString().slice(0, 10);

    const [
      { data: weekTasks },
      { data: milestonesData },
      { data: recentDone },
      { data: agentSessions },
    ] = await Promise.all([
      // This week's tasks for this goal
      this.supabase.admin
        .from('tasks')
        .select('task_id, title, status, task_type, due_at, week_start')
        .eq('goal_id', goalId)
        .eq('user_id', userId)
        .eq('week_start', weekStart)
        .order('sequence_number', { ascending: true }),

      // All milestones for completion rate
      this.supabase.admin
        .from('milestones')
        .select('id, completed, status, week_start_date, goal_phases!inner(goal_id)')
        .eq('goal_phases.goal_id', goalId)
        .eq('user_id', userId),

      // Last 30 days of completed tasks for streak calculation
      this.supabase.admin
        .from('tasks')
        .select('updated_at, status')
        .eq('goal_id', goalId)
        .eq('user_id', userId)
        .eq('status', 'DONE')
        .gte('updated_at', new Date(Date.now() - 30 * 86400000).toISOString())
        .order('updated_at', { ascending: false }),

      // Agent sessions for this goal this week
      this.supabase.admin
        .from('agent_sessions')
        .select('id, status, created_at, metadata')
        .eq('user_id', userId)
        .gte('created_at', weekStart)
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    // Week task stats
    const tasks = (weekTasks ?? []) as Array<{ task_id: string; title: string; status: string; task_type: string; due_at: string | null }>;
    const weekTotal = tasks.length;
    const weekDone = tasks.filter((t) => t.status === 'DONE').length;

    // Milestone completion
    const allMs = (milestonesData ?? []) as Array<{ id: string; completed: boolean; status: string; week_start_date: string | null }>;
    const totalMs = allMs.length;
    const doneMs = allMs.filter((m) => m.completed).length;
    const currentWeekMs = allMs.filter(
      (m) => !m.completed && m.week_start_date != null && m.week_start_date <= weekEnd,
    );

    // Streak: count consecutive days ending today where at least 1 task was completed
    const doneDates = new Set(
      (recentDone ?? []).map((t: { updated_at: string }) =>
        t.updated_at.slice(0, 10),
      ),
    );
    let streak = 0;
    const cur = new Date(todayIso + 'T00:00:00Z');
    while (doneDates.has(cur.toISOString().slice(0, 10))) {
      streak++;
      cur.setUTCDate(cur.getUTCDate() - 1);
    }

    // Agent work this week
    const sessions = (agentSessions ?? []) as Array<{ id: string; status: string; created_at: string; metadata: Record<string, unknown> | null }>;
    const agentTasksDone = sessions.filter((s) => s.status === 'completed').length;

    return {
      week_start: weekStart,
      week_end: weekEnd,
      // This week
      week_tasks: tasks,
      week_tasks_total: weekTotal,
      week_tasks_done: weekDone,
      week_completion_pct: weekTotal > 0 ? Math.round((weekDone / weekTotal) * 100) : null,
      // All-time milestone progress
      milestones_total: totalMs,
      milestones_done: doneMs,
      milestones_pct: totalMs > 0 ? Math.round((doneMs / totalMs) * 100) : 0,
      // Overdue milestones (week_start_date in the past, not completed)
      overdue_milestones: allMs.filter(
        (m) => !m.completed && m.week_start_date != null && m.week_start_date < weekStart,
      ).length,
      // This week's target milestones
      current_week_milestones: currentWeekMs.length,
      // Streak
      streak_days: streak,
      // Agent
      agent_tasks_this_week: agentTasksDone,
      agent_sessions: sessions.slice(0, 5).map((s) => ({
        id: s.id,
        status: s.status,
        created_at: s.created_at,
        title: (s.metadata?.task as string | null) ?? null,
      })),
    };
  }

  // ── Update ───────────────────────────────────────────────────────────────

  async update(
    userId: string,
    goalId: string,
    dto: UpdateGoalDto,
  ): Promise<GoalRow> {
    await this.findOne(userId, goalId);

    const { data, error } = await this.supabase.admin
      .from('user_goals')
      .update({ ...dto })
      .eq('id', goalId)
      .eq('user_id', userId)
      .select()
      .single();

    if (error || !data) {
      this.logger.error(`Goal update failed: ${error?.message}`);
      throw new InternalServerErrorException('Failed to update goal');
    }

    return data as GoalRow;
  }

  // ── Delete (soft) ────────────────────────────────────────────────────────

  async archive(userId: string, goalId: string): Promise<{ message: string }> {
    await this.findOne(userId, goalId);

    const { error } = await this.supabase.admin
      .from('user_goals')
      .update({ status: 'abandoned' })
      .eq('id', goalId)
      .eq('user_id', userId);

    if (error) {
      throw new InternalServerErrorException('Failed to archive goal');
    }

    // Cascade: delete all agent sessions associated with this goal
    await this.supabase.admin
      .from('agent_sessions')
      .delete()
      .eq('user_id', userId)
      .filter('trigger_data->>goalId', 'eq', goalId);

    return { message: 'Goal archived successfully' };
  }

  // ── Milestone completion ──────────────────────────────────────────────────

  /**
   * Marks a milestone as completed.
   * Validates ownership via a join: milestone.user_id + phase.goal_id match.
   * Also fetches the parent goal's domain + subdomain for skill tracking.
   * Fires memory extraction as fire-and-forget.
   *
   * Returns the completed milestone row plus the goal's domain/subdomain
   * so the controller can pass them to SkillTrackerService.
   */
  async completeMilestone(
    userId: string,
    goalId: string,
    milestoneId: string,
  ): Promise<{ milestone: MilestoneRow; domain: string; subdomain: string }> {
    // Ownership check + fetch goal domain in one query
    const { data: ms, error: fetchErr } = await this.supabase.admin
      .from('milestones')
      .select(
        '*, goal_phases!inner(goal_id, user_goals!inner(domain, subdomain))',
      )
      .eq('id', milestoneId)
      .eq('user_id', userId)
      .maybeSingle();

    if (fetchErr || !ms) {
      throw new NotFoundException(`Milestone ${milestoneId} not found`);
    }

    const milestone = ms as MilestoneRow & {
      goal_phases: {
        goal_id: string;
        user_goals: { domain: string; subdomain: string | null };
      };
    };

    if (milestone.goal_phases.goal_id !== goalId) {
      throw new NotFoundException(`Milestone ${milestoneId} not found`);
    }

    if (milestone.completed) {
      throw new BadRequestException('Milestone is already completed');
    }

    // Mark completed
    const { data: updated, error: updateErr } = await this.supabase.admin
      .from('milestones')
      .update({ completed: true, completed_at: new Date().toISOString() })
      .eq('id', milestoneId)
      .eq('user_id', userId)
      .select()
      .single();

    if (updateErr || !updated) {
      this.logger.error(`Milestone update failed: ${updateErr?.message}`);
      throw new InternalServerErrorException('Failed to complete milestone');
    }

    const completedMs = updated as MilestoneRow;
    const domain = milestone.goal_phases.user_goals.domain;
    const subdomain = milestone.goal_phases.user_goals.subdomain ?? '';

    // Fire-and-forget memory extraction
    void this.memory
      .extractAndStore({
        userId,
        sourceType: 'milestone',
        content: `Completed milestone: "${completedMs.title}" (${domain}${subdomain ? ` / ${subdomain}` : ''})`,
        goalId,
      })
      .catch((err: unknown) => {
        this.logger.error(
          `Memory extraction after milestone failed: ${String(err)}`,
        );
      });

    return { milestone: completedMs, domain, subdomain };
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  private async validateAndInferGoal(
    title: string,
    description: string | undefined,
    targetDate: string | undefined,
    userMemoryContext: string,
    today: string,
  ): Promise<GoalValidationResult> {
    const userMessage = buildGoalValidationUserMessage(
      title,
      description,
      targetDate,
      userMemoryContext,
      today,
    );

    const raw = await this.llm.complete({
      taskType: LlmTaskType.INTENT_CLASSIFY,
      systemPrompt: GOAL_VALIDATION_SYSTEM,
      userMessage,
      maxTokens: 1024,
    });

    let result: GoalValidationResult;
    try {
      const jsonStr = raw
        .replace(/```json?\n?/g, '')
        .replace(/```/g, '')
        .trim();
      result = JSON.parse(jsonStr) as GoalValidationResult;
    } catch {
      this.logger.error(`Failed to parse validation JSON: ${raw}`);
      throw new InternalServerErrorException(
        'Goal validation returned unexpected format',
      );
    }

    // Coerce domain to valid enum value; default to OTHER on unknown
    const validDomains = Object.values(GoalDomain) as string[];
    if (!validDomains.includes(result.domain as string)) {
      result.domain = GoalDomain.OTHER;
    }

    return result;
  }

  private extractPlanJson(fullText: string): BreakdownPlanJson {
    const START = 'VICI_JSON_START';
    const END = 'VICI_JSON_END';
    const startIdx = fullText.indexOf(START);
    const endIdx = fullText.indexOf(END);

    if (startIdx === -1 || endIdx === -1 || startIdx >= endIdx) {
      this.logger.error(`LLM response missing VICI_JSON sentinels. Full text (last 500): ${fullText.slice(-500)}`);
      throw new InternalServerErrorException(
        'AI breakdown response was malformed — please try again',
      );
    }

    const jsonStr = fullText.slice(startIdx + START.length, endIdx).trim();
    try {
      return JSON.parse(jsonStr) as BreakdownPlanJson;
    } catch {
      this.logger.error(`JSON parse failed. Raw: ${jsonStr.slice(0, 200)}`);
      throw new InternalServerErrorException(
        'AI breakdown response contained invalid JSON — please try again',
      );
    }
  }

  private async savePlan(
    goalId: string,
    userId: string,
    plan: BreakdownPlanJson,
    goalStartDate?: string,
  ) {
    const savedPhases = [];

    // Resolve goal start date for week window calculation
    const startDate = goalStartDate ? new Date(goalStartDate) : new Date();
    startDate.setUTCHours(0, 0, 0, 0);
    // Snap to the Sunday on or before the start date so all week windows begin on Sunday
    startDate.setUTCDate(startDate.getUTCDate() - startDate.getUTCDay());

    // Track cumulative day offset across phases to assign week windows
    let cumulativeDays = 0;
    // Map week_number → { week_start, week_end, milestone_count } for weekly_outcomes seeding
    const weekOutcomeMap = new Map<
      number,
      { week_start: Date; week_end: Date; count: number }
    >();

    for (const phase of plan.phases) {
      if (phase.phase_number > 52) break;

      const phaseStartOffset = cumulativeDays;

      const { data: phaseRow, error: phaseError } = await this.supabase.admin
        .from('goal_phases')
        .insert({
          goal_id: goalId,
          user_id: userId,
          phase_number: phase.phase_number,
          title: phase.title,
          description: phase.description,
          estimated_duration_days: phase.estimated_duration_days,
          status: phase.phase_number === 1 ? 'active' : 'pending',
        })
        .select()
        .single();

      if (phaseError || !phaseRow) {
        this.logger.error(`Phase insert failed: ${phaseError?.message}`);
        cumulativeDays += phase.estimated_duration_days;
        continue;
      }

      // Assign week windows: distribute milestones evenly across phase duration
      const totalMs = phase.milestones.length;
      const milestoneInserts = phase.milestones.map((m, idx) => {
        // Position of this milestone within the phase (0.0 – 1.0)
        const fraction = totalMs > 1 ? idx / (totalMs - 1) : 0;
        const dayOffset = Math.round(
          phaseStartOffset + fraction * (phase.estimated_duration_days - 1),
        );

        const weekNum = Math.floor(dayOffset / 7) + 1;

        const weekStart = new Date(startDate);
        weekStart.setUTCDate(weekStart.getUTCDate() + (weekNum - 1) * 7);
        const weekEnd = new Date(weekStart);
        weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);

        // Accumulate weekly_outcomes seed data
        if (!weekOutcomeMap.has(weekNum)) {
          weekOutcomeMap.set(weekNum, {
            week_start: weekStart,
            week_end: weekEnd,
            count: 0,
          });
        }
        weekOutcomeMap.get(weekNum)!.count += 1;

        return {
          phase_id: (phaseRow as { id: string }).id,
          user_id: userId,
          title: m.title,
          description: m.description ?? null,
          effort_score: Math.min(5, Math.max(1, m.effort_score)),
          estimated_duration_minutes: m.estimated_duration_minutes ?? 60,
          energy_level_required: m.energy_level_required ?? 'medium',
          executor: (m as { executor?: string }).executor ?? 'user',
          produces: (m as { produces?: string }).produces ?? null,
          requires: (m as { requires?: string }).requires ?? null,
          week_number: weekNum,
          week_start_date: weekStart.toISOString().slice(0, 10),
          week_end_date: weekEnd.toISOString().slice(0, 10),
          status: 'pending',
        };
      });

      const { data: milestones, error: msError } = await this.supabase.admin
        .from('milestones')
        .insert(milestoneInserts)
        .select();

      if (msError) {
        this.logger.error(`Milestone insert failed: ${msError.message}`);
      }

      savedPhases.push({ ...phaseRow, milestones: milestones ?? [] });
      cumulativeDays += phase.estimated_duration_days;
    }

    // Seed weekly_outcomes — one row per distinct week window
    if (weekOutcomeMap.size > 0) {
      const outcomeInserts = Array.from(weekOutcomeMap.entries()).map(
        ([weekNum, w]) => ({
          goal_id: goalId,
          user_id: userId,
          week_number: weekNum,
          week_start: w.week_start.toISOString().slice(0, 10),
          week_end: w.week_end.toISOString().slice(0, 10),
          status: 'pending',
          milestones_total: w.count,
          milestones_completed: 0,
        }),
      );

      const { error: woErr } = await this.supabase.admin
        .from('weekly_outcomes')
        .insert(outcomeInserts);

      if (woErr) {
        this.logger.warn(`weekly_outcomes seed failed: ${woErr.message}`);
      }
    }

    return savedPhases;
  }
}
