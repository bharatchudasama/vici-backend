import type { AgentTool, AgentToolResult } from '../tools/agent-tool.types.js';
import type { AgentContext } from '../interfaces/agentic.interface.js';
import { errorResult } from '../tools/agent-tool.types.js';

/**
 * wrapToolWithAbortSignal — check abort signal before execution.
 * Same as openclaw's wrapToolWithAbortSignal.
 */
export function wrapToolWithAbortSignal(
  tool: AgentTool,
  signal?: AbortSignal,
): AgentTool {
  if (!signal) return tool;

  return {
    ...tool,
    async execute(
      toolCallId: string,
      params: Record<string, unknown>,
      context: AgentContext,
      innerSignal?: AbortSignal,
    ): Promise<AgentToolResult> {
      if (signal.aborted) {
        return errorResult('Tool execution aborted: agent run was cancelled.');
      }
      return tool.execute(toolCallId, params, context, innerSignal ?? signal);
    },
  };
}
