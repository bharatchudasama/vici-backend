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
import {
  TASK_BREAKDOWN_SYSTEM,
  buildTaskBreakdownMessage,
} from '../llm/prompts/task-breakdown.prompt.js';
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

    // ── 1. Load goal ──────────────────────────────────────────────────────
    const { data: goalData, error: goalErr } = await this.supabase.admin
      .from('user_goals')
      .select('id, title, domain, user_id')
      .eq('id', goalId)
      .eq('user_id', userId)
      .single();

    if (goalErr || !goalData) {
      throw new NotFoundException('Goal not found or access denied');
    }

    const goal = goalData as {
      id: string;
      title: string;
      domain: string;
      user_id: string;
    };

    // ── 2. Load milestones for this week ──────────────────────────────────
    // Milestones with week_start <= weekEnd AND week_end >= weekStart (overlapping)
    // OR milestones whose week_start matches this week exactly.
    // milestones links to goal via phase_id → goal_phases.goal_id (no direct goal_id column)
    // Use !inner join: milestones → goal_phases filtered by goal_id + user_id
    const { data: milestoneData, error: msErr } = await this.supabase.admin
      .from('milestones')
      .select(
        'id, title, description, effort_score, estimated_duration_minutes, energy_level_required, week_start_date, week_end_date, goal_phases!inner(goal_id, user_id)',
      )
      .eq('goal_phases.goal_id', goalId)
      .eq('user_id', userId)
      .eq('completed', false)
      .lte('week_start_date', weekEnd)
      .gte('week_end_date', weekStart)
      .order('week_start_date', { ascending: true });

    if (msErr)
      throw new BadRequestException(
        `Failed to load milestones: ${msErr.message}`,
      );

    const milestones = (milestoneData ?? []) as Array<{
      id: string;
      title: string;
      description: string | null;
      effort_score: number;
      estimated_duration_minutes: number | null;
      energy_level_required: string | null;
      week_start_date: string | null;
      week_end_date: string | null;
    }>;

    if (milestones.length === 0) {
      this.logger.log(
        `generateWeekTasks: no milestones for goal=${goalId} week=${weekStart}`,
      );
      return {
        generated: [],
        milestone_ids_processed: [],
        week_start: weekStart,
        week_end: weekEnd,
      };
    }

    // ── 3. Idempotency check ──────────────────────────────────────────────
    if (!forceRegenerate) {
      const msIds = milestones.map((m) => m.id);
      const { data: existing } = await this.supabase.admin
        .from('tasks')
        .select('task_id')
        .eq('user_id', userId)
        .eq('week_start', weekStart)
        .in('milestone_id', msIds)
        .limit(1);

      if (existing && existing.length > 0) {
        // Tasks already exist for this week — return them
        const { data: allExisting } = await this.supabase.admin
          .from('tasks')
          .select('*')
          .eq('user_id', userId)
          .eq('week_start', weekStart)
          .in(
            'milestone_id',
            milestones.map((m) => m.id),
          )
          .order('priority', { ascending: true });

        return {
          generated: (allExisting ?? []) as TaskRow[],
          milestone_ids_processed: msIds,
          week_start: weekStart,
          week_end: weekEnd,
        };
      }
    }

    // ── 4. Fetch user context for personalisation ─────────────────────────
    let userContext = '';
    try {
      const { data: profileData } = await this.supabase.admin
        .from('user_profiles')
        .select(
          'display_name, bio, working_hours_start, working_hours_end, energy_completion_hours',
        )
        .eq('user_id', userId)
        .single();

      if (profileData) {
        const p = profileData as {
          display_name: string | null;
          bio: string | null;
          working_hours_start: number | null;
          working_hours_end: number | null;
          energy_completion_hours: Record<string, number> | null;
        };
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
    } catch {
      // non-critical, proceed without context
    }

    // ── 5. Call TASK_BREAKDOWN LLM ────────────────────────────────────────
    const userMessage = buildTaskBreakdownMessage({
      goalTitle: goal.title,
      domain: goal.domain,
      weekStart,
      weekEnd,
      milestones,
      userContext,
    });

    let llmRaw: string;
    try {
      llmRaw = await this.llm.complete({
        taskType: LlmTaskType.TASK_BREAKDOWN,
        systemPrompt: TASK_BREAKDOWN_SYSTEM,
        userMessage,
        maxTokens: 2048,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new BadRequestException(`LLM task breakdown failed: ${message}`);
    }

    // ── 6. Parse LLM JSON ─────────────────────────────────────────────────
    let parsed: LlmTaskBreakdownResponse;
    try {
      // Strip potential markdown fences (defensive)
      const cleaned = llmRaw
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```\s*$/i, '')
        .trim();
      parsed = JSON.parse(cleaned) as LlmTaskBreakdownResponse;
    } catch {
      this.logger.error(
        `TASK_BREAKDOWN LLM returned non-JSON: ${llmRaw.slice(0, 200)}`,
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

    // ── 7. Build valid milestone_id set ───────────────────────────────────
    const validMilestoneIds = new Set(milestones.map((m) => m.id));

    // ── 8. Insert tasks ───────────────────────────────────────────────────
    const inserts = parsed.tasks
      .filter((t) => t.title && validMilestoneIds.has(t.milestone_id))
      .map((t) => ({
        user_id: userId,
        goal_id: goalId,
        milestone_id: t.milestone_id,
        task_type: t.task_type === 'HABIT' ? 'HABIT' : 'TASK',
        status: 'TODO',
        priority: Math.min(5, Math.max(1, t.priority ?? 3)),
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
        content:
          t.habit_target_value != null
            ? {
                habit_target_value: t.habit_target_value,
                habit_target_unit: t.habit_target_unit ?? null,
              }
            : null,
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
    };
  }

  // ── Get today's tasks ────────────────────────────────────────────────────

  async getTodayTasks(userId: string): Promise<TaskWithLogs[]> {
    const today = new Date().toISOString().split('T')[0];
    const weekStart = this.getMondayOf(new Date());
    const weekEnd = this.getSundayOf(weekStart);

    // Fetch tasks that are:
    //   a) Due today, OR
    //   b) In this week (no specific due_at — "do it when you get time"), status != DONE
    const { data, error } = await this.supabase.admin
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .neq('status', 'DONE')
      .or(
        `due_at.gte.${today}T00:00:00Z,due_at.lte.${today}T23:59:59Z,` +
          `and(week_start.gte.${weekStart},week_start.lte.${weekEnd},due_at.is.null)`,
      )
      .order('priority', { ascending: true })
      .order('created_at', { ascending: true });

    if (error)
      throw new BadRequestException(
        `Failed to fetch today's tasks: ${error.message}`,
      );

    const tasks = (data ?? []) as TaskRow[];
    return this.enrichWithHabitLogs(tasks, userId, today);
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
}
