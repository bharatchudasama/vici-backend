import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { AgenticService } from './agentic.service.js';
import { SkillRegistryService } from './skill-registry.service.js';
import { SandboxService } from './sandbox.service.js';
import { TasksService } from '../tasks/tasks.service.js';
import { MemoryService } from '../memory/memory.service.js';
import type { ToolDefinition, AgenticMessage } from '../llm/interfaces/llm-request.interface.js';
import type {
  TaskClassification,
  AgenticTaskType,
  AgenticTaskRow,
  AgenticPermissions,
  DailyBrief,
  DailyBriefCompleted,
  DailyBriefNeedsApproval,
  DailyBriefNeedsAction,
  FrictionReport,
  FrictionCategory,
  SkillMatch,
  AgenticCompletionResult,
  CreateAgenticTaskPayload,
} from './interfaces/agentic.interface.js';

interface UserContext {
  domain: string;
  goal_title: string;
  current_phase: string;
}

interface TaskLike {
  task_id: string;
  title: string;
  description?: string | null;
  goal_id?: string | null;
  due_at?: string | null;
  task_type?: string;
}

/**
 * ProactiveService — VICI's autonomous daily execution engine.
 *
 * Architecture notes:
 * - All LLM calls route through LlmRouterService (Tier 4 agentic → completeAgenticStep)
 * - No direct @anthropic-ai/sdk imports in this file
 * - SandboxService handles Lambda; this service manages the tool dispatch loop
 */
@Injectable()
export class ProactiveService {
  private readonly logger = new Logger(ProactiveService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
    private readonly agentic: AgenticService,
    private readonly skillRegistry: SkillRegistryService,
    private readonly sandbox: SandboxService,
    private readonly tasks: TasksService,
    private readonly memory: MemoryService,
  ) {}

  // ── Public API ─────────────────────────────────────────────────────────────

  /**
   * Run VICI's daily execution cycle for a user.
   * Called by AgenticQueueProcessor from a BullMQ job.
   *
   * @param callbacks.onTaskComplete - Called after each task completes (for WS progress)
   */
  async runDailyExecution(
    userId: string,
    callbacks?: {
      onTaskComplete?: (task: AgenticTaskRow) => void;
    },
  ): Promise<DailyBrief> {
    const startTime = Date.now();
    this.logger.log(`Starting daily execution for user=${userId}`);

    try {
      const context = await this.loadUserContext(userId);
      const permissions = await this.getPermissions(userId);

      // Token budget guard
      const tokensUsedToday = await this.agentic.getTokensUsedToday(userId);
      if (tokensUsedToday >= permissions.daily_token_budget) {
        this.logger.warn(`User ${userId} exceeded token budget (${tokensUsedToday})`);
        return this.emptyBrief('Daily token budget reached — try again tomorrow');
      }

      // Load today + tomorrow tasks
      const userTasks = await this.loadTasksForExecution(userId);

      if (userTasks.length === 0) {
        this.logger.log(`No tasks to execute for user=${userId}`);
        return this.emptyBrief('No tasks scheduled for today');
      }

      const executionResults: AgenticTaskRow[] = [];
      const frictionReports: FrictionReport[] = [];
      const MAX_TASKS = 10;

      for (const [index, task] of userTasks.slice(0, MAX_TASKS).entries()) {
        try {
          const classification = await this.classifyTask(task, permissions);

          if (classification === 'BLOCKED') {
            const friction = this.buildFrictionReport(
              task.task_id,
              new Error('No matching skill or insufficient permissions'),
            );
            frictionReports.push(friction);
            continue;
          }

          const result = await this.executeTask(
            userId,
            task,
            classification,
            context,
            permissions,
          );

          executionResults.push(result);

          // Fire WS progress callback
          callbacks?.onTaskComplete?.({
            ...result,
            input_data: {
              ...result.input_data,
              task_index: index + 1,
              total_tasks: Math.min(userTasks.length, MAX_TASKS),
            },
          });

          // Re-check budget
          const tokensNow = await this.agentic.getTokensUsedToday(userId);
          if (tokensNow >= permissions.daily_token_budget) {
            this.logger.warn(`Budget exhausted mid-run for user=${userId}`);
            break;
          }
        } catch (err) {
          this.logger.error(`Task execution failed: task_id=${task.task_id}`, err);
          frictionReports.push(
            this.buildFrictionReport(task.task_id, err as Error),
          );
        }
      }

      const brief = this.assembleBrief(executionResults, frictionReports);
      await this.saveBrief(userId, brief);

      const elapsed = Date.now() - startTime;
      this.logger.log(
        `Daily execution complete: tasks=${executionResults.length} friction=${frictionReports.length} time=${elapsed}ms`,
      );

      return brief;
    } catch (err) {
      this.logger.error(`Daily execution failed for user=${userId}`, err);
      throw err;
    }
  }

  // ── Private: Classification ────────────────────────────────────────────────

  private async classifyTask(
    task: TaskLike,
    permissions: AgenticPermissions,
  ): Promise<TaskClassification> {
    // 1. Physical presence tasks cannot be automated
    if (this.isPhysicalTask(task.title)) {
      return 'PREPARE_ONLY';
    }

    // 2. Check permission prerequisites
    if (!this.hasRequiredPermission(task.title, permissions)) {
      return 'BLOCKED';
    }

    // 3. Find relevant skills
    const skills = await this.skillRegistry.findRelevantSkills(
      task.title,
      task.description ?? '',
      5,
    );

    if (skills.length === 0 || (skills[0]?.final_score ?? 0) < 0.3) {
      return 'PREPARE_ONLY';
    }

    const bestScore = skills[0]?.final_score ?? 0;

    // Threshold lowered to 0.43 to account for realistic embedding similarity
    // distributions between task titles and skill descriptions.
    // Email tasks (0.43-0.50 range) still go through requiresApproval() → PARTIAL.
    if (bestScore >= 0.43) {
      // High confidence — check if approval needed
      return this.requiresApproval(task, permissions) ? 'PARTIAL' : 'FULL_EXECUTE';
    }

    return 'PREPARE_ONLY';
  }

  // ── Private: Execution ─────────────────────────────────────────────────────

  private async executeTask(
    userId: string,
    task: TaskLike,
    classification: TaskClassification,
    context: UserContext,
    permissions: AgenticPermissions,
  ): Promise<AgenticTaskRow> {
    const startTime = Date.now();

    const createPayload: CreateAgenticTaskPayload = {
      user_id: userId,
      goal_id: task.goal_id ?? undefined,
      task_id: task.task_id,
      task_type: this.inferTaskType(task.title),
      classification,
      status: 'executing',
      input_data: {
        task_title: task.title,
        task_description: task.description ?? null,
        task_due_at: task.due_at ?? null,
      },
      skills_used: [],
    };

    const agenticTask = await this.agentic.create(createPayload);

    try {
      const skills = await this.skillRegistry.findRelevantSkills(
        task.title,
        task.description ?? '',
        5,
      );

      const { output, tokens_used, tool_calls_count } =
        await this.runAgenticLoop(task, classification, skills, context, permissions, userId);

      const executionTime = Date.now() - startTime;
      const finalStatus =
        classification === 'PARTIAL' ? 'awaiting_approval' : 'completed';

      const updated = await this.agentic.update(agenticTask.agentic_task_id, {
        status: finalStatus,
        final_output: { output },
        skills_used: skills.map((s) => s.skill_name),
        tokens_used,
        tool_calls_count,
        execution_time_ms: executionTime,
        completed_at: new Date(),
      });

      // Update skill quality metrics
      setImmediate(() =>
        void this.skillRegistry
          .updateSkillQuality(skills.map((s) => s.skill_name), true)
          .catch((e: Error) => this.logger.error('Skill quality update failed', e)),
      );

      return updated;
    } catch (err) {
      const friction = this.buildFrictionReport(task.task_id, err as Error);

      await this.agentic.update(agenticTask.agentic_task_id, {
        status: 'failed',
        error_message: (err as Error).message,
        friction_report: friction,
        completed_at: new Date(),
      });

      // Update skill quality — failure
      const skills = await this.skillRegistry.findRelevantSkills(
        task.title,
        task.description ?? '',
        3,
      );
      setImmediate(() =>
        void this.skillRegistry
          .updateSkillQuality(skills.map((s) => s.skill_name), false)
          .catch((e: Error) => this.logger.error('Skill quality update failed', e)),
      );

      throw err;
    }
  }

  /**
   * Multi-turn Anthropic tool-use loop.
   * All Anthropic SDK calls are delegated to LlmRouterService.completeAgenticStep().
   */
  private async runAgenticLoop(
    task: TaskLike,
    classification: TaskClassification,
    skills: SkillMatch[],
    context: UserContext,
    permissions: AgenticPermissions,
    userId: string,
  ): Promise<AgenticCompletionResult> {
    const systemPrompt = this.buildSystemPrompt();
    const userMessage = this.buildTaskPrompt(task, classification, skills, context);
    const tools = this.buildToolDefinitions(permissions);

    const messages: AgenticMessage[] = [
      { role: 'user', content: userMessage },
    ];

    let totalTokens = 0;
    let toolCallsCount = 0;
    const MAX_TURNS = 10;

    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const step = await this.llm.completeAgenticStep({
        systemPrompt,
        messages,
        tools,
        maxTokens: 4096,
      });

      totalTokens += step.input_tokens + step.output_tokens;

      if (step.stop_reason === 'end_turn' || step.stop_reason === 'max_tokens') {
        return {
          output: step.text ?? '',
          tokens_used: totalTokens,
          tool_calls_count: toolCallsCount,
        };
      }

      // Append assistant's response
      messages.push({
        role: 'assistant',
        content: step.assistant_content,
      });

      // Execute each tool call
      const toolResults: AgenticMessage['content'] = [];
      for (const toolCall of step.tool_calls ?? []) {
        toolCallsCount++;
        const result = await this.dispatchTool(
          toolCall.name,
          toolCall.input,
          userId,
          task.goal_id ?? '',
        );
        (toolResults as Array<{
          type: 'tool_result';
          tool_use_id: string;
          content: string;
        }>).push({
          type: 'tool_result',
          tool_use_id: toolCall.id,
          content: JSON.stringify(result),
        });
      }

      messages.push({ role: 'user', content: toolResults });
    }

    this.logger.warn(`Max turns (${MAX_TURNS}) reached for task=${task.task_id}`);
    return { output: 'Max turns reached', tokens_used: totalTokens, tool_calls_count: toolCallsCount };
  }

  // ── Private: Tool dispatch ─────────────────────────────────────────────────

  private async dispatchTool(
    toolName: string,
    input: Record<string, unknown>,
    userId: string,
    goalId: string,
  ): Promise<unknown> {
    try {
      switch (toolName) {
        case 'task_read':
          return await this.loadTasksForExecution(userId);

        case 'memory_search': {
          const query = input['query'] as string;
          return await this.memory.retrieveForContext(userId, {
            query,
            limit: (input['limit'] as number | undefined) ?? 5,
          });
        }

        case 'run_code': {
          const result = await this.sandbox.executeCode(userId, goalId, {
            language: input['language'] as 'python' | 'node',
            code: input['code'] as string,
            input_file_paths: input['input_file_paths'] as string[] | undefined,
          });
          return {
            stdout: result.stdout,
            stderr: result.stderr,
            exit_code: result.exit_code,
            output_files: result.output_files,
          };
        }

        default:
          this.logger.warn(`Unknown tool requested: ${toolName}`);
          return { error: `Tool not available: ${toolName}` };
      }
    } catch (err) {
      this.logger.error(`Tool ${toolName} failed`, err);
      return { error: (err as Error).message };
    }
  }

  // ── Private: Tool definitions ──────────────────────────────────────────────

  private buildToolDefinitions(permissions: AgenticPermissions): ToolDefinition[] {
    const tools: ToolDefinition[] = [
      {
        name: 'task_read',
        description: "Read the user's current tasks for today and this week.",
        input_schema: { type: 'object', properties: {} },
      },
      {
        name: 'memory_search',
        description: "Search the user's long-term memory for relevant facts.",
        input_schema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'What to search for in memory' },
            limit: { type: 'number', description: 'Max results (default 5)' },
          },
          required: ['query'],
        },
      },
    ];

    if (permissions.code_execution_enabled) {
      tools.push({
        name: 'run_code',
        description:
          'Execute Python or Node.js code in a secure sandbox. Pre-installed: pandas, numpy, matplotlib, openpyxl, pdfplumber, python-pptx, python-docx. Files generated in /tmp are uploaded to storage.',
        input_schema: {
          type: 'object',
          properties: {
            language: {
              type: 'string',
              enum: ['python', 'node'],
              description: 'Programming language',
            },
            code: {
              type: 'string',
              description: 'The code to execute',
            },
            input_file_paths: {
              type: 'array',
              items: { type: 'string' },
              description: 'Supabase Storage paths for input files',
            },
          },
          required: ['language', 'code'],
        },
      });
    }

    return tools;
  }

  // ── Private: Prompt builders ───────────────────────────────────────────────

  private buildSystemPrompt(): string {
    return [
      'You are VICI, an AI execution partner operating in PROACTIVE mode.',
      'You are NOT in a chat session. You are autonomously executing a task in the background.',
      '',
      'Rules:',
      '1. Produce concrete, complete deliverables — not outlines.',
      '2. Use tools to gather real data. Never hallucinate facts.',
      '3. Do NOT ask clarifying questions — execute with what you have.',
      '4. For FULL_EXECUTE: produce the final artifact.',
      '5. For PARTIAL: produce a full draft and note what requires user action.',
      '6. For PREPARE_ONLY: prepare materials and a checklist for the user.',
    ].join('\n');
  }

  private buildTaskPrompt(
    task: TaskLike,
    classification: TaskClassification,
    skills: SkillMatch[],
    context: UserContext,
  ): string {
    const modeDesc: Record<TaskClassification, string> = {
      FULL_EXECUTE: 'Execute completely. Produce the final deliverable.',
      PARTIAL: 'Do as much as possible. Produce a full draft. Note what requires user approval.',
      PREPARE_ONLY: 'Prepare supporting materials and a step-by-step checklist for the user.',
      BLOCKED: 'Explain clearly why this task cannot be executed and what the user must do.',
    };

    const skillSection =
      skills.length > 0
        ? skills
            .slice(0, 3)
            .map((s) => `\n=== ${s.skill_name} ===\n${s.content}\n=== END ===`)
            .join('\n')
        : 'No specific skills found — use your general knowledge.';

    return [
      `EXECUTION MODE: ${classification}`,
      modeDesc[classification],
      '',
      'USER CONTEXT:',
      `  Domain: ${context.domain}`,
      `  Active Goal: ${context.goal_title}`,
      `  Current Phase: ${context.current_phase}`,
      '',
      'TASK TO EXECUTE:',
      `  Title: ${task.title}`,
      `  Description: ${task.description ?? 'None provided'}`,
      `  Due: ${task.due_at ?? 'No deadline'}`,
      '',
      'RELEVANT SKILL GUIDES:',
      skillSection,
    ].join('\n');
  }

  // ── Private: Brief assembly ────────────────────────────────────────────────

  private assembleBrief(
    results: AgenticTaskRow[],
    frictionReports: FrictionReport[],
  ): DailyBrief {
    const completed: DailyBriefCompleted[] = [];
    const needsApproval: DailyBriefNeedsApproval[] = [];
    const needsYourAction: DailyBriefNeedsAction[] = [];

    for (const r of results) {
      const outputText =
        typeof r.final_output?.['output'] === 'string'
          ? (r.final_output['output'] as string).slice(0, 300)
          : JSON.stringify(r.final_output ?? {}).slice(0, 300);

      if (r.status === 'completed') {
        completed.push({
          task: r.input_data,
          what_vici_did: outputText,
          output_urls: r.output_file_paths ?? [],
          agentic_task_id: r.agentic_task_id,
        });
      } else if (r.status === 'awaiting_approval') {
        needsApproval.push({
          task: r.input_data,
          draft_type: r.task_type,
          preview: outputText,
          agentic_task_id: r.agentic_task_id,
        });
      } else if (r.classification === 'PREPARE_ONLY') {
        needsYourAction.push({
          task: r.input_data,
          what_vici_prepared: outputText,
          checklist: [],
        });
      }
    }

    const parts: string[] = [];
    if (completed.length > 0) parts.push(`${completed.length} completed`);
    if (needsApproval.length > 0)
      parts.push(`${needsApproval.length} awaiting your approval`);
    if (needsYourAction.length > 0)
      parts.push(`${needsYourAction.length} prepared for you`);
    if (frictionReports.length > 0)
      parts.push(`${frictionReports.length} blocked`);

    const summary =
      parts.length > 0 ? parts.join(', ') : 'No tasks executed today';

    return {
      date: new Date().toISOString().split('T')[0]!,
      summary,
      completed,
      needs_approval: needsApproval,
      needs_your_action: needsYourAction,
      friction_reports: frictionReports,
      upcoming_tomorrow: [],
    };
  }

  private async saveBrief(userId: string, brief: DailyBrief): Promise<void> {
    await this.supabase.admin.from('daily_briefs').upsert({
      user_id: userId,
      brief_date: brief.date,
      summary: brief.summary,
      brief_data: brief,
    });
  }

  private emptyBrief(reason: string): DailyBrief {
    return {
      date: new Date().toISOString().split('T')[0]!,
      summary: reason,
      completed: [],
      needs_approval: [],
      needs_your_action: [],
      friction_reports: [],
      upcoming_tomorrow: [],
    };
  }

  // ── Private: Helpers ───────────────────────────────────────────────────────

  private async loadTasksForExecution(userId: string): Promise<TaskLike[]> {
    try {
      const tasks = await this.tasks.getTodayTasks(userId);
      return tasks as TaskLike[];
    } catch (err) {
      this.logger.error('Failed to load tasks for execution', err);
      return [];
    }
  }

  private async loadUserContext(userId: string): Promise<UserContext> {
    try {
      const { data } = await this.supabase.admin
        .from('user_goals')
        .select('title, domain, goal_phases(phase_number)')
        .eq('user_id', userId)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (data) {
        const phases = data['goal_phases'] as Array<{ phase_number: number }>;
        return {
          domain: (data['domain'] as string) || 'PRODUCTIVITY',
          goal_title: (data['title'] as string) || 'Unknown goal',
          current_phase: `Phase ${phases?.[0]?.phase_number ?? 1}`,
        };
      }
    } catch {
      // Fall through to default
    }

    return {
      domain: 'PRODUCTIVITY',
      goal_title: 'Active goal',
      current_phase: 'Phase 1',
    };
  }

  private async getPermissions(userId: string): Promise<AgenticPermissions> {
    const { data } = await this.supabase.admin
      .from('agentic_permissions')
      .select('*')
      .eq('user_id', userId)
      .single();

    if (data) return data as AgenticPermissions;

    // Default permissions for users with no explicit row
    return {
      user_id: userId,
      email_enabled: false,
      document_enabled: false,
      research_enabled: true,
      scheduling_enabled: false,
      code_execution_enabled: false,
      auto_approve: false,
      daily_token_budget: 50000,
      updated_at: new Date().toISOString(),
    };
  }

  private isPhysicalTask(title: string): boolean {
    const physical = [
      'attend', 'go to', 'visit', 'meet at', 'drive to',
      'workout', 'exercise', 'run', 'gym', 'walk',
    ];
    const lower = title.toLowerCase();
    return physical.some((kw) => lower.includes(kw));
  }

  private hasRequiredPermission(
    title: string,
    permissions: AgenticPermissions,
  ): boolean {
    const lower = title.toLowerCase();
    if ((lower.includes('email') || lower.includes('send')) && !permissions.email_enabled)
      return false;
    if ((lower.includes('document') || lower.includes('create doc')) && !permissions.document_enabled)
      return false;
    if (lower.includes('code') && !permissions.code_execution_enabled)
      return false;
    return true;
  }

  private requiresApproval(task: TaskLike, permissions: AgenticPermissions): boolean {
    if (permissions.auto_approve) return false;
    const lower = task.title.toLowerCase();
    // Email/message sends always require approval unless auto_approve
    return lower.includes('email') || lower.includes('send') || lower.includes('message');
  }

  private inferTaskType(title: string): AgenticTaskType {
    const lower = title.toLowerCase();
    if (lower.includes('research') || lower.includes('find') || lower.includes('look up'))
      return 'research';
    if (lower.includes('email')) return 'email_draft';
    if (lower.includes('document') || lower.includes('write') || lower.includes('create'))
      return 'document_create';
    if (lower.includes('analyz') || lower.includes('data')) return 'data_analysis';
    if (lower.includes('schedule') || lower.includes('calendar')) return 'schedule_suggest';
    if (lower.includes('code') || lower.includes('script')) return 'code_execution';
    return 'generic';
  }

  private buildFrictionReport(taskId: string, error: Error): FrictionReport {
    const message = error.message.toLowerCase();

    let category: FrictionCategory = 'technical_limitation';
    let blocked_reason = error.message;
    let suggested_action = 'Review the task and try again, or contact support';
    let estimated_resolution_time_minutes: number | undefined;

    if (message.includes('auth') || message.includes('login') || message.includes('credential')) {
      category = 'missing_auth';
      blocked_reason = 'Requires authentication to an external service';
      suggested_action = 'Connect your account in Settings → Integrations';
      estimated_resolution_time_minutes = 2;
    } else if (message.includes('permission') || message.includes('not enabled') || message.includes('disabled')) {
      category = 'insufficient_permissions';
      blocked_reason = 'This action requires a permission that is not enabled';
      suggested_action = 'Enable the required permission in Settings → Agent Permissions';
      estimated_resolution_time_minutes = 1;
    } else if (message.includes('ambiguous') || message.includes('unclear') || message.includes('vague')) {
      category = 'ambiguous_task';
      blocked_reason = 'Task description is too vague to execute automatically';
      suggested_action = 'Add more specific details to the task description';
      estimated_resolution_time_minutes = 3;
    } else if (message.includes('missing') || message.includes('no data') || message.includes('not found')) {
      category = 'missing_data';
      blocked_reason = 'Required data or context is missing';
      suggested_action = 'Provide additional context or upload required files';
      estimated_resolution_time_minutes = 5;
    } else if (message.includes('sandbox unavailable') || message.includes('lambda')) {
      category = 'technical_limitation';
      blocked_reason = 'Code execution sandbox is not configured';
      suggested_action = 'Contact support to enable code execution for your account';
    }

    return {
      task_id: taskId,
      blocked_reason,
      category,
      suggested_action,
      ...(estimated_resolution_time_minutes !== undefined
        ? { estimated_resolution_time_minutes }
        : {}),
    };
  }
}
