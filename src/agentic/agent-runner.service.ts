import { Injectable, Logger } from '@nestjs/common';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import type { AgenticMessage } from '../llm/interfaces/llm-request.interface.js';
import { ToolRegistryService } from './tool-registry.service.js';
import { AgentStateService } from './agent-state.service.js';
import { IntentParserService } from './intent-parser.service.js';
import { TaskGraphPlannerService } from './task-graph-planner.service.js';
import { PlaybookService } from './playbook.service.js';
import { CriticService } from './critic.service.js';
import { AuditTrailService } from './audit-trail.service.js';
import { buildAgenticSystemPrompt } from '../llm/prompts/agentic-system.prompt.js';
import type { BehavioralProfileForPrompt } from '../llm/prompts/agentic-system.prompt.js';
import { MemoryService } from '../memory/memory.service.js';
import { BehavioralSignalService } from '../behavioral/behavioral-signal.service.js';
import { VelocityService } from '../velocity/velocity.service.js';
import { SupabaseService } from '../supabase/supabase.service.js';
import { toAnthropicTools } from './tools/agent-tool.types.js';
import type {
  AgentContext,
  AgentSessionRow,
  AgentArtifact,
  AgenticPermissions,
  PendingApprovalRequest,
  TaskIntent,
  ToolCallHistoryEntry,
  TaskCategory,
  ExecutionBrief,
  TaskGraph,
  AgenticValue,
} from './interfaces/agentic.interface.js';
import { TaskClassifierService } from './task-classifier.service.js';
import { DomainPlannerService } from './domain-planner.service.js';
import { buildExecutorSystemPrompt } from '../llm/prompts/executor-system.prompt.js';

const MAX_TURNS = 25;
const TURN_BUDGET_WARNING_AT = 18;
const RUN_TOKEN_CAP = 120_000; // restored from old version — hard ceiling on tokens per session
const CONTEXT_HARD_LIMIT = 180_000; // chars — fail if exceeded
const CONTEXT_SUMMARIZE_AT = 25_000;  // chars — summarize early turns (was 130k — never triggered)

export interface AgentRunOptions {
  task: string;
  userId: string;
  sessionId: string;
  permissions: AgenticPermissions;
  goalId?: string;
  taskId?: string;
  signal?: AbortSignal;
  onToolCall?: (toolName: string, paramsSummary: string) => void;
  onToolResult?: (toolName: string, success: boolean) => void;
  onArtifact?: (artifact: AgentArtifact) => void;
  onSuspended?: (pending: PendingApprovalRequest) => void;
}

export interface AgentRunResult {
  status: 'completed' | 'suspended' | 'failed' | 'max_turns';
  artifacts: AgentArtifact[];
  totalTokensUsed: number;
  turnsUsed: number;
  finalText?: string;
  error?: string;
  pendingApproval?: PendingApprovalRequest;
}

/**
 * AgentRunnerService — core agent loop.
 * Directly adapted from openclaw's runEmbeddedAttempt() pattern.
 *
 * The wrapping pipeline (loop detection, permission guard, guardrail) is baked
 * INTO each tool's execute() via ToolRegistryService.assembleToolsForRun().
 * The loop itself is clean: it just calls tool.execute() and handles results.
 */
@Injectable()
export class AgentRunnerService {
  private readonly logger = new Logger(AgentRunnerService.name);

  constructor(
    private readonly llm: LlmRouterService,
    private readonly toolRegistry: ToolRegistryService,
    private readonly agentState: AgentStateService,
    private readonly intentParser: IntentParserService,
    private readonly graphPlanner: TaskGraphPlannerService,
    private readonly playbookService: PlaybookService,
    private readonly critic: CriticService,
    private readonly audit: AuditTrailService,
    private readonly memory: MemoryService,
    private readonly supabase: SupabaseService,
    private readonly behavioralSignal: BehavioralSignalService,
    private readonly velocityService: VelocityService,
    private readonly taskClassifier: TaskClassifierService,
    private readonly domainPlanner: DomainPlannerService,
  ) {}

  async run(options: AgentRunOptions): Promise<AgentRunResult> {
    const {
      task,
      userId,
      sessionId,
      permissions,
      goalId,
      taskId,
      signal,
      onToolCall,
      onToolResult,
      onArtifact,
      onSuspended,
    } = options;

    // Fetch the user's personal agent email handle
    const { data: profileRow } = await this.supabase.admin
      .from('user_profiles')
      .select('agent_email_handle')
      .eq('user_id', userId)
      .single();
    const agentEmailHandle =
      (profileRow as { agent_email_handle?: string } | null)
        ?.agent_email_handle ?? undefined;

    let userRole: string = 'general';
    let profileRole: string = 'general';
    // Extract enabled integrations EARLY so the classifier can use them for agentic value assessment
    let enabledIntegrations: string[] = permissions.enabled_integrations ?? [];

    // Load session
    let session = await this.agentState.findById(sessionId);

    // Handle resume after suspension
    const isResume = session.messages.length > 0;

    // Track state for this run
    const artifacts: AgentArtifact[] = [...session.artifacts];
    let totalTokens = session.total_tokens_used;
    let turnsUsed = session.turns_used;
    let pendingApproval: PendingApprovalRequest | undefined;
    let suspended = false;
    let forcedDocumentAttempt = false; // only force create_document once to prevent infinite loop
    let forcedGotchaSearch = false; // only force gotcha search once
    const toolsUsedThisRun: string[] = [];

    // ── Pre-loop: intent parsing + playbook retrieval (fresh sessions only) ──
    let intent: TaskIntent | undefined;
    let taskCategory: TaskCategory | undefined;
    let agenticValue: AgenticValue = 'medium';
    let executionBrief: ExecutionBrief | null = null;
    let plannedGraph: TaskGraph | undefined;
    let graphChecklist: string | undefined;
    // Fetch memory facts once — used both for graph planning and system prompt
    // Use task-specific memory query to surface the most relevant context
    let memoryFacts: string[] = [];
    let displayName: string | undefined;
    let behavioralProfile: BehavioralProfileForPrompt | undefined;
    try {
      // Build a task-aware memory query so recall surfaces the most relevant prior context
      const memoryQuery = task.length > 20
        ? `${task.slice(0, 120)} goals preferences habits skills`
        : 'user goals preferences habits skills previously studied';

      // Stage 1: task classifier runs in parallel with memory/profile fetch (zero latency cost)
      const [memResult, profileResult, behavioralResult, classifyResult] = await Promise.allSettled([
        this.memory.retrieveForContext(userId, {
          query: memoryQuery,
          limit: 8, // 8 facts cap (was 15) — memory is injected into initial user msg only
        }),
        this.supabase.admin
          .from('user_profiles')
          .select('display_name, user_role')
          .eq('user_id', userId)
          .single(),
        this.behavioralSignal.loadProfile(userId),
        this.taskClassifier.classify(task, enabledIntegrations),
      ]);
      if (memResult.status === 'fulfilled') memoryFacts = memResult.value;
      if (profileResult.status === 'fulfilled' && !profileResult.value.error) {
        const profileData = profileResult.value.data as { display_name?: string; user_role?: string } | null;
        displayName = profileData?.display_name;
        profileRole = profileData?.user_role ?? 'general';
        userRole = profileRole;
      }
      if (behavioralResult.status === 'fulfilled' && behavioralResult.value) {
        behavioralProfile = behavioralResult.value;
      }
      if (classifyResult.status === 'fulfilled') {
        taskCategory = classifyResult.value.category;
        agenticValue = classifyResult.value.agentic_value;
      }
    } catch {
      // non-fatal
    }

    if (!isResume) {
      try {
        intent = await this.intentParser.parse(task);
        this.audit.emit({
          sessionId,
          userId,
          eventType: 'intent_parsed',
          params: {
            desired_outcome: intent.desired_outcome,
            complexity: intent.estimated_complexity,
          },
        });

        const playbooks = await this.playbookService.findRelevant(
          intent,
          userId,
        );
        const toolNames = this.toolRegistry
          .getToolInfoList()
          .map((t) => t.name);

        // Build a compact memory context string for the planner
        const memoryContext = memoryFacts.length > 0
          ? memoryFacts.slice(0, 10).map((f) => `- ${f}`).join('\n')
          : undefined;

        plannedGraph = await this.graphPlanner.plan(
          intent,
          toolNames,
          playbooks,
          memoryContext,
        );
        graphChecklist = this.graphPlanner.buildGraphChecklist(plannedGraph);
        this.audit.emit({
          sessionId,
          userId,
          eventType: 'graph_planned',
          params: {
            node_count: plannedGraph.nodes.length,
            goal: plannedGraph.goal.slice(0, 100),
          },
        });

        if (playbooks.length > 0) {
          this.audit.emit({
            sessionId,
            userId,
            eventType: 'playbook_used',
            params: {
              playbook_id: playbooks[0].id,
              task_pattern: playbooks[0].task_pattern.slice(0, 80),
            },
          });
        }

        // Stage 2: domain planner — generates a focused ExecutionBrief for the executor.
        // Uses the category from Stage 1 + parsed intent. Runs o4-mini with a category-
        // specific system prompt so the expensive model has minimal, focused context.
        if (taskCategory) {
          executionBrief = await this.domainPlanner.plan({
            task,
            category: taskCategory,
            intent,
            memoryFacts,
            availableTools: toolNames,
            userRole,
            agenticValue,
          });
        }
      } catch (err) {
        this.logger.warn(
          `[AgentRunner] pre-loop planning failed (non-fatal): ${(err as Error).message}`,
        );
      }
    }

    // ── Low-value short-circuit ──────────────────────────────────────────────
    // If the task has low agentic value (pure training-knowledge / generic advice),
    // skip the full agent loop. Create recommended tasks/habits directly and return.
    // This saves thousands of tokens that would otherwise produce chatbot-like output.
    // Exception: daily briefs and resumed sessions always run the full loop.
    if (!isResume && agenticValue === 'low') {
      this.logger.log(
        `[session=${sessionId}] agentic_value=low — short-circuiting to recommended tasks`,
      );
      const recommendedCount = await this.createRecommendedItems(
        task, userId, goalId, memoryFacts, userRole,
      );

      const minimalReport = recommendedCount > 0
        ? `✅ This task needs your hands-on action — VICI can't do it for you.\n📄 Created ${recommendedCount.toString()} actionable ${recommendedCount === 1 ? 'item' : 'items'} in your Recommendations inbox instead.\n👉 Check Inbox tab to review and add them to your plan.`
        : '✅ This task requires your direct action (physical, practice, or reflection).\n👉 No tool-based assistance available — go do it!';

      await this.agentState.update(sessionId, {
        status: 'completed',
        completion_report: minimalReport,
        total_tokens_used: totalTokens,
        turns_used: 0,
      });
      this.audit.emit({
        sessionId, userId,
        eventType: 'session_end',
        tokensUsed: totalTokens,
        params: { turns: 0, artifacts: 0, short_circuit: 'low_agentic_value' },
      });
      return {
        status: 'completed',
        artifacts: [],
        totalTokensUsed: totalTokens,
        turnsUsed: 0,
        finalText: minimalReport,
      };
    }

    // liveHistory holds the same array reference that assembleToolsForRun will pass to the loop detector.
    // Declared here (before onNonReversible) so the closure can capture it.
    // After assembleToolsForRun() we re-point it to session.tool_call_history (the concrete array).
    // After each `session = await update(...)`, session.tool_call_history is a fresh DB copy, but
    // liveHistory still points to the original array — so all updates must use liveHistory, not session.tool_call_history.
    let liveHistory: ToolCallHistoryEntry[] = [];

    // enabledIntegrations already extracted from permissions at declaration
    // Intent-inferred role takes priority for task context if:
    // - The profile has no meaningful role set (general), OR
    // - The intent strongly infers a different role (task-level override for context-sensitive execution)
    if (intent?.user_role) {
      if (profileRole === 'general' || intent.user_role !== 'general') {
        userRole = intent.user_role;
      }
    }

    // Non-reversible tool callback: suspend session.
    // Guard: with parallel dispatch, two riskTier-2 tools could fire simultaneously.
    // Only the first suspension wins — subsequent calls are ignored.
    const onNonReversible = async (
      pending: PendingApprovalRequest,
    ): Promise<void> => {
      if (suspended) return; // already suspended by a concurrent tool call
      pendingApproval = pending;
      suspended = true;
      session = await this.agentState.update(sessionId, {
        status: 'suspended',
        pending_approval: pending,
        tool_call_history: liveHistory,
        artifacts,
        total_tokens_used: totalTokens,
        turns_used: turnsUsed,
      });
      onSuspended?.(pending);
    };

    // Assemble wrapped tools for this run.
    // assembleToolsForRun captures session.tool_call_history as the live array for loop detection.
    const tools = this.toolRegistry.assembleToolsForRun(
      permissions,
      session,
      onNonReversible,
      signal,
    );
    // NOW assign liveHistory to the same array the loop detector is pushing into.
    liveHistory = session.tool_call_history;

    const context: AgentContext = {
      userId,
      sessionId,
      goalId,
      taskId,
      permissions,
      agentEmailHandle,
      userRole: userRole as AgentContext['userRole'],
      enabledIntegrations,
    };

    // Fetch goal context + domain + velocity snapshot in parallel
    let goalContextSummary: string | undefined;
    let goalDomain: string | undefined;
    let goalVelocityContext: Parameters<typeof buildAgenticSystemPrompt>[0]['goalVelocity'];
    if (goalId) {
      try {
        const [goalResult, velocityResult] = await Promise.allSettled([
          this.supabase.admin
            .from('user_goals')
            .select('title, status, domain, target_date')
            .eq('id', goalId)
            .single(),
          this.velocityService.loadSnapshot(userId, goalId),
        ]);

        if (goalResult.status === 'fulfilled' && !goalResult.value.error && goalResult.value.data) {
          const goal = goalResult.value.data as { title: string; status: string; domain: string; target_date?: string };
          goalDomain = goal.domain;
          const { data: phases } = await this.supabase.admin
            .from('goal_phases')
            .select('phase_number, title, status')
            .eq('goal_id', goalId)
            .eq('status', 'in_progress')
            .limit(1);

          const currentPhase = phases && phases.length > 0
            ? (phases[0] as { phase_number: number; title: string; status: string })
            : null;

          goalContextSummary = `Goal: "${goal.title}"` +
            (goal.target_date ? ` | Target: ${goal.target_date}` : '') +
            (currentPhase ? ` | Current Phase: ${currentPhase.phase_number}. ${currentPhase.title}` : '');
        }

        if (velocityResult.status === 'fulfilled' && velocityResult.value) {
          const v = velocityResult.value;
          goalVelocityContext = {
            daysAheadOrBehind: v.daysAheadOrBehind,
            isOnTrack: v.isOnTrack,
            deadlineViable: v.deadlineViable,
            actualMilestonesPerWeek: v.actualMilestonesPerWeek,
            scheduledMilestonesPerWeek: v.scheduledMilestonesPerWeek,
            weeksRemaining: v.weeksRemaining,
            confidencePercent: v.confidencePercent,
          };
        }
      } catch {
        // non-fatal
      }
    }

    // Determine if this is an interactive reply to a completed session
    const isInteractiveReply = session.is_interactive && session.reply_count > 0;

    // Override 'student' role for LEARNING domain goals that involve technical/code execution.
    // "Student mode" prohibits complete solutions and blocks execute_code — wrong for data science
    // assignments where running code IS the deliverable, not a learning exercise.
    if (userRole === 'student' && goalDomain?.toUpperCase() === 'LEARNING') {
      const taskLower = task.toLowerCase();
      const technicalKeywords = [
        'dataset', 'download', 'preprocess', 'clustering', 'algorithm',
        'model', 'train', 'code', 'implement', 'sklearn', 'pandas', 'numpy',
        'python', 'regression', 'classification', 'neural', 'feature',
        'pipeline', 'evaluation', 'assignment', 'homework', 'project', 'lab',
        'analysis', 'visualization', 'plot', 'chart', 'data', 'csv',
        'jupyter', 'notebook', 'tensorflow', 'pytorch', 'keras', 'sql',
        'query', 'database', 'api', 'scrape', 'compute', 'calculate',
      ];
      if (technicalKeywords.some((k) => taskLower.includes(k))) {
        userRole = 'general';
      }
    }

    // Build system prompt.
    // If the domain planner produced a brief, use the focused executor prompt (~800 tokens).
    // Otherwise fall back to the static domain-aware prompt (~2000 tokens).
    const systemPrompt = executionBrief
      ? buildExecutorSystemPrompt(executionBrief, {
          userName: displayName,
          userRole,
          enabledIntegrations,
          currentGoalContext: goalContextSummary,
          behavioralProfile,
          goalVelocity: goalVelocityContext,
          isInteractiveReply,
          todayDate: new Date().toISOString().split('T')[0],
        })
      : this.buildSystemPromptFromContext(
          displayName, [], userRole, enabledIntegrations,
          goalContextSummary, goalDomain,
          behavioralProfile, goalVelocityContext, isInteractiveReply,
        );

    // Build task prompt — on fresh sessions, append graph checklist + memory facts inline.
    // Both appear only in turn-0 and get summarized out on long sessions.
    const taskPromptText = this.buildTaskPrompt(task, context, goalContextSummary, graphChecklist);
    const taskPromptWithMemory =
      !isResume && memoryFacts.length > 0
        ? `${taskPromptText}\n\n[Memory context — most recent facts about you]\n${memoryFacts.map((f) => `- ${f}`).join('\n')}`
        : taskPromptText;

    // Build messages array (resume from existing or start fresh)
    let messages: AgenticMessage[] = isResume
      ? [...(session.messages as AgenticMessage[])]
      : [
          {
            role: 'user' as const,
            content: taskPromptWithMemory,
          },
        ];

    // If resuming after approval, inject tool result
    if (isResume && session.pending_approval && session.status === 'running') {
      // Called from resume flow: pending_approval was cleared, tool result injected by caller
    }

    this.audit.emit({
      sessionId,
      userId,
      eventType: 'session_start',
      params: { task: task.slice(0, 100), isResume },
    });
    this.logger.log(
      `AgentRunner: starting session=${sessionId} task="${task.slice(0, 80)}" resume=${isResume}`,
    );

    // ── Main loop (same structure as openclaw's runEmbeddedAttempt) ───────────
    while (turnsUsed < MAX_TURNS && !suspended) {
      // Cancellation check — poll DB status so the Stop button takes effect
      if (turnsUsed > 0) {
        const { data: statusRow } = await this.supabase.admin
          .from('agent_sessions')
          .select('status')
          .eq('id', sessionId)
          .single();
        if ((statusRow as { status: string } | null)?.status === 'cancelled') {
          this.logger.log(`[session=${sessionId}] cancelled by user — stopping loop`);
          return {
            status: 'failed',
            artifacts,
            totalTokensUsed: totalTokens,
            turnsUsed,
            error: 'Session cancelled by user',
          };
        }
      }

      // Token budget guard — restored from old version
      if (totalTokens >= RUN_TOKEN_CAP) {
        this.logger.warn(`[session=${sessionId}] token budget exhausted: ${totalTokens}/${RUN_TOKEN_CAP}`);
        // Force a final deliverable if we have tools used but no artifact
        if (artifacts.length === 0 && toolsUsedThisRun.length > 0) {
          messages.push({
            role: 'user' as const,
            content:
              'TOKEN BUDGET EXHAUSTED. Produce your deliverable NOW: ' +
              'create_document if you have tool-gathered data, or create_task with is_recommended=true for actionable items. Then stop.',
          });
          // Allow one final turn for the deliverable
        } else {
          break; // exit loop — will hit the completion/max-turns path below
        }
      }

      // Context window guard
      const serialized = JSON.stringify(messages);
      if (serialized.length > CONTEXT_HARD_LIMIT) {
        const errMsg =
          'Context window overflow: conversation too long to continue.';
        this.logger.error(`[session=${sessionId}] ${errMsg}`);
        await this.agentState.update(sessionId, {
          status: 'failed',
          error_message: errMsg,
          messages,
          artifacts,
          total_tokens_used: totalTokens,
          turns_used: turnsUsed,
        });
        return {
          status: 'failed',
          artifacts,
          totalTokensUsed: totalTokens,
          turnsUsed,
          error: errMsg,
        };
      }

      if (serialized.length > CONTEXT_SUMMARIZE_AT) {
        messages = await this.summarizeEarlyTurns(messages);
      }

      // LLM call
      let step;
      try {
        step = await this.llm.completeAgenticStep({
          systemPrompt,
          messages,
          tools: toAnthropicTools(tools),
          maxTokens: 2048,
        });
      } catch (err) {
        const errMsg = `LLM call failed: ${(err as Error).message}`;
        this.logger.error(`[session=${sessionId}] ${errMsg}`);
        await this.agentState.update(sessionId, {
          status: 'failed',
          error_message: errMsg,
          messages,
          artifacts,
          total_tokens_used: totalTokens,
          turns_used: turnsUsed,
        });
        return {
          status: 'failed',
          artifacts,
          totalTokensUsed: totalTokens,
          turnsUsed,
          error: errMsg,
        };
      }

      totalTokens += step.input_tokens + step.output_tokens;
      turnsUsed++;

      // Turn-budget warning: inject a system nudge at the threshold turn
      if (turnsUsed === TURN_BUDGET_WARNING_AT) {
        this.logger.warn(
          `[session=${sessionId}] turn budget warning: ${turnsUsed}/${MAX_TURNS} turns used`,
        );
        messages.push({
          role: 'user' as const,
          content: `WARNING: You have used ${turnsUsed} of ${MAX_TURNS} turns. Wrap up — call create_document with whatever results you have now and finish.`,
        });
      }

      // Append assistant message
      messages.push({
        role: 'assistant' as const,
        content: step.assistant_content,
      });

      // Done?
      if (step.stop_reason !== 'tool_use') {
        // Enforce deliverable: if no artifact was produced and we have turns left,
        // inject a forcing message and continue the loop — but only ONCE to prevent infinite loop.
        // For medium/low agentic value tasks, allow recommended tasks as a valid deliverable.
        if (
          artifacts.length === 0 &&
          turnsUsed < MAX_TURNS - 2 &&
          toolsUsedThisRun.length > 0 && // at least did something (not a bare chat loop)
          !forcedDocumentAttempt // only force once — old version didn't force at all
        ) {
          forcedDocumentAttempt = true;
          this.logger.warn(
            `[session=${sessionId}] No artifact produced after ${turnsUsed} turns — forcing deliverable (once)`,
          );
          messages.push({
            role: 'user' as const,
            content:
              'You used tools but did not produce a deliverable. ' +
              'If your tools found specific real data (URLs, prices, contacts, code results, live information), call create_document with those findings. ' +
              'If you only have training-knowledge advice, call create_task with is_recommended=true for each actionable item instead (use task_type="HABIT" for recurring actions). ' +
              'Do one or the other now.',
          });
          continue; // go back to the top of the while loop — but only this once
        }

        // Forced gotcha search: if the agent did research/document work but never searched
        // for pitfalls/gotchas, inject one more turn to force it. Only for insight-relevant categories.
        const insightCategories = new Set([
          'RESEARCH_SYNTHESIS', 'DOCUMENT_CREATION', 'CODE_AND_DATA',
          'HEALTH_FITNESS', 'SCHEDULING_PLANNING', 'LEARNING_EDUCATION',
          'DATA_ANALYSIS_REPORT', 'FILE_AND_SEARCH', 'GENERAL',
          'MEDIA_AND_CONTENT',
        ]);
        const didResearchWork = toolsUsedThisRun.some((t) =>
          ['web_search', 'web_fetch', 'openalex_search', 'semantic_scholar_search', 'execute_code', 'create_document'].includes(t),
        );
        if (
          !forcedGotchaSearch &&
          didResearchWork &&
          turnsUsed < MAX_TURNS - 1 &&
          taskCategory &&
          insightCategories.has(taskCategory)
        ) {
          forcedGotchaSearch = true;
          // Check if the agent already searched for pitfalls/gotchas
          // (heuristic: if they did 3+ web_searches, they likely covered gotchas)
          const webSearchCount = toolsUsedThisRun.filter((t) => t === 'web_search').length;
          if (webSearchCount < 3) {
            this.logger.log(
              `[session=${sessionId}] Forcing gotcha search before completion`,
            );
            messages.push({
              role: 'user' as const,
              content:
                'Before you finish: run ONE web_search for common pitfalls, gotchas, or community opinions about your findings or approach. ' +
                'Query example: "[topic] common problems reddit" or "[approach] gotchas". ' +
                'Include any real warnings found in your response. If the search finds nothing notable, just say so and finish.',
            });
            continue; // one more turn for the gotcha search
          }
        }

        // Generate one consolidated execution report
        const executionReport = await this.generateExecutionReport(
          task,
          toolsUsedThisRun,
          artifacts,
          userRole,
        );

        // Core status update — must succeed (completion_report included to avoid race condition)
        await this.agentState.update(sessionId, {
          status: 'completed',
          messages,
          artifacts,
          total_tokens_used: totalTokens,
          turns_used: turnsUsed,
          ...(executionReport ? { completion_report: executionReport } : {}),
        });
        this.audit.emit({
          sessionId,
          userId,
          eventType: 'session_end',
          tokensUsed: totalTokens,
          params: { turns: turnsUsed, artifacts: artifacts.length },
        });
        // Record winning playbook (fire-and-forget)
        if (intent && toolsUsedThisRun.length > 0) {
          this.playbookService.recordWin(
            intent,
            toolsUsedThisRun,
            sessionId,
            userId,
          );
        }
        // Write session_metadata for behavioral analysis (fire-and-forget)
        this.agentState.update(sessionId, {
          session_metadata: {
            start_hour: new Date(session.created_at).getUTCHours(),
            tool_sequence: toolsUsedThisRun,
            task_category: taskCategory,
            brief_strategy: executionBrief?.strategy?.slice(0, 200),
          },
        }).catch(() => { /* non-fatal */ });

        // NOTE: We intentionally do NOT write session telemetry to Mem0 here.
        // Mem0 is for user context only (who the user is, their preferences, capabilities).
        // Session data (tools used, artifact titles, turn counts) lives in session_metadata.
        this.logger.log(
          `[session=${sessionId}] completed in ${turnsUsed} turns, ${totalTokens} tokens`,
        );
        return {
          status: 'completed',
          artifacts,
          totalTokensUsed: totalTokens,
          turnsUsed,
          finalText: executionReport,
        };
      }

      // ── Tool dispatch (parallel) ──────────────────────────────────────────
      // All tool calls from a single LLM turn are dispatched concurrently.
      // This is safe because:
      //   - JS is single-threaded: array.push() calls don't race
      //   - riskTier-2 suspension uses a guard (first suspension wins)
      //   - Loop detection history is per-session; within-turn duplicates are
      //     rare and acceptable (they were already blocked by loop detection)

      const toolResults: Array<{
        type: 'tool_result';
        tool_use_id: string;
        content: Array<{ type: string; text?: string }>;
        is_error?: boolean;
      }> = [];

      const rawToolCalls = step.tool_calls ?? [];

      // Phase 1 — pre-flight: validate, log, fire audit events for all calls
      const preparedCalls = rawToolCalls.map((toolCall) => {
        const tool = tools.find((t) => t.name === toolCall.name);
        const paramsSummary = JSON.stringify(toolCall.input).slice(0, 100);
        onToolCall?.(toolCall.name, paramsSummary);
        this.logger.debug(
          `[session=${sessionId}] tool_call: ${toolCall.name}(${paramsSummary})`,
        );
        if (tool) {
          this.audit.toolCall({
            sessionId,
            userId,
            toolName: toolCall.name,
            riskTier: tool.riskTier,
            params: toolCall.input,
          });
        }
        return { toolCall, tool };
      });

      // Phase 2 — execute all calls in parallel
      const executionResults = await Promise.all(
        preparedCalls.map(async ({ toolCall, tool }) => {
          if (!tool) {
            return { toolCall, tool: null, result: null, durationMs: 0 };
          }
          const callStart = Date.now();
          let result;
          try {
            result = await tool.execute(
              toolCall.id,
              toolCall.input,
              context,
              signal,
            );
          } catch (err) {
            result = {
              content: [
                {
                  type: 'text' as const,
                  text: `Tool execution error: ${(err as Error).message}`,
                },
              ],
              isError: true,
            };
          }
          return { toolCall, tool, result, durationMs: Date.now() - callStart };
        }),
      );

      // Phase 3 — post-process sequentially (audit, artifacts, critic, suspension)
      for (const { toolCall, tool, result: rawResult, durationMs } of executionResults) {
        if (!tool || !rawResult) {
          toolResults.push({
            type: 'tool_result',
            tool_use_id: toolCall.id,
            content: [{ type: 'text', text: `Tool "${toolCall.name}" not found.` }],
            is_error: true,
          });
          continue;
        }

        let result = rawResult;

        this.audit.toolResult({
          sessionId,
          userId,
          toolName: toolCall.name,
          riskTier: tool.riskTier,
          success: !result.isError,
          resultSummary:
            result.content[0]?.type === 'text'
              ? result.content[0].text.slice(0, 300)
              : '[non-text]',
          durationMs,
        });

        if (!result.isError) {
          toolsUsedThisRun.push(toolCall.name);
        }

        onToolResult?.(toolCall.name, !result.isError);

        // Collect artifacts + optional critic check
        if (result.artifact) {
          artifacts.push(result.artifact);
          onArtifact?.(result.artifact);

          if (result.needsCriticCheck && intent) {
            try {
              const criticResult = await this.critic.critique(
                intent,
                result.artifact,
              );
              this.audit.emit({
                sessionId,
                userId,
                eventType: criticResult.passed ? 'critic_check' : 'critic_fail',
                toolName: toolCall.name,
                params: {
                  score: criticResult.score,
                  attempt: criticResult.attempt,
                },
              });

              if (!criticResult.passed) {
                const patchInstruction = this.critic.buildPatchInstruction(
                  criticResult,
                  result.artifact.title,
                );
                result = {
                  ...result,
                  content: [{ type: 'text' as const, text: patchInstruction }],
                  isError: false,
                };
              }
            } catch (err) {
              this.logger.warn(
                `[AgentRunner] critic check failed: ${(err as Error).message}`,
              );
            }
          }
        }

        // If guardrail fired → loop is now suspended (check after all parallel calls complete)
        if (suspended) {
          await this.agentState.update(sessionId, {
            messages,
            artifacts,
            total_tokens_used: totalTokens,
            turns_used: turnsUsed,
          });
          this.logger.log(
            `[session=${sessionId}] suspended for approval: ${pendingApproval?.tool_name}`,
          );
          return {
            status: 'suspended',
            artifacts,
            totalTokensUsed: totalTokens,
            turnsUsed,
            pendingApproval,
          };
        }

        toolResults.push({
          type: 'tool_result',
          tool_use_id: toolCall.id,
          content: result.content.map((c) => ({
            type: c.type,
            text: c.type === 'text' ? c.text : undefined,
          })),
          is_error: result.isError,
        });
      }

      // Append tool results as user message
      messages.push({
        role: 'user' as const,
        content: toolResults as unknown as string,
      });

      // Persist state after each turn (use liveHistory, not session.tool_call_history which is a stale DB copy)
      session = await this.agentState.update(sessionId, {
        messages,
        tool_call_history: liveHistory,
        artifacts,
        total_tokens_used: totalTokens,
        turns_used: turnsUsed,
      });
    }

    // Max turns reached
    const errMsg = `Max turns (${MAX_TURNS.toString()}) reached without completing the task.`;
    await this.agentState.update(sessionId, {
      status: 'failed',
      error_message: errMsg,
      messages,
      artifacts,
      total_tokens_used: totalTokens,
      turns_used: turnsUsed,
    });
    return {
      status: 'max_turns',
      artifacts,
      totalTokensUsed: totalTokens,
      turnsUsed,
      error: errMsg,
    };
  }

  /**
   * Resume a suspended session after user approval.
   * Injects the approval decision into the messages and re-runs the loop.
   */
  async resume(
    sessionId: string,
    userId: string,
    decision: 'approved' | 'rejected',
    userNotes?: string,
  ): Promise<AgentRunResult> {
    const session = await this.agentState.findById(sessionId);
    if (session.user_id !== userId) throw new Error('Unauthorized');
    if (session.status !== 'suspended')
      throw new Error(`Session is not suspended (status: ${session.status})`);

    const pending = session.pending_approval;
    if (!pending) throw new Error('No pending approval found');

    const permissions = await this.loadPermissions(userId);

    // Build tool result content:
    // - Approved → actually execute the tool and return real output
    // - Rejected → inject error message so LLM finds alternative approach
    let toolResultContent: string;
    if (decision === 'approved') {
      try {
        const context: AgentContext = { sessionId, userId, permissions };
        const result = await this.toolRegistry.executeRawTool(
          pending.tool_name,
          pending.tool_call_id,
          pending.params,
          context,
        );
        toolResultContent = result.content
          .map((c) => (c.type === 'text' ? c.text : '[non-text result]'))
          .join('\n');
        if (userNotes)
          toolResultContent = `User notes: ${userNotes}\n\n${toolResultContent}`;
      } catch (err) {
        toolResultContent = `Execution error: ${(err as Error).message}`;
      }
    } else {
      toolResultContent = `User rejected. Reason: ${userNotes ?? 'No reason given.'}. Find an alternative approach.`;
    }

    const completionHint =
      decision === 'approved'
        ? 'The approved action has been executed. Please provide a brief completion summary to the user and finish the task. Do not call any more tools.'
        : 'The action was rejected. Please use the information you have gathered to complete the task using a different approach. Produce any required documents or artifacts now.';

    const messages: AgenticMessage[] = [
      ...(session.messages as AgenticMessage[]),
      {
        role: 'user' as const,
        // Use array format (not JSON string) so openaiAgenticStep() converts it to role:'tool' messages
        content: [
          {
            type: 'tool_result',
            tool_use_id: pending.tool_call_id,
            content: [{ type: 'text', text: toolResultContent }],
            is_error: decision === 'rejected',
          },
        ] as unknown as string,
      },
      // Explicit completion prompt to prevent the LLM from calling the same tool again
      { role: 'user' as const, content: completionHint },
    ];

    // Clear suspension + update messages
    await this.agentState.update(sessionId, {
      status: 'running',
      pending_approval: null,
      messages,
    });

    // Re-run from current state
    return this.run({
      task: `Resume after ${decision}: ${pending.tool_name}`,
      userId,
      sessionId,
      permissions,
    });
  }

  private buildTaskPrompt(
    task: string,
    context: AgentContext,
    goalContextSummary?: string,
    graphChecklist?: string,
  ): string {
    return [
      `Task: ${task}`,
      context.goalId ? `Goal ID: ${context.goalId}` : null,
      goalContextSummary ?? null,
      context.taskId ? `Task ID: ${context.taskId}` : null,
      context.userRole && context.userRole !== 'general' ? `User type: ${context.userRole}` : null,
      context.enabledIntegrations?.length ? `Active integrations: ${context.enabledIntegrations.join(', ')}` : null,
      // Graph checklist — injected into turn-0 only, gets summarized out on long sessions
      graphChecklist ? `\n${graphChecklist}` : null,
    ]
      .filter(Boolean)
      .join('\n');
  }

  private buildSystemPromptFromContext(
    displayName: string | undefined,
    memoryFacts: string[],
    userRole?: string,
    enabledIntegrations?: string[],
    currentGoalContext?: string,
    domain?: string,
    behavioralProfile?: BehavioralProfileForPrompt,
    goalVelocity?: Parameters<typeof buildAgenticSystemPrompt>[0]['goalVelocity'],
    isInteractiveReply?: boolean,
  ): string {
    return buildAgenticSystemPrompt({
      userName: displayName,
      memoryFacts,
      todayDate: new Date().toISOString().split('T')[0],
      userRole,
      enabledIntegrations,
      currentGoalContext,
      domain,
      behavioralProfile,
      goalVelocity,
      isInteractiveReply,
    });
  }

  /**
   * Generate a single consolidated execution report after session completes.
   * Reports ONLY: actions taken, artifacts produced, non-obvious insights from tools.
   * No coaching, no motivational language, no generic advice.
   */
  private async generateExecutionReport(
    task: string,
    toolsUsed: string[],
    artifacts: AgentArtifact[],
    _userRole?: string,
  ): Promise<string> {
    try {
      const artifactSummary = artifacts
        .map((a) => `- [${a.type.toUpperCase()}] "${a.title}": ${a.content.slice(0, 200)}...`)
        .join('\n');
      const toolsSummary = [...new Set(toolsUsed)].join(', ') || 'none';

      const report = await this.llm.complete({
        taskType: LlmTaskType.EXECUTION_REPORT,
        systemPrompt: `You are VICI's execution reporter. Write a minimal report of what was ACTUALLY DONE with tools.

RULES:
- List ONLY: actions taken via tools, artifacts produced, non-obvious insights found via tools.
- Non-obvious insights = warnings, gotchas, community views from forums, overlooked problems, alternative approaches discovered during research. Include these ONLY if they were found via tool calls.
- NO generic advice, coaching, motivational language, or "you might want to" suggestions.
- NO process description ("I searched for..." / "I then analyzed...").
- If no artifacts were produced, report what was created instead (recommended tasks/habits).
- Keep under 150 words. No prose paragraphs.

FORMAT:
✅ [What was done — specific tool results with numbers/names. Not process.]
📄 [Artifacts produced — or recommended items created in VICI]
⚠️ [Non-obvious insight from tools — only if found. Omit line entirely if none.]
👉 [One concrete next step]`,
        userMessage: `Task: ${task}\n\nTools used: ${toolsSummary}\n\nArtifacts produced:\n${artifactSummary || '(no artifacts — recommended tasks/habits may have been created)'}`,
        maxTokens: 250,
      });
      return report;
    } catch {
      // Non-fatal — return basic summary if report generation fails
      return artifacts.length > 0
        ? `Done. Produced ${artifacts.length.toString()} artifact(s): ${artifacts.map((a) => `"${a.title}"`).join(', ')}.`
        : 'Task completed. Check your Recommendations inbox for suggested items.';
    }
  }

  /**
   * For low-agentic-value tasks: generate concrete recommended tasks/habits
   * and insert them directly into the VICI system. Avoids the full agent loop.
   * Returns the count of items created.
   */
  private async createRecommendedItems(
    task: string,
    userId: string,
    goalId: string | undefined,
    memoryFacts: string[],
    userRole: string,
  ): Promise<number> {
    try {
      const memoryContext = memoryFacts.length > 0
        ? `\nUser context: ${memoryFacts.slice(0, 5).join('; ')}`
        : '';

      const raw = await this.llm.complete({
        taskType: LlmTaskType.TASK_BREAKDOWN,
        systemPrompt: `You are VICI's task planner. Convert the user's request into 3-7 concrete, actionable tasks or habits.

RULES:
- Each item must be a SPECIFIC action the user can do, not generic advice.
- BAD: "Practice regularly", "Stay consistent", "Review material"
- GOOD: "Practice piano scales (C major, G major) for 20 minutes", "Complete 5 LeetCode easy problems on arrays", "Run 3 miles at easy pace"
- For recurring daily/weekly actions, mark as HABIT.
- For one-time actions, mark as TASK.
- Keep titles under 60 characters. Action-oriented (start with a verb).

Output ONLY a JSON array:
[{"title": "...", "type": "TASK|HABIT", "description": "one sentence context if needed"}]`,
        userMessage: `User request: ${task}\nUser role: ${userRole}${memoryContext}`,
        maxTokens: 512,
      });

      // Parse the JSON array
      const jsonStr = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
      const start = jsonStr.indexOf('[');
      const end = jsonStr.lastIndexOf(']');
      if (start === -1 || end === -1) return 0;

      const items = JSON.parse(jsonStr.slice(start, end + 1)) as Array<{
        title?: string;
        type?: string;
        description?: string;
      }>;

      if (!Array.isArray(items) || items.length === 0) return 0;

      // Insert recommended items into the tasks table
      const rows = items.slice(0, 7).filter((item) => item.title).map((item) => ({
        user_id: userId,
        goal_id: goalId ?? null,
        title: (item.title as string).slice(0, 120),
        description: item.description ?? null,
        task_type: item.type === 'HABIT' ? 'HABIT' : 'TASK',
        status: 'TODO',
        is_recommended: true,
      }));

      if (rows.length === 0) return 0;

      const { error } = await this.supabase.admin
        .from('tasks')
        .insert(rows);

      if (error) {
        this.logger.warn(`[createRecommendedItems] insert failed: ${error.message}`);
        return 0;
      }

      return rows.length;
    } catch (err) {
      this.logger.warn(`[createRecommendedItems] failed: ${(err as Error).message}`);
      return 0;
    }
  }

  /** Compress early turns to free up context space */
  private async summarizeEarlyTurns(
    messages: AgenticMessage[],
  ): Promise<AgenticMessage[]> {
    // Keep the first user message and last 10 turns, summarize the middle
    if (messages.length < 10) return messages;

    const firstMsg = messages[0];
    const recentMsgs = messages.slice(-10);

    const middleMsgs = messages.slice(1, -10);
    const middleText = JSON.stringify(middleMsgs).slice(0, 5000);

    const summary = await this.llm.complete({
      taskType: 'MEMORY_SYNTHESIS' as never,
      userMessage: `Summarize these conversation turns:\n${middleText}`,
      systemPrompt:
        'Briefly summarize what happened in these agent loop turns. Focus on key findings and decisions made.',
      maxTokens: 500,
    });

    return [
      firstMsg,
      {
        role: 'user' as const,
        content: `[CONTEXT SUMMARY — earlier turns condensed]\n${summary}`,
      },
      {
        role: 'assistant' as const,
        content: 'Understood. Continuing from context summary.',
      },
      ...recentMsgs,
    ];
  }

  private async loadPermissions(userId: string): Promise<AgenticPermissions> {
    const { data } = await this.supabase.admin
      .from('agentic_permissions')
      .select('*')
      .eq('user_id', userId)
      .single();

    return (data ?? {
      user_id: userId,
      email_enabled: false,
      document_enabled: true,
      research_enabled: true,
      scheduling_enabled: false,
      code_execution_enabled: true,
      auto_approve: false,
      web_search_enabled: true,
      file_access_enabled: true,
      task_write_enabled: true,
      calendar_enabled: false,
      enabled_integrations: [],
      integration_configs: {},
      user_role: 'professional',
      daily_token_budget: 50000,
      updated_at: new Date().toISOString(),
    }) as AgenticPermissions;
  }
}
