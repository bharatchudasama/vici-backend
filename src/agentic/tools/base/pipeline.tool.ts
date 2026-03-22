import { Injectable } from '@nestjs/common';
import { PipelineStateService } from '../../pipeline-state.service.js';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { textResult, errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';
import type { AgentContext } from '../../interfaces/agentic.interface.js';

/**
 * PipelineTool — two tools for chained data pipeline tasks.
 *
 * Problem solved: in a 6-task chain (download → EDA → clean → engineer → model → report),
 * each task needs to find the file the previous task produced. mem0 doesn't store file paths.
 * These tools use the pipeline_state table as a simple linked list per goal.
 *
 * Usage pattern:
 *   Task 1 (download): pipeline_write_state → records storage key + summary
 *   Task 2 (EDA):      pipeline_read_state  → gets task 1's storage key → reads the file
 *   Task N (final):    chain processor calls PipelineStateService.clear() automatically
 */
@Injectable()
@AgentToolProvider({ category: 'file', optional: false })
export class PipelineTool {
  constructor(private readonly pipelineState: PipelineStateService) {}

  getTools(): AgentTool[] {
    return [
      tagTool(this.readStateTool(), { category: 'file', optional: false }),
      tagTool(this.writeStateTool(), { category: 'file', optional: false }),
    ];
  }

  private readStateTool(): AgentTool {
    const pipelineState = this.pipelineState;
    return {
      name: 'pipeline_read_state',
      description:
        'Read the pipeline state for a goal — returns the last completed step\'s output storage key and summary. Use this at the START of any data pipeline task to find what the previous task produced (e.g., the cleaned CSV path, the model file path). Returns null if no prior steps exist.',
      inputSchema: {
        type: 'object',
        properties: {
          goal_id: {
            type: 'string',
            description: 'The goal ID this pipeline belongs to.',
          },
        },
        required: ['goal_id'],
      },
      riskTier: 0,
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        const goalId = params['goal_id'] as string;
        try {
          const result = await pipelineState.read(goalId, context.userId);

          if (!result.found || !result.last_step) {
            return textResult('No prior pipeline steps found for this goal. This is the first step.');
          }

          const { last_step, all_steps } = result;
          const stepsDesc = all_steps
            .map((s) => `  Step ${s.step_number} "${s.step_name}" [${s.status}]${s.output_storage_key ? ` → ${s.output_storage_key}` : ''}${s.output_summary ? `: ${s.output_summary}` : ''}`)
            .join('\n');

          return textResult(
            `Pipeline state for goal ${goalId}:\n` +
            `Last completed step: "${last_step.step_name}" (step ${last_step.step_number})\n` +
            `Output storage key: ${last_step.output_storage_key ?? 'none'}\n` +
            `Summary: ${last_step.output_summary ?? 'none'}\n\n` +
            `All steps:\n${stepsDesc}`,
          );
        } catch (err) {
          return errorResult(`pipeline_read_state failed: ${(err as Error).message}`);
        }
      },
    };
  }

  private writeStateTool(): AgentTool {
    const pipelineState = this.pipelineState;
    return {
      name: 'pipeline_write_state',
      description:
        'Record the output of the current pipeline step so the NEXT task in the chain can find it. Call this AFTER producing your output (saving a file, completing analysis). Provide the storage_key of the file you saved and a brief summary of what it contains.',
      inputSchema: {
        type: 'object',
        properties: {
          goal_id: {
            type: 'string',
            description: 'The goal ID this pipeline belongs to.',
          },
          step_name: {
            type: 'string',
            description: 'Short snake_case name for this step, e.g. "download_dataset", "eda", "feature_engineering", "train_model".',
          },
          step_number: {
            type: 'number',
            description: 'Step index (0-based). Use 0 for first step, 1 for second, etc.',
          },
          output_storage_key: {
            type: 'string',
            description: 'Supabase Storage path of the file this step produced, e.g. "pipelines/goal-id/cleaned_data.csv". Omit if no file was saved.',
          },
          output_summary: {
            type: 'string',
            description: 'Brief description (max 300 chars) of what this step produced. The next task will read this to understand what\'s available.',
          },
          status: {
            type: 'string',
            enum: ['completed', 'failed', 'skipped'],
            description: 'Outcome of this step. Default: completed.',
          },
        },
        required: ['goal_id', 'step_name', 'step_number'],
      },
      riskTier: 0,
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        const goalId = params['goal_id'] as string;
        const stepName = params['step_name'] as string;
        const stepNumber = params['step_number'] as number;
        const outputStorageKey = params['output_storage_key'] as string | undefined;
        const outputSummary = params['output_summary'] as string | undefined;
        const status = (params['status'] as 'completed' | 'failed' | 'skipped' | undefined) ?? 'completed';

        try {
          // Get existing pipeline_run_id if one exists (so all steps share the same run)
          const existing = await pipelineState.read(goalId, context.userId);
          const pipelineRunId = existing.pipeline_run_id ?? undefined;

          const runId = await pipelineState.write({
            goalId,
            userId: context.userId,
            pipelineRunId,
            stepName,
            stepNumber,
            outputStorageKey,
            outputSummary,
            status,
          });

          return textResult(
            `Pipeline state saved: step "${stepName}" (${stepNumber}) recorded.\n` +
            `Storage key: ${outputStorageKey ?? 'none'}\n` +
            `Run ID: ${runId}\n` +
            `Next task can call pipeline_read_state(goal_id="${goalId}") to find this output.`,
          );
        } catch (err) {
          return errorResult(`pipeline_write_state failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
