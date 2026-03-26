import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import type {
  AgentSessionRow,
  AgentSessionStatus,
  AgentTriggerType,
  AgentArtifact,
  ToolCallHistoryEntry,
  PendingApprovalRequest,
} from './interfaces/agentic.interface.js';

/**
 * Strip unicode escape sequences and null bytes that Postgres JSONB rejects.
 * Supabase throws "unsupported Unicode escape sequence" for \uXXXX in string literals.
 */
function sanitizeForJsonb(value: unknown): unknown {
  if (typeof value === 'string') {
    // Remove null bytes and lone surrogates; truncate very long strings
    return (
      value
        .replace(/\u0000/g, '')
        .replace(/\\u0000/g, '')
        // Replace lone high/low surrogates that break JSON
        .replace(/[\uD800-\uDFFF]/g, '?')
    );
  }
  if (Array.isArray(value)) return value.map(sanitizeForJsonb);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeForJsonb(v);
    }
    return out;
  }
  return value;
}

/**
 * AgentStateService — CRUD for agent_sessions table.
 * Replaces openclaw's file-based session storage with Supabase persistence.
 */
@Injectable()
export class AgentStateService {
  private readonly logger = new Logger(AgentStateService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async createSession(options: {
    userId: string;
    triggerType: AgentTriggerType;
    triggerData?: Record<string, unknown>;
    agenticTaskId?: string;
  }): Promise<AgentSessionRow> {
    const { data, error } = await this.supabase.admin
      .from('agent_sessions')
      .insert({
        user_id: options.userId,
        agentic_task_id: options.agenticTaskId ?? null,
        trigger_type: options.triggerType,
        trigger_data: options.triggerData ?? {},
        messages: [],
        tool_call_history: [],
        status: 'running',
        artifacts: [],
        total_tokens_used: 0,
        turns_used: 0,
      })
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(`Failed to create agent session: ${error?.message}`);
    }

    return data as AgentSessionRow;
  }

  async findById(sessionId: string): Promise<AgentSessionRow> {
    const { data, error } = await this.supabase.admin
      .from('agent_sessions')
      .select('*')
      .eq('id', sessionId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Agent session not found: ${sessionId}`);
    }

    return data as AgentSessionRow;
  }

  async update(
    sessionId: string,
    updates: Partial<{
      status: AgentSessionStatus;
      messages: unknown[];
      tool_call_history: ToolCallHistoryEntry[];
      pending_approval: PendingApprovalRequest | null;
      artifacts: AgentArtifact[];
      total_tokens_used: number;
      turns_used: number;
      error_message: string;
      completion_report: string; // constitution-style outcome summary shown to user
      reply_count: number;
      last_reply_at: string;
      is_interactive: boolean;
      session_metadata: Record<string, unknown>;
    }>,
  ): Promise<AgentSessionRow> {
    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (updates.status !== undefined) patch['status'] = updates.status;
    if (updates.messages !== undefined)
      patch['messages'] = sanitizeForJsonb(updates.messages);
    if (updates.tool_call_history !== undefined)
      patch['tool_call_history'] = updates.tool_call_history;
    if (updates.pending_approval !== undefined)
      patch['pending_approval'] = updates.pending_approval;
    if (updates.artifacts !== undefined) patch['artifacts'] = updates.artifacts;
    if (updates.total_tokens_used !== undefined)
      patch['total_tokens_used'] = updates.total_tokens_used;
    if (updates.turns_used !== undefined)
      patch['turns_used'] = updates.turns_used;
    if (updates.error_message !== undefined)
      patch['error_message'] = updates.error_message;
    if (updates.completion_report !== undefined)
      patch['completion_report'] = updates.completion_report;
    if (updates.reply_count !== undefined)
      patch['reply_count'] = updates.reply_count;
    if (updates.last_reply_at !== undefined)
      patch['last_reply_at'] = updates.last_reply_at;
    if (updates.is_interactive !== undefined)
      patch['is_interactive'] = updates.is_interactive;
    if (updates.session_metadata !== undefined)
      patch['session_metadata'] = updates.session_metadata;

    const { data, error } = await this.supabase.admin
      .from('agent_sessions')
      .update(patch)
      .eq('id', sessionId)
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(`Failed to update agent session: ${error?.message}`);
    }

    return data as AgentSessionRow;
  }

  async listForUser(
    userId: string,
    limit = 20,
    options?: { goalId?: string; date?: string },
  ): Promise<AgentSessionRow[]> {
    // Base columns guaranteed by the original migration.
    // Extra columns added in later migrations are tried first; fall back to base
    // if the DB schema is behind (prevents silent [] when a column is missing).
    const fullCols =
      'id, user_id, trigger_type, trigger_data, status, artifacts, pending_approval, error_message, completion_report, turns_used, total_tokens_used, tool_call_history, reply_count, is_interactive, created_at, updated_at';
    const baseCols =
      'id, user_id, trigger_type, trigger_data, status, artifacts, pending_approval, error_message, turns_used, total_tokens_used, tool_call_history, created_at, updated_at';

    const buildQuery = (cols: string) => {
      let q = this.supabase.admin
        .from('agent_sessions')
        .select(cols)
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (options?.goalId) {
        q = q.contains('trigger_data', { goalId: options.goalId });
      }
      if (options?.date) {
        const dayStart = `${options.date}T00:00:00.000Z`;
        const dayEnd   = `${options.date}T23:59:59.999Z`;
        q = q.gte('created_at', dayStart).lte('created_at', dayEnd);
      }
      return q.limit(limit);
    };

    let { data, error } = await buildQuery(fullCols);

    if (error) {
      this.logger.warn(`listForUser full-select failed (${error.message}), retrying with base columns`);
      ({ data, error } = await buildQuery(baseCols));
    }

    if (error) {
      this.logger.error('listForUser base-select also failed', error);
      return [];
    }

    return (data ?? []) as unknown as AgentSessionRow[];
  }

  async cancel(sessionId: string, userId: string): Promise<AgentSessionRow> {
    const session = await this.findById(sessionId);
    if (session.user_id !== userId) {
      throw new NotFoundException(`Agent session not found: ${sessionId}`);
    }
    return this.update(sessionId, { status: 'cancelled' });
  }

  async deleteAllSessions(userId: string): Promise<number> {
    const { data, error } = await this.supabase.admin
      .from('agent_sessions')
      .delete()
      .eq('user_id', userId)
      .select('id');

    if (error) {
      this.logger.error('deleteAllSessions failed', error);
      throw new Error(`deleteAllSessions failed: ${error.message}`);
    }
    return (data ?? []).length;
  }

  async cancelAll(userId: string): Promise<number> {
    const { data, error } = await this.supabase.admin
      .from('agent_sessions')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .in('status', ['pending', 'running', 'suspended'])
      .select('id');

    if (error) {
      this.logger.error('cancelAll failed', error);
      throw new Error(`cancelAll failed: ${error.message}`);
    }
    return (data ?? []).length;
  }
}
