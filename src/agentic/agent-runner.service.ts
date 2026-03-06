import { Injectable, Logger } from '@nestjs/common';
import { LlmRouterService } from '../llm/llm-router.service.js';
import type { AgenticMessage } from '../llm/interfaces/llm-request.interface.js';
import { ToolRegistryService } from './tool-registry.service.js';
import { AgentStateService } from './agent-state.service.js';
import { IntentParserService } from './intent-parser.service.js';
import { TaskGraphPlannerService } from './task-graph-planner.service.js';
import { PlaybookService } from './playbook.service.js';
import { CriticService } from './critic.service.js';
import { AuditTrailService } from './audit-trail.service.js';
import { buildAgenticSystemPrompt } from '../llm/prompts/agentic-system.prompt.js';
import { MemoryService } from '../memory/memory.service.js';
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
} from './interfaces/agentic.interface.js';

const MAX_TURNS = 25;
const CONTEXT_HARD_LIMIT = 180_000; // chars — fail if exceeded
const CONTEXT_SUMMARIZE_AT = 130_000; // chars — summarize early turns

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

    const context: AgentContext = {
      userId,
      sessionId,
      goalId,
      taskId,
      permissions,
      agentEmailHandle,
    };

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
    const toolsUsedThisRun: string[] = [];

    // ── Pre-loop: intent parsing + playbook retrieval (fresh sessions only) ──
    let intent: TaskIntent | undefined;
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

        const graph = await this.graphPlanner.plan(
          intent,
          toolNames,
          playbooks,
        );
        this.audit.emit({
          sessionId,
          userId,
          eventType: 'graph_planned',
          params: {
            node_count: graph.nodes.length,
            goal: graph.goal.slice(0, 100),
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
      } catch (err) {
        this.logger.warn(
          `[AgentRunner] pre-loop planning failed (non-fatal): ${(err as Error).message}`,
        );
      }
    }

    // liveHistory holds the same array reference that assembleToolsForRun will pass to the loop detector.
    // Declared here (before onNonReversible) so the closure can capture it.
    // After assembleToolsForRun() we re-point it to session.tool_call_history (the concrete array).
    // After each `session = await update(...)`, session.tool_call_history is a fresh DB copy, but
    // liveHistory still points to the original array — so all updates must use liveHistory, not session.tool_call_history.
    let liveHistory: ToolCallHistoryEntry[] = [];

    // Non-reversible tool callback: suspend session
    const onNonReversible = async (
      pending: PendingApprovalRequest,
    ): Promise<void> => {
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

    // Build messages array (resume from existing or start fresh)
    let messages: AgenticMessage[] = isResume
      ? [...(session.messages as AgenticMessage[])]
      : [
          {
            role: 'user' as const,
            content: this.buildTaskPrompt(task, context),
          },
        ];

    // If resuming after approval, inject tool result
    if (isResume && session.pending_approval && session.status === 'running') {
      // Called from resume flow: pending_approval was cleared, tool result injected by caller
    }

    // Build system prompt
    const systemPrompt = await this.buildSystemPrompt(userId, goalId);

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
          maxTokens: 4096,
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

      // Append assistant message
      messages.push({
        role: 'assistant' as const,
        content: step.assistant_content,
      });

      // Done?
      if (step.stop_reason !== 'tool_use') {
        const finalText = step.text ?? '';
        await this.agentState.update(sessionId, {
          status: 'completed',
          messages,
          artifacts,
          total_tokens_used: totalTokens,
          turns_used: turnsUsed,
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
        this.logger.log(
          `[session=${sessionId}] completed in ${turnsUsed} turns, ${totalTokens} tokens`,
        );
        return {
          status: 'completed',
          artifacts,
          totalTokensUsed: totalTokens,
          turnsUsed,
          finalText,
        };
      }

      // Tool dispatch
      const toolResults: Array<{
        type: 'tool_result';
        tool_use_id: string;
        content: Array<{ type: string; text?: string }>;
        is_error?: boolean;
      }> = [];

      for (const toolCall of step.tool_calls ?? []) {
        const tool = tools.find((t) => t.name === toolCall.name);

        if (!tool) {
          toolResults.push({
            type: 'tool_result',
            tool_use_id: toolCall.id,
            content: [
              { type: 'text', text: `Tool "${toolCall.name}" not found.` },
            ],
            is_error: true,
          });
          continue;
        }

        const paramsSummary = JSON.stringify(toolCall.input).slice(0, 100);
        onToolCall?.(toolCall.name, paramsSummary);
        this.logger.debug(
          `[session=${sessionId}] tool_call: ${toolCall.name}(${paramsSummary})`,
        );

        this.audit.toolCall({
          sessionId,
          userId,
          toolName: toolCall.name,
          riskTier: tool.riskTier,
          params: toolCall.input,
        });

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
        const durationMs = Date.now() - callStart;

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

          // Critic check for deliverable artifacts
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
                // Inject patch instruction into tool result
                const patchInstruction = this.critic.buildPatchInstruction(
                  criticResult,
                  result.artifact.title,
                );
                result = {
                  ...result,
                  content: [{ type: 'text' as const, text: patchInstruction }],
                  isError: false, // treat as guidance, not hard error
                };
              }
            } catch (err) {
              this.logger.warn(
                `[AgentRunner] critic check failed: ${(err as Error).message}`,
              );
            }
          }
        }

        // If guardrail fired → loop is now suspended
        if (suspended) {
          // Save current state and exit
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
    const errMsg = `Max turns (${MAX_TURNS}) reached without completing the task.`;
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

  private buildTaskPrompt(task: string, context: AgentContext): string {
    return [
      `Task: ${task}`,
      context.goalId ? `Goal ID: ${context.goalId}` : null,
      context.taskId ? `Task ID: ${context.taskId}` : null,
    ]
      .filter(Boolean)
      .join('\n');
  }

  private async buildSystemPrompt(
    userId: string,
    goalId?: string,
  ): Promise<string> {
    const [memoryFacts, userProfile] = await Promise.allSettled([
      this.memory.retrieveForContext(userId, {
        query: 'user goals preferences habits',
        limit: 10,
      }),
      this.supabase.admin
        .from('user_profiles')
        .select('display_name')
        .eq('user_id', userId)
        .single(),
    ]);

    void goalId; // used by goal_context tool directly

    return buildAgenticSystemPrompt({
      userName:
        memoryFacts.status === 'rejected'
          ? undefined
          : userProfile.status === 'fulfilled' && !userProfile.value.error
            ? (userProfile.value.data as { display_name?: string } | null)
                ?.display_name
            : undefined,
      memoryFacts: memoryFacts.status === 'fulfilled' ? memoryFacts.value : [],
      todayDate: new Date().toISOString().split('T')[0],
    });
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
      code_execution_enabled: false,
      auto_approve: false,
      web_search_enabled: true,
      file_access_enabled: true,
      task_write_enabled: true,
      calendar_enabled: false,
      daily_token_budget: 50000,
      updated_at: new Date().toISOString(),
    }) as AgenticPermissions;
  }
}
