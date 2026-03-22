import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { randomUUID } from 'crypto';

export interface PipelineStep {
  step_name: string;
  step_number: number;
  output_storage_key: string | null;
  output_summary: string | null;
  status: 'completed' | 'failed' | 'skipped';
  created_at: string;
}

export interface PipelineReadResult {
  found: boolean;
  pipeline_run_id: string | null;
  last_step: PipelineStep | null;
  all_steps: PipelineStep[];
}

@Injectable()
export class PipelineStateService {
  private readonly logger = new Logger(PipelineStateService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /**
   * Read the current pipeline state for a goal.
   * Returns the last completed step and all steps in order.
   * Used by downstream tasks to find where the pipeline left off.
   */
  async read(goalId: string, userId: string): Promise<PipelineReadResult> {
    const { data, error } = await this.supabase.admin
      .from('pipeline_state')
      .select('step_name, step_number, output_storage_key, output_summary, status, created_at, pipeline_run_id')
      .eq('goal_id', goalId)
      .eq('user_id', userId)
      .order('step_number', { ascending: true })
      .order('created_at', { ascending: true });

    if (error) {
      this.logger.warn(`pipeline_read failed goal=${goalId}: ${error.message}`);
      return { found: false, pipeline_run_id: null, last_step: null, all_steps: [] };
    }

    const rows = (data ?? []) as (PipelineStep & { pipeline_run_id: string })[];
    if (rows.length === 0) {
      return { found: false, pipeline_run_id: null, last_step: null, all_steps: [] };
    }

    const completed = rows.filter((r) => r.status === 'completed');
    const last_step = completed.length > 0 ? completed[completed.length - 1] : null;
    const pipeline_run_id = rows[rows.length - 1]?.pipeline_run_id ?? null;

    return {
      found: true,
      pipeline_run_id,
      last_step,
      all_steps: rows,
    };
  }

  /**
   * Write a step result to pipeline state.
   * If pipeline_run_id is null, generates a new one (first step in a new run).
   * Returns the pipeline_run_id (pass to subsequent steps).
   */
  async write(params: {
    goalId: string;
    userId: string;
    pipelineRunId?: string;
    stepName: string;
    stepNumber: number;
    outputStorageKey?: string;
    outputSummary?: string;
    status?: 'completed' | 'failed' | 'skipped';
  }): Promise<string> {
    const pipelineRunId = params.pipelineRunId ?? randomUUID();

    const { error } = await this.supabase.admin
      .from('pipeline_state')
      .insert({
        user_id: params.userId,
        goal_id: params.goalId,
        pipeline_run_id: pipelineRunId,
        step_name: params.stepName,
        step_number: params.stepNumber,
        output_storage_key: params.outputStorageKey ?? null,
        output_summary: params.outputSummary?.slice(0, 300) ?? null,
        status: params.status ?? 'completed',
      });

    if (error) {
      this.logger.warn(`pipeline_write failed goal=${params.goalId} step=${params.stepName}: ${error.message}`);
    } else {
      this.logger.debug(
        `pipeline_write: goal=${params.goalId} step=${params.stepName}(${params.stepNumber}) key=${params.outputStorageKey ?? 'none'}`,
      );
    }

    return pipelineRunId;
  }

  /**
   * Clear all pipeline state for a goal after the pipeline completes.
   * Called by the chain processor when the final task in a goal's chain finishes.
   */
  async clear(goalId: string, userId: string): Promise<void> {
    const { error } = await this.supabase.admin
      .from('pipeline_state')
      .delete()
      .eq('goal_id', goalId)
      .eq('user_id', userId);

    if (error) {
      this.logger.warn(`pipeline_clear failed goal=${goalId}: ${error.message}`);
    } else {
      this.logger.debug(`pipeline_clear: cleared state for goal=${goalId}`);
    }
  }
}
