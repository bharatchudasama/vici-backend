import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import { AgentPromptPlannerService } from './agent-prompt-planner.service.js';
import {
  TASK_BREAKDOWN_SYSTEM,
  buildTaskBreakdownMessage,
} from '../llm/prompts/task-breakdown.prompt.js';
import { BehavioralSignalService } from '../behavioral/behavioral-signal.service.js';
import type {
  TaskRow,
  HabitLogRow,
  LlmTaskBreakdownResponse,
  GenerateWeekTasksResult,
  TaskWithLogs,
} from './interfaces/task.interface.js';
import type {
  CreateTaskDto,
  UpdateTaskDto,
  RescheduleTaskDto,
  LogHabitDto,
} from './dto/create-task.dto.js';

@Injectable()
export class TasksService {
  private readonly logger = new Logger(TasksService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
    private readonly agentPromptPlanner: AgentPromptPlannerService,
    private readonly behavioralSignal: BehavioralSignalService,
  ) {}

  // ── Utilities ─────────────────────────────────────────────────────────────

  /** Returns the ISO date string for the Monday of the week containing `date`. */
  private getMondayOf(date: Date): string {
    const d = new Date(date);
    const day = d.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
    const diff = day === 0 ? -6 : 1 - day; // shift to Monday
    d.setUTCDate(d.getUTCDate() + diff);
    return d.toISOString().split('T')[0];
  }

  /** Returns the ISO date string for the Sunday of the same week as `monday`. */
  private getSundayOf(monday: string): string {
    const d = new Date(monday + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + 6);
    return d.toISOString().split('T')[0];
  }

  // ── Generate week tasks from milestones (LLM) ────────────────────────────

  /**
   * Fetches milestones for the given week from the goal, calls TASK_BREAKDOWN LLM,
   * saves generated tasks to the tasks table, and returns the result.
   *
   * Idempotent: if tasks for the week already exist from these milestones,
   * returns existing tasks without re-calling the LLM (unless forceRegenerate=true).
   */
  async generateWeekTasks(
    goalId: string,
    userId: string,
    weekStartOverride?: string,
    forceRegenerate = false,
  ): Promise<GenerateWeekTasksResult> {
    const weekStart = weekStartOverride ?? this.getMondayOf(new Date());
    const weekEnd = this.getSundayOf(weekStart);

    // ── 1+2+4. Parallel fetch: goal, pending milestones, user profile ────────
    // Milestone strategy: fetch the next 6 PENDING milestones in sequence order
    // across ALL phases. This is independent of calendar dates — milestone
    // week_start_date/week_end_date are set at goal-creation time and drift out
    // of sync with real calendar weeks as time passes. The idempotency check
    // below ensures we don't re-generate tasks that are already active.
    const MILESTONE_SELECT =
      'id, title, description, effort_score, estimated_duration_minutes, energy_level_required, executor, produces, requires, week_start_date, week_end_date, week_number, goal_phases!inner(goal_id, user_id, phase_number)';

    const [
      { data: goalData, error: goalErr },
      { data: milestoneData, error: msErr },
      { data: profileData },
      behavioralProfileResult,
    ] = await Promise.all([
      this.supabase.admin
        .from('user_goals')
        .select('id, title, domain, user_id')
        .eq('id', goalId)
        .eq('user_id', userId)
        .single(),
      this.supabase.admin
        .from('milestones')
        .select(MILESTONE_SELECT)
        .eq('goal_phases.goal_id', goalId)
        .eq('user_id', userId)
        .eq('completed', false)
        .not('status', 'eq', 'completed')
        .order('week_number', { ascending: true })
        .order('created_at', { ascending: true })
        .limit(6),
      this.supabase.admin
        .from('user_profiles')
        .select('display_name, bio, working_hours_start, working_hours_end, user_role')
        .eq('user_id', userId)
        .maybeSingle(),
      this.behavioralSignal.loadProfile(userId).catch(() => null),
    ]);

    if (goalErr || !goalData) {
      throw new NotFoundException('Goal not found or access denied');
    }
    if (msErr) {
      throw new BadRequestException(`Failed to load milestones: ${msErr.message}`);
    }

    const goal = goalData as {
      id: string;
      title: string;
      domain: string;
      user_id: string;
    };

    type MilestoneRecord = {
      id: string;
      title: string;
      description: string | null;
      effort_score: number;
      estimated_duration_minutes: number | null;
      energy_level_required: string | null;
      executor: string | null;
      produces: string | null;
      requires: string | null;
      week_start_date: string | null;
      week_end_date: string | null;
    };

    const allPending = (milestoneData ?? []) as MilestoneRecord[];

    this.logger.log(
      `generateWeekTasks: found ${allPending.length} pending milestones for goal=${goalId} week=${weekStart}`,
    );

    // ── Skip milestones that already have tasks (unless force=true) ──────────
    // After a week's tasks are done, those milestones still show as "pending"
    // (milestone completion is a separate action). Without this filter, every
    // "Generate Next Week" click would regenerate for the SAME milestones. We
    // advance by skipping milestones that already have any tasks in the DB.
    let milestones: MilestoneRecord[];
    if (forceRegenerate) {
      milestones = allPending;
    } else {
      const allPendingIds = allPending.map((m) => m.id);
      if (allPendingIds.length > 0) {
        const { data: existingTaskMs } = await this.supabase.admin
          .from('tasks')
          .select('milestone_id')
          .eq('user_id', userId)
          .eq('goal_id', goalId)
          .in('milestone_id', allPendingIds);

        const alreadyHasTasks = new Set(
          (existingTaskMs ?? []).map((t: { milestone_id: string }) => t.milestone_id),
        );

        // Prefer milestones with no existing tasks; if all have tasks, include all
        // (idempotency check below will serve them from cache)
        const withoutTasks = allPending.filter((m) => !alreadyHasTasks.has(m.id));
        milestones = withoutTasks.length > 0 ? withoutTasks : allPending;
        this.logger.log(
          `generateWeekTasks: ${alreadyHasTasks.size} milestones already have tasks → using ${milestones.length} fresh milestones`,
        );
      } else {
        milestones = allPending;
      }
    }

    // Build executor map once — used in all return paths
    const milestoneExecutorMap: Record<string, string> = {};
    for (const m of [...allPending]) {
      milestoneExecutorMap[m.id] = m.executor ?? 'user';
    }

    if (milestones.length === 0) {
      this.logger.log(
        `generateWeekTasks: no milestones found for goal=${goalId} week=${weekStart}`,
      );
      return {
        generated: [],
        milestone_ids_processed: [],
        week_start: weekStart,
        week_end: weekEnd,
        milestone_executor_map: milestoneExecutorMap,
        freshly_generated: false,
        goal_title: goal.title,
        goal_domain: goal.domain,
      };
    }

    // ── 3. Idempotency check — return cached active tasks if already generated ─
    const msIds = milestones.map((m) => m.id);
    if (!forceRegenerate) {
      const { data: existing } = await this.supabase.admin
        .from('tasks')
        .select('*')
        .eq('user_id', userId)
        .eq('week_start', weekStart)
        .in('milestone_id', msIds)
        .not('status', 'in', '("DONE","CANCELLED")')
        .order('sequence_number', { ascending: true });

      if (existing && existing.length > 0) {
        return {
          generated: existing as TaskRow[],
          milestone_ids_processed: msIds,
          week_start: weekStart,
          week_end: weekEnd,
          milestone_executor_map: milestoneExecutorMap,
          freshly_generated: false, // served from cache — do NOT re-queue
          goal_title: goal.title,
          goal_domain: goal.domain,
        };
      }
    }

    // ── 4. Build user context from already-fetched profile ────────────────
    let userContext = '';
    let userRole = 'general';
    if (profileData) {
      const p = profileData as {
        display_name: string | null;
        bio: string | null;
        working_hours_start: number | null;
        working_hours_end: number | null;
        user_role: string | null;
      };
      userRole = p.user_role ?? 'general';
      userContext = [
        p.display_name ? `Name: ${p.display_name}` : '',
        p.bio ? `Bio: ${p.bio}` : '',
        p.working_hours_start != null
          ? `Working hours: ${p.working_hours_start}:00–${p.working_hours_end ?? 18}:00`
          : '',
      ]
        .filter(Boolean)
        .join('\n');
    }

    // ── 5. Call TASK_BREAKDOWN LLM ────────────────────────────────────────
    const userMessage = buildTaskBreakdownMessage({
      goalTitle: goal.title,
      domain: goal.domain,
      weekStart,
      weekEnd,
      milestones,
      userContext,
      behavioralConstraints: behavioralProfileResult ?? undefined,
    });

    let llmRaw: string;
    try {
      llmRaw = await this.llm.complete({
        taskType: LlmTaskType.TASK_BREAKDOWN,
        systemPrompt: TASK_BREAKDOWN_SYSTEM,
        userMessage,
        maxTokens: 4096, // 2048 truncated large pipelines (9+ milestones × 3 tasks each ≈ 3500 tokens)
        jsonMode: true,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new BadRequestException(`LLM task breakdown failed: ${message}`);
    }

    // ── 6. Parse LLM JSON ─────────────────────────────────────────────────
    let parsed: LlmTaskBreakdownResponse;
    try {
      // Strip markdown fences, then extract the outermost {...} block as a
      // last-resort fallback in case the model adds prose around the JSON.
      const stripped = llmRaw
        .replace(/^```json\s*/im, '')
        .replace(/^```\s*/im, '')
        .replace(/\s*```\s*$/im, '')
        .trim();

      // Try direct parse first (covers jsonMode responses and clean outputs)
      let jsonStr = stripped;
      if (!jsonStr.startsWith('{')) {
        // Find first '{' and last '}' — handles leading prose
        const start = stripped.indexOf('{');
        const end = stripped.lastIndexOf('}');
        if (start !== -1 && end > start) {
          jsonStr = stripped.slice(start, end + 1);
        }
      }

      this.logger.debug(`TASK_BREAKDOWN raw (first 300): ${llmRaw.slice(0, 300)}`);
      parsed = JSON.parse(jsonStr) as LlmTaskBreakdownResponse;
    } catch {
      this.logger.error(
        `TASK_BREAKDOWN LLM returned non-JSON. Raw (500 chars): ${llmRaw.slice(0, 500)}`,
      );
      throw new BadRequestException(
        'LLM returned invalid JSON for task breakdown',
      );
    }

    if (!Array.isArray(parsed.tasks)) {
      throw new BadRequestException(
        'LLM task breakdown response missing "tasks" array',
      );
    }

    // ── 6b. Enrich agent tasks with o4-mini execution briefs ──────────────
    // Build a milestone lookup map for the planner (only needs executor-tagged fields)
    const milestoneMapForPlanner = new Map<string, {
      title: string;
      description: string | null;
      executor: string | null;
      produces: string | null;
      requires: string | null;
    }>();
    for (const m of milestones) {
      milestoneMapForPlanner.set(m.id, {
        title: m.title,
        description: m.description,
        executor: m.executor,
        produces: m.produces,
        requires: m.requires,
      });
    }

    const hasAgentTasks = parsed.tasks.some((t) => {
      const ms = milestoneMapForPlanner.get(t.milestone_id);
      return ms?.executor === 'agent' && t.task_type === 'TASK';
    });

    if (hasAgentTasks) {
      try {
        parsed.tasks = await this.agentPromptPlanner.enrichAgentTasks({
          goalTitle: goal.title,
          domain: goal.domain,
          weekStart,
          weekEnd,
          tasks: parsed.tasks,
          milestoneMap: milestoneMapForPlanner,
          userContext,
          userRole,
        });
      } catch (err) {
        // Enrichment failure is non-fatal — proceed with TASK_BREAKDOWN agent_prompts
        this.logger.warn(
          `generateWeekTasks: agent prompt enrichment failed (non-fatal): ${(err as Error).message}`,
        );
      }
    }

    // ── 7. Build valid milestone_id set ───────────────────────────────────
    const validMilestoneIds = new Set(milestones.map((m) => m.id));

    // ── 8. Insert tasks ───────────────────────────────────────────────────
    const inserts = parsed.tasks
      .filter((t) => t.title && validMilestoneIds.has(t.milestone_id))
      .map((t, idx) => ({
        user_id: userId,
        goal_id: goalId,
        milestone_id: t.milestone_id,
        task_type: t.task_type === 'HABIT' ? 'HABIT' : 'TASK',
        status: 'TODO',
        priority: Math.min(5, Math.max(1, t.priority ?? 3)),
        sequence_number: idx, // preserves LLM-intended execution order
        title: t.title,
        description: t.description ?? null,
        week_start: weekStart,
        expected_duration_minutes: t.expected_duration_minutes ?? null,
        energy_level_required: t.energy_level_required ?? null,
        optimal_time_of_day: t.optimal_time_of_day ?? null,
        recurrence_rule:
          t.task_type === 'HABIT'
            ? (t.recurrence_rule ?? { frequency: 'daily', interval: 1 })
            : null,
        content: (() => {
          const c: Record<string, unknown> = {};
          if (t.habit_target_value != null) {
            c['habit_target_value'] = t.habit_target_value;
            c['habit_target_unit'] = t.habit_target_unit ?? null;
          }
          if (t.agent_prompt) c['agent_prompt'] = t.agent_prompt;
          return Object.keys(c).length > 0 ? c : null;
        })(),
      }));

    if (inserts.length === 0) {
      this.logger.warn(
        `generateWeekTasks: LLM produced 0 valid tasks for goal=${goalId}`,
      );
      return {
        generated: [],
        milestone_ids_processed: [...validMilestoneIds],
        week_start: weekStart,
        week_end: weekEnd,
        milestone_executor_map: milestoneExecutorMap,
        freshly_generated: false,
        goal_title: goal.title,
        goal_domain: goal.domain,
      };
    }

    const { data: inserted, error: insertErr } = await this.supabase.admin
      .from('tasks')
      .insert(inserts)
      .select('*');

    if (insertErr) {
      throw new BadRequestException(
        `Failed to save tasks: ${insertErr.message}`,
      );
    }

    this.logger.log(
      `generateWeekTasks: created ${inserted?.length ?? 0} tasks for goal=${goalId} week=${weekStart}`,
    );

    return {
      generated: (inserted ?? []) as TaskRow[],
      milestone_ids_processed: [...validMilestoneIds],
      week_start: weekStart,
      week_end: weekEnd,
      milestone_executor_map: milestoneExecutorMap,
      freshly_generated: true, // just created — safe to queue
      goal_title: goal.title,
      goal_domain: goal.domain,
    };
  }

  // ── Get today's tasks ────────────────────────────────────────────────────

  async getTodayTasks(userId: string): Promise<TaskWithLogs[]> {
    const today = new Date().toISOString().split('T')[0];
    const weekStart = this.getMondayOf(new Date());
    const weekEnd = this.getSundayOf(weekStart);

    // Fetch tasks that are:
    //   a) Due today, OR
    //   b) In this week (no specific due_at), status != DONE
    // Includes cohort tasks from cohorts the user is a member of.
    const { data: cohortIds } = await this.supabase.admin
      .from('cohort_members')
      .select('cohort_id')
      .eq('user_id', userId);
    const memberCohortIds = (cohortIds ?? []).map(
      (r: { cohort_id: string }) => r.cohort_id,
    );

    const baseQuery = this.supabase.admin
      .from('tasks')
      .select('*')
      .neq('status', 'DONE')
      .eq('is_recommended', false)
      .or(
        `due_at.gte.${today}T00:00:00Z,due_at.lte.${today}T23:59:59Z,` +
          `and(week_start.gte.${weekStart},week_start.lte.${weekEnd},due_at.is.null)`,
      )
      .order('priority', { ascending: false })
      .order('created_at', { ascending: true });

    // Filter: user's own tasks + cohort tasks
    const filtered =
      memberCohortIds.length > 0
        ? baseQuery.or(
            `user_id.eq.${userId},cohort_id.in.(${memberCohortIds.join(',')})`,
          )
        : baseQuery.eq('user_id', userId);

    const { data, error } = await filtered;
    if (error)
      throw new BadRequestException(
        `Failed to fetch today's tasks: ${error.message}`,
      );

    const tasks = (data ?? []) as TaskRow[];
    return this.enrichWithHabitLogs(tasks, userId, today);
  }

  // ── Focus view (Deep Work / Quick Tasks / Waiting) ───────────────────────

  async getFocusTasks(userId: string): Promise<{
    deep_work: TaskRow[];
    quick_tasks: TaskRow[];
    waiting: TaskRow[];
  }> {
    const { data, error } = await this.supabase.admin
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .neq('status', 'DONE')
      .neq('task_type', 'HABIT')
      .eq('is_recommended', false)
      .order('priority', { ascending: false })
      .order('due_at', { ascending: true });

    if (error)
      throw new BadRequestException(
        `Failed to fetch focus tasks: ${error.message}`,
      );

    const tasks = (data ?? []) as TaskRow[];
    return {
      deep_work: tasks.filter(
        (t) => t.energy_level_required === 'high' && t.status !== 'BLOCKED',
      ),
      quick_tasks: tasks.filter(
        (t) =>
          (t.energy_level_required === 'low' ||
            t.energy_level_required === 'medium' ||
            !t.energy_level_required) &&
          t.status !== 'BLOCKED',
      ),
      waiting: tasks.filter((t) => t.status === 'BLOCKED'),
    };
  }

  // ── Upcoming tasks (next 14 days) ─────────────────────────────────────────

  async getUpcomingTasks(userId: string, days = 14): Promise<TaskRow[]> {
    const from = new Date();
    from.setDate(from.getDate() + 1); // start tomorrow
    const to = new Date();
    to.setDate(to.getDate() + days);

    const { data, error } = await this.supabase.admin
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .neq('status', 'DONE')
      .neq('task_type', 'HABIT')
      .eq('is_recommended', false)
      .gte('due_at', from.toISOString())
      .lte('due_at', to.toISOString())
      .order('due_at', { ascending: true })
      .order('priority', { ascending: false });

    if (error)
      throw new BadRequestException(
        `Failed to fetch upcoming tasks: ${error.message}`,
      );

    return (data ?? []) as TaskRow[];
  }

  // ── Get week tasks ───────────────────────────────────────────────────────

  async getWeekTasks(
    userId: string,
    weekStartOverride?: string,
  ): Promise<TaskWithLogs[]> {
    const weekStart = weekStartOverride ?? this.getMondayOf(new Date());
    const weekEnd = this.getSundayOf(weekStart);

    const { data, error } = await this.supabase.admin
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .eq('is_recommended', false)
      .or(
        `week_start.eq.${weekStart},` +
          `and(due_at.gte.${weekStart}T00:00:00Z,due_at.lte.${weekEnd}T23:59:59Z)`,
      )
      .order('priority', { ascending: true })
      .order('created_at', { ascending: true });

    if (error)
      throw new BadRequestException(
        `Failed to fetch week tasks: ${error.message}`,
      );

    const tasks = (data ?? []) as TaskRow[];
    return this.enrichWithHabitLogs(tasks, userId);
  }

  // ── Get all habits ───────────────────────────────────────────────────────

  async getHabits(userId: string): Promise<TaskWithLogs[]> {
    const { data, error } = await this.supabase.admin
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .eq('task_type', 'HABIT')
      .eq('is_recommended', false)
      .neq('status', 'DONE')
      .order('priority', { ascending: true });

    if (error)
      throw new BadRequestException(`Failed to fetch habits: ${error.message}`);
    return (data ?? []) as TaskRow[];
  }

  // ── Create task manually ─────────────────────────────────────────────────

  async createTask(userId: string, dto: CreateTaskDto): Promise<TaskRow> {
    const weekStart = dto.week_start ?? this.getMondayOf(new Date());

    const { data, error } = await this.supabase.admin
      .from('tasks')
      .insert({
        user_id: userId,
        goal_id: dto.goal_id ?? null,
        milestone_id: dto.milestone_id ?? null,
        parent_task_id: dto.parent_task_id ?? null,
        cohort_id: dto.cohort_id ?? null,
        source: dto.source ?? 'personal',
        blocking_task_id: dto.blocking_task_id ?? null,
        task_type: dto.task_type ?? 'TASK',
        status: 'TODO',
        priority: dto.priority ?? 3,
        title: dto.title,
        description: dto.description ?? null,
        week_start: weekStart,
        due_at: dto.due_at ?? null,
        start_at: dto.start_at ?? null,
        scheduled_at: dto.scheduled_at ?? null,
        scheduled_end_at: dto.scheduled_end_at ?? null,
        expected_duration_minutes: dto.expected_duration_minutes ?? null,
        energy_level_required: dto.energy_level_required ?? null,
        optimal_time_of_day: dto.optimal_time_of_day ?? null,
        recurrence_rule: dto.recurrence_rule ?? null,
        recurrence_ends_at: dto.recurrence_ends_at ?? null,
        content: dto.content ?? null,
        is_recommended: dto.is_recommended ?? false,
        auto_verify_enabled: dto.auto_verify_enabled ?? false,
        integration_source: dto.integration_source ?? null,
        integration_config: dto.integration_config ?? null,
      })
      .select('*')
      .single();

    if (error)
      throw new BadRequestException(`Failed to create task: ${error.message}`);
    return data as TaskRow;
  }

  // ── Update task ──────────────────────────────────────────────────────────

  async updateTask(
    taskId: string,
    userId: string,
    dto: UpdateTaskDto,
  ): Promise<TaskRow> {
    await this.assertOwnership(taskId, userId);

    const updates: Record<string, unknown> = {};
    if (dto.title !== undefined) updates.title = dto.title;
    if (dto.description !== undefined) updates.description = dto.description;
    if (dto.status !== undefined) updates.status = dto.status;
    if (dto.priority !== undefined) updates.priority = dto.priority;
    if (dto.due_at !== undefined) updates.due_at = dto.due_at;
    if (dto.start_at !== undefined) updates.start_at = dto.start_at;
    if (dto.week_start !== undefined) updates.week_start = dto.week_start;
    if (dto.scheduled_at !== undefined) updates.scheduled_at = dto.scheduled_at;
    if (dto.scheduled_end_at !== undefined)
      updates.scheduled_end_at = dto.scheduled_end_at;
    if (dto.auto_verify_enabled !== undefined)
      updates.auto_verify_enabled = dto.auto_verify_enabled;
    if (dto.integration_source !== undefined)
      updates.integration_source = dto.integration_source;
    if (dto.integration_config !== undefined)
      updates.integration_config = dto.integration_config;

    const { data, error } = await this.supabase.admin
      .from('tasks')
      .update(updates)
      .eq('task_id', taskId)
      .select('*')
      .single();

    if (error)
      throw new BadRequestException(`Failed to update task: ${error.message}`);
    return data as TaskRow;
  }

  // ── Complete a TASK ──────────────────────────────────────────────────────

  async completeTask(taskId: string, userId: string): Promise<TaskRow> {
    await this.assertOwnership(taskId, userId);

    const { data: taskData } = await this.supabase.admin
      .from('tasks')
      .select('task_type, status')
      .eq('task_id', taskId)
      .single();

    const task = taskData as { task_type: string; status: string } | null;
    if (!task) throw new NotFoundException('Task not found');
    if (task.task_type === 'HABIT') {
      throw new BadRequestException(
        'Use POST /habits/:id/log to log a habit, not complete endpoint',
      );
    }
    if (task.status === 'DONE') {
      throw new BadRequestException('Task is already marked done');
    }

    const { data, error } = await this.supabase.admin
      .from('tasks')
      .update({ status: 'DONE', completed_at: new Date().toISOString() })
      .eq('task_id', taskId)
      .select('*')
      .single();

    if (error)
      throw new BadRequestException(
        `Failed to complete task: ${error.message}`,
      );
    return data as TaskRow;
  }

  /** Returns the next N pending TASK rows for a goal (used to feed agent triage after task completion). */
  async getNextPendingTasksForGoal(
    goalId: string,
    userId: string,
    limit = 10,
  ): Promise<{ tasks: Array<{ title: string; description: string | null; task_type: string; goal_id: string | null }>; goal_domain: string }> {
    const [tasksResult, goalResult] = await Promise.all([
      this.supabase.admin
        .from('tasks')
        .select('title, description, task_type, goal_id')
        .eq('goal_id', goalId)
        .eq('user_id', userId)
        .eq('status', 'TODO')
        .order('sequence_number', { ascending: true })
        .order('created_at', { ascending: true })
        .limit(limit),
      this.supabase.admin
        .from('user_goals')
        .select('domain')
        .eq('id', goalId)
        .eq('user_id', userId)
        .single(),
    ]);
    const domain = (goalResult.data as { domain: string } | null)?.domain ?? 'OTHER';
    return {
      tasks: (tasksResult.data ?? []) as Array<{ title: string; description: string | null; task_type: string; goal_id: string | null }>,
      goal_domain: domain,
    };
  }

  // ── Reschedule a task ────────────────────────────────────────────────────

  async rescheduleTask(
    taskId: string,
    userId: string,
    dto: RescheduleTaskDto,
  ): Promise<TaskRow> {
    await this.assertOwnership(taskId, userId);

    const updates: Record<string, unknown> = {};
    if (dto.due_at !== undefined) updates.due_at = dto.due_at;
    if (dto.start_at !== undefined) updates.start_at = dto.start_at;
    if (dto.scheduled_at !== undefined) updates.scheduled_at = dto.scheduled_at;
    if (dto.scheduled_end_at !== undefined)
      updates.scheduled_end_at = dto.scheduled_end_at;

    const { data, error } = await this.supabase.admin
      .from('tasks')
      .update(updates)
      .eq('task_id', taskId)
      .select('*')
      .single();

    if (error)
      throw new BadRequestException(
        `Failed to reschedule task: ${error.message}`,
      );
    return data as TaskRow;
  }

  // ── Log a HABIT completion ────────────────────────────────────────────────

  async logHabit(
    taskId: string,
    userId: string,
    dto: LogHabitDto,
  ): Promise<HabitLogRow> {
    // Verify it's a habit task owned by the user
    const { data: taskData, error: taskErr } = await this.supabase.admin
      .from('tasks')
      .select('task_id, task_type, user_id, title, content')
      .eq('task_id', taskId)
      .single();

    if (taskErr || !taskData)
      throw new NotFoundException('Habit task not found');
    const task = taskData as {
      task_id: string;
      task_type: string;
      user_id: string;
      title: string;
      content: Record<string, unknown> | null;
    };
    if (task.user_id !== userId) throw new ForbiddenException('Access denied');
    if (task.task_type !== 'HABIT')
      throw new BadRequestException(
        'Task is not a HABIT — use PATCH /tasks/:id/complete instead',
      );

    const logDate = dto.logged_date
      ? dto.logged_date.split('T')[0]
      : new Date().toISOString().split('T')[0];

    // Extract target from task content if not provided
    const contentMeta = task.content ?? {};
    const targetValue =
      (contentMeta.habit_target_value as number | undefined) ?? null;
    const targetUnit =
      (contentMeta.habit_target_unit as string | undefined) ?? null;

    const { data, error } = await this.supabase.admin
      .from('habit_logs')
      .upsert(
        {
          task_id: taskId,
          user_id: userId,
          logged_date: logDate,
          logged_at: new Date().toISOString(),
          value: dto.value ?? null,
          unit: dto.unit ?? null,
          target_value: targetValue,
          target_unit: targetUnit,
          auto_verified: false,
          source: 'manual',
          notes: dto.notes ?? null,
        },
        { onConflict: 'task_id,logged_date' },
      )
      .select('*')
      .single();

    if (error)
      throw new BadRequestException(`Failed to log habit: ${error.message}`);

    this.logger.log(
      `Habit logged: task=${taskId} user=${userId} date=${logDate} value=${dto.value ?? 'binary'}`,
    );
    return data as HabitLogRow;
  }

  // ── Get habit logs for a task ─────────────────────────────────────────────

  async getHabitLogs(
    taskId: string,
    userId: string,
    limit = 30,
  ): Promise<HabitLogRow[]> {
    await this.assertOwnership(taskId, userId);

    const { data, error } = await this.supabase.admin
      .from('habit_logs')
      .select('*')
      .eq('task_id', taskId)
      .eq('user_id', userId)
      .order('logged_date', { ascending: false })
      .limit(limit);

    if (error)
      throw new BadRequestException(
        `Failed to fetch habit logs: ${error.message}`,
      );
    return (data ?? []) as HabitLogRow[];
  }

  // ── Delete task ──────────────────────────────────────────────────────────

  async deleteTask(taskId: string, userId: string): Promise<void> {
    await this.assertOwnership(taskId, userId);

    const { error } = await this.supabase.admin
      .from('tasks')
      .delete()
      .eq('task_id', taskId);

    if (error)
      throw new BadRequestException(`Failed to delete task: ${error.message}`);
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  private async assertOwnership(taskId: string, userId: string): Promise<void> {
    const { data, error } = await this.supabase.admin
      .from('tasks')
      .select('user_id')
      .eq('task_id', taskId)
      .single();

    if (error || !data) throw new NotFoundException('Task not found');
    if ((data as { user_id: string }).user_id !== userId)
      throw new ForbiddenException('Access denied');
  }

  private async enrichWithHabitLogs(
    tasks: TaskRow[],
    userId: string,
    forDate?: string,
  ): Promise<TaskWithLogs[]> {
    const habitIds = tasks
      .filter((t) => t.task_type === 'HABIT')
      .map((t) => t.task_id);
    if (habitIds.length === 0) return tasks as TaskWithLogs[];

    // Fetch logs for the current week for these habits
    const weekStart = this.getMondayOf(new Date());
    const weekEnd = this.getSundayOf(weekStart);

    const { data: logs } = await this.supabase.admin
      .from('habit_logs')
      .select('*')
      .eq('user_id', userId)
      .in('task_id', habitIds)
      .gte('logged_date', weekStart)
      .lte('logged_date', weekEnd);

    const logsByTask = new Map<string, HabitLogRow[]>();
    for (const log of (logs ?? []) as HabitLogRow[]) {
      const arr = logsByTask.get(log.task_id) ?? [];
      arr.push(log);
      logsByTask.set(log.task_id, arr);
    }

    return tasks.map((t): TaskWithLogs => {
      if (t.task_type !== 'HABIT') return t as TaskWithLogs;

      const taskLogs = logsByTask.get(t.task_id) ?? [];
      const daysInWeek = 7;
      const todayLogged = forDate
        ? taskLogs.some((l) => l.logged_date === forDate)
        : undefined;

      return {
        ...t,
        habit_logs: taskLogs,
        weekly_log_count: taskLogs.length,
        weekly_completion_rate: Math.min(1, taskLogs.length / daysInWeek),
        ...(todayLogged !== undefined ? { today_logged: todayLogged } : {}),
      } as TaskWithLogs;
    });
  }

  // ── Recommendations ───────────────────────────────────────────────────────

  /** All pending recommendations for the user (is_recommended=true, not dismissed, not done/cancelled). */
  async getRecommendations(userId: string): Promise<TaskRow[]> {
    const { data, error } = await this.supabase.admin
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .eq('is_recommended', true)
      .is('recommendation_dismissed_at', null)
      .not('status', 'in', '("CANCELLED","DONE")')
      .order('created_at', { ascending: false });

    if (error)
      throw new BadRequestException(`Failed to fetch recommendations: ${error.message}`);
    return (data ?? []) as TaskRow[];
  }

  /** Count of pending recommendations — used for the badge. */
  async getRecommendationCount(userId: string): Promise<number> {
    const { count, error } = await this.supabase.admin
      .from('tasks')
      .select('task_id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_recommended', true)
      .is('recommendation_dismissed_at', null)
      .not('status', 'in', '("CANCELLED","DONE")');

    if (error) return 0;
    return count ?? 0;
  }

  /** Accept: flip is_recommended=false → task joins the normal active list. */
  async acceptRecommendation(taskId: string, userId: string): Promise<TaskRow> {
    const { data: existing } = await this.supabase.admin
      .from('tasks')
      .select('task_id, user_id, is_recommended')
      .eq('task_id', taskId)
      .eq('user_id', userId)
      .single();

    if (!existing) throw new BadRequestException('Task not found');
    if (!(existing as { is_recommended: boolean }).is_recommended)
      throw new BadRequestException('Not a pending recommendation');

    const { data, error } = await this.supabase.admin
      .from('tasks')
      .update({ is_recommended: false })
      .eq('task_id', taskId)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error) throw new BadRequestException(`Accept failed: ${error.message}`);
    return data as TaskRow;
  }

  /** Reject: hard-delete the recommendation row. */
  async rejectRecommendation(taskId: string, userId: string): Promise<void> {
    const { data: existing } = await this.supabase.admin
      .from('tasks')
      .select('task_id, user_id, is_recommended')
      .eq('task_id', taskId)
      .eq('user_id', userId)
      .single();

    if (!existing) throw new BadRequestException('Task not found');

    const { error } = await this.supabase.admin
      .from('tasks')
      .delete()
      .eq('task_id', taskId)
      .eq('user_id', userId);

    if (error) throw new BadRequestException(`Reject failed: ${error.message}`);
  }
}
