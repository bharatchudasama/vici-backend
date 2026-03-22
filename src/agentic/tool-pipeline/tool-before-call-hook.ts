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

/** Normalize Python/JS code for deduplication: strip comments, collapse whitespace, lowercase. */
function normalizeCode(code: string): string {
  return code
    .replace(/#[^\n]*/g, '') // strip Python single-line comments
    .replace(/\/\/[^\n]*/g, '') // strip JS single-line comments
    .replace(/\/\*[\s\S]*?\*\//g, '') // strip block comments
    .replace(/\s+/g, ' ') // collapse whitespace
    .trim()
    .toLowerCase();
}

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
        const msg =
          tool.name === 'execute_code'
            ? 'STOP: You have already run equivalent code in this session. ' +
              'Do not re-run it. Use the output you already have. ' +
              'Call create_document with the results you already printed, then call mark_task_complete.'
            : tool.name === 'create_document'
            ? 'STOP: You already created a document. Do NOT create another version of it. ' +
              'Your task is complete. Call task_list (status=pending) to get task IDs, then call mark_task_complete immediately.'
            : tool.name === 'file_write'
            ? 'STOP: You have already written this file. Do not overwrite it again. ' +
              'Call memory_store with the file path, then call mark_task_complete.'
            : tool.name === 'reshuffle_plan'
            ? 'STOP: reshuffle_plan called too many times or failed. The user may not have an active VICI goal. ' +
              'Call create_document immediately with a revised plan based on the constraints described in the task.'
            : tool.name === 'create_task'
            ? 'STOP: create_task called too many times. Stop creating tasks. ' +
              'Call create_document with a summary plan, then mark_task_complete.'
            : `STOP: "${tool.name}" called too many times. ` +
              `Call task_list (status=pending) then mark_task_complete now.`;
        return errorResult(msg);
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
      // Special case: execute_code — check normalized code against entire session history
      if (toolName === 'execute_code') {
        const code = (params['code'] as string | undefined) ?? '';
        const normalizedHash = crypto
          .createHash('sha256')
          .update('execute_code:normalized:' + normalizeCode(code))
          .digest('hex')
          .slice(0, 16);
        const alreadyRan = history.some((e) => e.hash === normalizedHash);
        if (alreadyRan) return true;
      }

      const hash = hashCall(toolName, params);
      const window = history.slice(-LOOP_WINDOW_SIZE);

      // Check 1: same semantic hash ≥ LOOP_THRESHOLD times
      // create_document: threshold = 1 — cap is 1 document per task
      const threshold = toolName === 'create_document' ? 1 : LOOP_THRESHOLD;
      const hashCount = window.filter((e) => e.hash === hash).length;
      if (hashCount >= threshold) return true;

      // Check 2: hard per-tool total cap (prevents infinite loops on any tool)
      // Caps tuned for 25-turn sessions with data science pipelines in mind
      const TOOL_TOTAL_CAP: Partial<Record<string, number>> = {
        web_search: 5,                  // raised from 3 — research tasks need more searches
        web_fetch: 5,                   // matches web_search cap
        find_contact: 5,                // max 5 contact lookups per task
        openalex_search: 3,             // max 3 OpenAlex searches per task
        semantic_scholar_search: 3,     // max 3 Semantic Scholar searches per task
        execute_code: 8,                // raised from 4 — data science pipelines need 6-8 code runs
        create_document: 1,             // max 1 document per task — create_document is terminal
        file_write: 6,                  // max 6 file writes per task
        draft_email: 2,                 // max 2 email drafts per task
        reshuffle_plan: 2,              // max 2 reshuffle attempts — if fails, use create_document
        create_task: 5,                 // max 5 task creations per agent run
      };
      const cap = TOOL_TOTAL_CAP[toolName];
      if (cap !== undefined) {
        const totalCount = history.filter(
          (e) => e.tool_name === toolName,
        ).length;
        if (totalCount >= cap) return true;
      }

      // Check 3: combined research budget cap.
      // Total academic search + web tools per session ≤ 8.
      // Raised from 4 — constitution says "VICI reads 40 papers overnight" which needs real search depth.
      const researchTools = ['openalex_search', 'semantic_scholar_search', 'web_search', 'web_fetch'];
      const COMBINED_RESEARCH_CAP = 8;
      if (researchTools.includes(toolName)) {
        const totalResearchCalls = history.filter(
          (e) => researchTools.includes(e.tool_name),
        ).length;
        if (totalResearchCalls >= COMBINED_RESEARCH_CAP) return true;
      }

      // Check 4: post-document research gate.
      // Once create_document has been called, block further research tools.
      // The document is the deliverable — no more research after it is created.
      const postDocBlockedTools = new Set(['openalex_search', 'semantic_scholar_search', 'web_search']);
      if (postDocBlockedTools.has(toolName)) {
        const documentAlreadyCreated = history.some(
          (e) => e.tool_name === 'create_document',
        );
        if (documentAlreadyCreated) return true;
      }

      return false;
    },
    record(toolName: string, params: Record<string, unknown>): void {
      // For execute_code, store the normalized hash so check() can find it
      const hash =
        toolName === 'execute_code'
          ? crypto
              .createHash('sha256')
              .update(
                'execute_code:normalized:' +
                  normalizeCode((params['code'] as string | undefined) ?? ''),
              )
              .digest('hex')
              .slice(0, 16)
          : hashCall(toolName, params);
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
    case 'create_document': {
      // Hash title + first 200 chars of content — catches same document re-created with a
      // slightly different title (the most common loop pattern with gpt-4o-mini).
      const title = (params['title'] as string | undefined) ?? '';
      const content = ((params['content'] as string | undefined) ?? '').slice(0, 200);
      key = `${toolName}:${title}:${content}`;
      break;
    }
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
