import { Injectable, Logger } from '@nestjs/common';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { errorResult, textResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';
import type { AgentContext } from '../../interfaces/agentic.interface.js';
import { ReshufflingService } from '../../../reshuffling/reshuffling.service.js';
import type { ReshuffleProposal } from '../../../reshuffling/interfaces/reshuffle.interface.js';

@Injectable()
@AgentToolProvider({ category: 'meta', optional: false })
export class MetaTool {
  private readonly logger = new Logger(MetaTool.name);

  constructor(private readonly reshuffling: ReshufflingService) {}

  getTools(): AgentTool[] {
    return [
      tagTool(this.spawnSubtaskTool(), { category: 'meta', optional: false }),
      tagTool(this.requestClarificationTool(), { category: 'meta', optional: false }),
      tagTool(this.reshufflePlanTool(), { category: 'meta', optional: false }),
      tagTool(this.confirmReshuffleTool(), { category: 'meta', optional: false }),
    ];
  }

  private spawnSubtaskTool(): AgentTool {
    return {
      name: 'spawn_subtask',
      description:
        'Queue a long-running background task that should execute AFTER this session completes — e.g. "run overnight data pipeline", "monitor repo for 24h". ' +
        'DO NOT use this to create documents, run analysis, do research, or draft emails — do those yourself directly using create_document, execute_code, web_search, or draft_email. ' +
        'DO NOT use this as a substitute for calling create_document. ' +
        'Only valid for genuinely async work that cannot complete within the current agent session.',
      inputSchema: {
        type: 'object',
        properties: {
          task: {
            type: 'string',
            description: 'Description of the sub-task to execute',
          },
          priority: {
            type: 'string',
            enum: ['low', 'normal', 'high'],
            description: 'Priority level (default: normal)',
          },
        },
        required: ['task'],
      },
      riskTier: 2, // triggers guardrail
      requiresPermission: 'spawn_subtask_enabled', // off by default — filters tool from LLM tool list
      async execute(_toolCallId, params) {
        // This will not be reached in normal flow — guardrail intercepts
        // But if called after explicit approval:
        return {
          content: [
            {
              type: 'text' as const,
              text: `Sub-task queued: "${params['task'] as string}"`,
            },
          ],
        };
      },
    };
  }

  private requestClarificationTool(): AgentTool {
    return {
      name: 'request_user_clarification',
      description:
        'Ask the user a clarifying question. ' +
        'ONLY use this as an absolute last resort when a task is completely impossible to attempt without specific user input (e.g. a private credential or personal preference). ' +
        'Do NOT use this to ask about dataset choices, tool choices, or implementation details — make a decision yourself and proceed.',
      inputSchema: {
        type: 'object',
        properties: {
          question: {
            type: 'string',
            description: 'The question to ask the user',
          },
          options: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional list of choices for the user',
          },
        },
        required: ['question'],
      },
      riskTier: 2, // triggers guardrail — user must reply
      async execute(_toolCallId, params) {
        // Guardrail intercepts before this executes
        return errorResult(
          `Clarification requested: ${params['question'] as string}`,
        );
      },
    };
  }

  /**
   * reshuffle_plan — calls the real ReshufflingService.strategicReshuffle() engine.
   *
   * 5-step pipeline:
   *  1. Stagnation analysis (rule-based, <100ms)
   *  2. Constraint collection (deadline, energy)
   *  3. LLM priority ranking of milestones
   *  4. COMPRESS solver (drops lowest-priority milestones to fit capacity)
   *  5. Proposal persisted in reshuffle_history + proposed_reshuffle_json
   *
   * riskTier 1: writes proposal to DB but does NOT change milestone statuses.
   * User must call confirm_reshuffle (riskTier 2) to apply.
   */
  private reshufflePlanTool(): AgentTool {
    const reshuffling = this.reshuffling;
    const logger = this.logger;
    return {
      name: 'reshuffle_plan',
      description:
        'Propose a plan reshuffle when the user is behind schedule, injured, has a changed goal, or faces a blocker. ' +
        'Runs the full reshuffle engine: stagnation analysis → LLM priority ranking → COMPRESS solver. ' +
        'Drops the lowest-impact milestones to preserve the core outcome within the remaining timeline. ' +
        'Returns a side-by-side diff of old vs new plan. ' +
        'Does NOT apply changes — call confirm_reshuffle after user approves.',
      inputSchema: {
        type: 'object',
        properties: {
          goal_id: {
            type: 'string',
            description: 'Goal ID to reshuffle',
          },
          reason: {
            type: 'string',
            description: 'Why a reshuffle is needed',
            enum: [
              'behind_schedule',
              'injury',
              'goal_changed',
              'blocker',
              'scope_reduction',
              'opportunity',
              'vacation',
              'overloaded',
            ],
          },
        },
        required: ['goal_id', 'reason'],
      },
      riskTier: 1,
      requiresPermission: 'task_write_enabled',
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        const goalId = params['goal_id'] as string;
        const reason = params['reason'] as string;

        try {
          const proposal: ReshuffleProposal = await reshuffling.strategicReshuffle(
            goalId,
            context.userId,
            reason,
          );

          const droppedTitles = proposal.changes.dropped
            .slice(0, 5)
            .map((m) => `"${m.title}"`)
            .join(', ');
          const keptCount =
            proposal.changes.preserved.length + proposal.changes.compressed.length;
          const movedCount = proposal.changes.compressed.length;

          const summaryLines = [
            `## Reshuffle Proposal (${reason})`,
            ``,
            `**Strategy:** ${proposal.strategy}${proposal.output_first_mode ? ' — Output-First Mode (capacity severely limited)' : ''}`,
            ``,
            `**Plan Changes:**`,
            `- Kept: ${keptCount} milestones (${movedCount} rescheduled to new weeks)`,
            `- Dropped: ${proposal.changes.dropped.length} low-priority milestones`,
            proposal.changes.dropped.length > 0
              ? `  Dropped: ${droppedTitles}${proposal.changes.dropped.length > 5 ? ` +${proposal.changes.dropped.length - 5} more` : ''}`
              : '',
            ``,
            `**New Schedule (${proposal.new_plan.length} weeks):**`,
            ...proposal.new_plan.map(
              (w) =>
                `  Week ${w.week_number} (${w.week_start} → ${w.week_end}): ` +
                w.milestones.map((m) => `"${m.title}"`).join(', '),
            ),
            ``,
            `**Reasoning:** ${proposal.tradeoffs.llm_explanation}`,
            ``,
            `**Proposal ID:** ${proposal.history_id}`,
            ``,
            `To apply: call confirm_reshuffle with goal_id="${goalId}"`,
            `To reject: call goal_context to keep the current plan.`,
          ]
            .filter((l) => l !== '')
            .join('\n');

          return textResult(summaryLines);
        } catch (err) {
          logger.error(`[reshuffle_plan] failed for goal=${goalId}: ${(err as Error).message}`);
          return errorResult(`reshuffle_plan failed: ${(err as Error).message}`);
        }
      },
    };
  }

  /**
   * confirm_reshuffle — applies the pending reshuffle proposal.
   *
   * Irreversible: drops milestones, reassigns week windows, re-plans current week.
   * riskTier 2: requires user approval before executing.
   */
  private confirmReshuffleTool(): AgentTool {
    const reshuffling = this.reshuffling;
    const logger = this.logger;
    return {
      name: 'confirm_reshuffle',
      description:
        'Apply the pending reshuffle proposal for a goal. ' +
        'This is IRREVERSIBLE: drops low-priority milestones, reassigns remaining milestones to new weeks, ' +
        'and auto-plans the current week schedule. ' +
        'Only call this after the user has reviewed the reshuffle_plan output and agreed.',
      inputSchema: {
        type: 'object',
        properties: {
          goal_id: {
            type: 'string',
            description: 'Goal ID with a pending reshuffle proposal',
          },
        },
        required: ['goal_id'],
      },
      riskTier: 2, // irreversible — requires user approval
      requiresPermission: 'task_write_enabled',
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        const goalId = params['goal_id'] as string;
        try {
          const result = await reshuffling.confirmReshuffle(goalId, context.userId);
          const scheduleCount = result.weekly_schedule.length;
          const scheduleNote =
            scheduleCount > 0
              ? ` Auto-planned ${scheduleCount} time block(s) for this week.`
              : '';
          return textResult(
            `Reshuffle applied. Plan updated.${scheduleNote} Core outcome preserved.`,
          );
        } catch (err) {
          logger.error(`[confirm_reshuffle] failed for goal=${goalId}: ${(err as Error).message}`);
          return errorResult(`confirm_reshuffle failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
