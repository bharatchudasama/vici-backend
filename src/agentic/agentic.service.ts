import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import type {
  AgenticTaskRow,
  CreateAgenticTaskPayload,
  UpdateAgenticTaskPayload,
} from './interfaces/agentic.interface.js';

/**
 * AgenticService — CRUD layer for agentic_tasks table.
 * Used by ProactiveService to track task execution lifecycle.
 */
@Injectable()
export class AgenticService {
  private readonly logger = new Logger(AgenticService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async create(payload: CreateAgenticTaskPayload): Promise<AgenticTaskRow> {
    const { data, error } = await this.supabase.admin
      .from('agentic_tasks')
      .insert({
        user_id: payload.user_id,
        goal_id: payload.goal_id ?? null,
        task_id: payload.task_id ?? null,
        task_type: payload.task_type,
        classification: payload.classification,
        status: payload.status,
        input_data: payload.input_data,
        skills_used: payload.skills_used ?? [],
        tokens_used: 0,
        tool_calls_count: 0,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(`Failed to create agentic task: ${error?.message}`);
    }

    return data as AgenticTaskRow;
  }

  async update(
    agenticTaskId: string,
    updates: UpdateAgenticTaskPayload,
  ): Promise<AgenticTaskRow> {
    const patch: Record<string, unknown> = {};

    if (updates.status !== undefined) patch['status'] = updates.status;
    if (updates.draft_output !== undefined)
      patch['draft_output'] = updates.draft_output;
    if (updates.final_output !== undefined)
      patch['final_output'] = updates.final_output;
    if (updates.skills_used !== undefined)
      patch['skills_used'] = updates.skills_used;
    if (updates.tokens_used !== undefined)
      patch['tokens_used'] = updates.tokens_used;
    if (updates.tool_calls_count !== undefined)
      patch['tool_calls_count'] = updates.tool_calls_count;
    if (updates.execution_time_ms !== undefined)
      patch['execution_time_ms'] = updates.execution_time_ms;
    if (updates.error_message !== undefined)
      patch['error_message'] = updates.error_message;
    if (updates.friction_report !== undefined)
      patch['friction_report'] = updates.friction_report;
    if (updates.output_file_paths !== undefined)
      patch['output_file_paths'] = updates.output_file_paths;
    if (updates.approved_at !== undefined)
      patch['approved_at'] = updates.approved_at?.toISOString();
    if (updates.completed_at !== undefined)
      patch['completed_at'] = updates.completed_at?.toISOString();

    const { data, error } = await this.supabase.admin
      .from('agentic_tasks')
      .update(patch)
      .eq('agentic_task_id', agenticTaskId)
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(`Failed to update agentic task: ${error?.message}`);
    }

    return data as AgenticTaskRow;
  }

  async findById(agenticTaskId: string): Promise<AgenticTaskRow> {
    const { data, error } = await this.supabase.admin
      .from('agentic_tasks')
      .select('*')
      .eq('agentic_task_id', agenticTaskId)
      .single();

    if (error || !data) {
      throw new NotFoundException('Agentic task not found');
    }

    return data as AgenticTaskRow;
  }

  async listForUser(userId: string): Promise<AgenticTaskRow[]> {
    const { data, error } = await this.supabase.admin
      .from('agentic_tasks')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      this.logger.error('listForUser failed', error);
      return [];
    }

    return (data ?? []) as AgenticTaskRow[];
  }

  async approve(
    agenticTaskId: string,
    userId: string,
  ): Promise<AgenticTaskRow> {
    const task = await this.findById(agenticTaskId);

    if (task.user_id !== userId) {
      throw new NotFoundException('Agentic task not found');
    }

    if (task.status !== 'awaiting_approval') {
      throw new Error(`Task is not awaiting approval (status: ${task.status})`);
    }

    return this.update(agenticTaskId, {
      status: 'approved',
      approved_at: new Date(),
    });
  }

  /** Get total tokens used today for a user (for budget enforcement). */
  async getTokensUsedToday(userId: string): Promise<number> {
    const today = new Date().toISOString().split('T')[0];

    const { data, error } = await this.supabase.admin
      .from('agentic_tasks')
      .select('tokens_used')
      .eq('user_id', userId)
      .gte('created_at', `${today}T00:00:00Z`);

    if (error || !data) return 0;

    return data.reduce((sum, t) => sum + ((t.tokens_used as number) || 0), 0);
  }
}
