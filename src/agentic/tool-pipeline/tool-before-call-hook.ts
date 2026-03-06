import * as crypto from 'crypto';
import type { AgentTool, AgentToolResult } from '../tools/agent-tool.types.js';
import type {
  AgentContext,
  ToolCallHistoryEntry,
} from '../interfaces/agentic.interface.js';
import { errorResult } from '../tools/agent-tool.types.js';

/** SHA256 loop detection — sliding window of last N call hashes */
const LOOP_WINDOW_SIZE = 30;
const LOOP_THRESHOLD = 3; // same semantic hash appearing ≥3 times in window = loop

export interface LoopDetector {
  history: ToolCallHistoryEntry[];
  check(toolName: string, params: Record<string, unknown>): boolean;
  record(toolName: string, params: Record<string, unknown>): void;
}

export interface ToolRecorder {
  recordCall(toolName: string, params: Record<string, unknown>): void;
  recordOutcome(toolName: string, success: boolean): void;
}

export interface BeforeCallHooks {
  loopDetector: LoopDetector;
  recorder: ToolRecorder;
}

/**
 * wrapToolWithBeforeCallHook — loop detection + call recording.
 * Directly adapted from openclaw's wrapToolWithBeforeToolCallHook.
 *
 * Before execute():
 *   1. Loop detection: if same hash appears ≥ LOOP_THRESHOLD in sliding window → circuit break
 *   2. Record: add to history
 * After execute():
 *   3. Record outcome (success/failure)
 */
export function wrapToolWithBeforeCallHook(
  tool: AgentTool,
  hooks: BeforeCallHooks,
): AgentTool {
  return {
    ...tool,
    async execute(
      toolCallId: string,
      params: Record<string, unknown>,
      context: AgentContext,
      signal?: AbortSignal,
    ): Promise<AgentToolResult> {
      // 1. Loop detection check (circuit breaker)
      const isLooping = hooks.loopDetector.check(tool.name, params);
      if (isLooping) {
        return errorResult(
          `Loop detected: "${tool.name}" has been called with the same parameters ` +
            `${LOOP_THRESHOLD}+ times. Stop calling this tool. ` +
            `Consolidate what you have gathered and use create_document to save findings as an artifact, ` +
            `or use draft_email to prepare a communication. Do not call "${tool.name}" again.`,
        );
      }

      // 2. Record call in sliding window
      hooks.loopDetector.record(tool.name, params);
      hooks.recorder.recordCall(tool.name, params);

      let result: AgentToolResult;
      try {
        result = await tool.execute(toolCallId, params, context, signal);
        // 3. Record outcome
        hooks.recorder.recordOutcome(tool.name, !result.isError);
        return result;
      } catch (err) {
        hooks.recorder.recordOutcome(tool.name, false);
        throw err;
      }
    },
  };
}

/** Build a LoopDetector backed by a mutable history array (stored in session). */
export function createLoopDetector(
  history: ToolCallHistoryEntry[],
): LoopDetector {
  return {
    history,
    check(toolName: string, params: Record<string, unknown>): boolean {
      const hash = hashCall(toolName, params);
      const window = history.slice(-LOOP_WINDOW_SIZE);

      // Check 1: same semantic hash ≥ LOOP_THRESHOLD times
      const hashCount = window.filter((e) => e.hash === hash).length;
      if (hashCount >= LOOP_THRESHOLD) return true;

      // Check 2: hard per-tool total cap for search tools (prevents infinite searching)
      // Content tools (create_document, draft_email) are capped by hash check since same title/subject collides.
      const TOOL_TOTAL_CAP: Partial<Record<string, number>> = {
        web_search: 5,
        web_fetch: 6,
      };
      const cap = TOOL_TOTAL_CAP[toolName];
      if (cap !== undefined) {
        const totalCount = history.filter(
          (e) => e.tool_name === toolName,
        ).length;
        if (totalCount >= cap) return true;
      }

      return false;
    },
    record(toolName: string, params: Record<string, unknown>): void {
      const hash = hashCall(toolName, params);
      history.push({
        hash,
        tool_name: toolName,
        timestamp: new Date().toISOString(),
      });
      // Keep sliding window trimmed
      if (history.length > LOOP_WINDOW_SIZE * 2) {
        history.splice(0, history.length - LOOP_WINDOW_SIZE);
      }
    },
  };
}

/**
 * Build a semantic hash for loop detection.
 * For content-heavy tools (create_document, draft_email), hash only the identifying
 * fields (title, to/subject) so that repeated calls with the same intent but slightly
 * different content are detected as loops.
 */
function hashCall(toolName: string, params: Record<string, unknown>): string {
  let key: string;
  switch (toolName) {
    case 'create_document':
      key = `${toolName}:${(params['title'] as string | undefined) ?? ''}`;
      break;
    case 'draft_email':
    case 'send_email':
      key = `${toolName}:${(params['to'] as string | undefined) ?? ''}:${(params['subject'] as string | undefined) ?? ''}`;
      break;
    case 'web_search':
      // Hash first 80 chars of query so minor query variations still collide
      key = `${toolName}:${((params['query'] as string | undefined) ?? '').slice(0, 80)}`;
      break;
    case 'web_fetch':
      key = `${toolName}:${(params['url'] as string | undefined) ?? ''}`;
      break;
    default:
      key = toolName + JSON.stringify(params);
  }
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);
}
