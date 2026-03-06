import type { AgentTool, AgentToolResult } from '../tools/agent-tool.types.js';
import type {
  AgentContext,
  PendingApprovalRequest,
} from '../interfaces/agentic.interface.js';
import { errorResult } from '../tools/agent-tool.types.js';

export type NonReversibleCallback = (
  tool: AgentTool,
  params: Record<string, unknown>,
  toolCallId: string,
  context: AgentContext,
) => Promise<void>;

/**
 * wrapToolWithGuardrail — suspend loop when a Tier 2+ tool is called.
 * Equivalent to openclaw's auth/owner checks that block execution.
 *
 * If tool.riskTier >= 2:
 *   1. Call onNonReversible (which saves PendingApprovalRequest to session)
 *   2. Return error to LLM telling it to await user approval
 *   3. Does NOT call tool.execute()
 *
 * Tier 0/1 tools pass through immediately.
 */
export function wrapToolWithGuardrail(
  tool: AgentTool,
  onNonReversible: NonReversibleCallback,
): AgentTool {
  if (tool.riskTier < 2) return tool;

  return {
    ...tool,
    async execute(
      toolCallId: string,
      params: Record<string, unknown>,
      context: AgentContext,
      signal?: AbortSignal,
    ): Promise<AgentToolResult> {
      void signal; // not used here — guardrail fires before execute
      await onNonReversible(tool, params, toolCallId, context);
      return errorResult(
        `Action suspended: "${tool.name}" requires user approval before execution. ` +
          `The session is now suspended. Once the user approves via POST /api/v1/agentic/sessions/${context.sessionId}/approve, ` +
          `this tool call will be executed and the loop will resume.`,
      );
    },
  };
}

/** Build a PendingApprovalRequest for storage in the session. */
export function buildPendingApproval(
  tool: AgentTool,
  params: Record<string, unknown>,
  toolCallId: string,
  sessionId: string,
): PendingApprovalRequest {
  const preview = buildPreview(tool.name, params);
  return {
    tool_name: tool.name,
    tool_call_id: toolCallId,
    params,
    preview,
    session_id: sessionId,
  };
}

function buildPreview(
  toolName: string,
  params: Record<string, unknown>,
): string {
  switch (toolName) {
    case 'send_email': {
      const to = params['to'] as string | undefined;
      const subject = params['subject'] as string | undefined;
      return `Send email to "${to ?? 'unknown'}" with subject "${subject ?? 'unknown'}"`;
    }
    case 'spawn_subtask': {
      const task = params['task'] as string | undefined;
      return `Spawn async sub-task: "${task ?? 'unknown'}"`;
    }
    default:
      return `Execute "${toolName}" with params: ${JSON.stringify(params).slice(0, 200)}`;
  }
}
