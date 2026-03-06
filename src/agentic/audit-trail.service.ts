import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';

export type AuditEventType =
  | 'session_start'
  | 'session_end'
  | 'intent_parsed'
  | 'graph_planned'
  | 'tool_call'
  | 'tool_result'
  | 'tool_error'
  | 'capability_discovered'
  | 'discovery_failed'
  | 'critic_check'
  | 'critic_fail'
  | 'critic_retry'
  | 'approval_required'
  | 'approval_granted'
  | 'approval_rejected'
  | 'loop_detected'
  | 'context_overflow'
  | 'max_turns'
  | 'playbook_used'
  | 'playbook_recorded';

export interface AuditEventPayload {
  sessionId: string;
  userId: string;
  eventType: AuditEventType;
  toolName?: string;
  riskTier?: number;
  params?: Record<string, unknown>;
  resultSummary?: string;
  rationale?: string;
  tokensUsed?: number;
  durationMs?: number;
  meta?: Record<string, unknown>;
}

/**
 * AuditTrailService — write-only append to audit_events.
 * Fire-and-forget: never throws, never blocks the agent loop.
 * Fulfills: "complete audit trail for every decision/tool call/output."
 */
@Injectable()
export class AuditTrailService {
  private readonly logger = new Logger(AuditTrailService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /** Fire-and-forget audit write. Never throws. */
  emit(payload: AuditEventPayload): void {
    this.supabase.admin
      .from('audit_events')
      .insert({
        session_id: payload.sessionId,
        user_id: payload.userId,
        event_type: payload.eventType,
        tool_name: payload.toolName ?? null,
        risk_tier: payload.riskTier ?? null,
        params: payload.params ?? null,
        result_summary: payload.resultSummary?.slice(0, 500) ?? null,
        rationale: payload.rationale?.slice(0, 500) ?? null,
        tokens_used: payload.tokensUsed ?? 0,
        duration_ms: payload.durationMs ?? null,
        meta: payload.meta ?? {},
      })
      .then(
        () => {},
        (err: unknown) => {
          this.logger.warn(
            `audit_events insert failed: ${(err as Error).message}`,
          );
        },
      );
  }

  /** Convenience: log a tool call start */
  toolCall(opts: {
    sessionId: string;
    userId: string;
    toolName: string;
    riskTier: number;
    params: Record<string, unknown>;
    rationale?: string;
  }): void {
    this.emit({
      sessionId: opts.sessionId,
      userId: opts.userId,
      eventType: 'tool_call',
      toolName: opts.toolName,
      riskTier: opts.riskTier,
      params: this.sanitizeParams(opts.params),
      rationale: opts.rationale,
    });
  }

  /** Convenience: log a tool result */
  toolResult(opts: {
    sessionId: string;
    userId: string;
    toolName: string;
    riskTier: number;
    success: boolean;
    resultSummary: string;
    durationMs: number;
    tokensUsed?: number;
  }): void {
    this.emit({
      sessionId: opts.sessionId,
      userId: opts.userId,
      eventType: opts.success ? 'tool_result' : 'tool_error',
      toolName: opts.toolName,
      riskTier: opts.riskTier,
      resultSummary: opts.resultSummary,
      durationMs: opts.durationMs,
      tokensUsed: opts.tokensUsed,
    });
  }

  private sanitizeParams(
    params: Record<string, unknown>,
  ): Record<string, unknown> {
    // Redact fields that might contain sensitive data
    const REDACT = new Set([
      'password',
      'token',
      'secret',
      'key',
      'auth',
      'body_text',
      'body_html',
      'code',
    ]);
    const safe: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(params)) {
      if (REDACT.has(k.toLowerCase())) {
        safe[k] = '[REDACTED]';
      } else if (typeof v === 'string' && v.length > 200) {
        safe[k] = v.slice(0, 200) + '…';
      } else {
        safe[k] = v;
      }
    }
    return safe;
  }
}
