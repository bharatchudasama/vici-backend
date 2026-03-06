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

  async listForUser(userId: string, limit = 20): Promise<AgentSessionRow[]> {
    const { data, error } = await this.supabase.admin
      .from('agent_sessions')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      this.logger.error('listForUser failed', error);
      return [];
    }

    return (data ?? []) as AgentSessionRow[];
  }

  async cancel(sessionId: string, userId: string): Promise<AgentSessionRow> {
    const session = await this.findById(sessionId);
    if (session.user_id !== userId) {
      throw new NotFoundException(`Agent session not found: ${sessionId}`);
    }
    return this.update(sessionId, { status: 'cancelled' });
  }
}
