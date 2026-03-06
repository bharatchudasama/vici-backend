import type { AgentTool, AgentToolResult } from '../tools/agent-tool.types.js';
import type { AgentContext } from '../interfaces/agentic.interface.js';

/**
 * wrapToolParamNormalization — coerce param types before passing to tool.
 * Adapted from openclaw's wrapToolParamNormalization.
 *
 * Handles: string→number where schema says number, trimming strings.
 */
export function wrapToolParamNormalization(tool: AgentTool): AgentTool {
  const schema = tool.inputSchema;

  return {
    ...tool,
    async execute(
      toolCallId: string,
      params: Record<string, unknown>,
      context: AgentContext,
      signal?: AbortSignal,
    ): Promise<AgentToolResult> {
      const normalized: Record<string, unknown> = {};

      for (const [key, value] of Object.entries(params)) {
        const propSchema = schema.properties[key] as
          | Record<string, unknown>
          | undefined;
        const expectedType = propSchema?.['type'];

        if (expectedType === 'number' && typeof value === 'string') {
          const parsed = Number(value);
          normalized[key] = isNaN(parsed) ? value : parsed;
        } else if (expectedType === 'boolean' && typeof value === 'string') {
          normalized[key] = value === 'true' || value === '1';
        } else if (typeof value === 'string') {
          normalized[key] = value.trim();
        } else {
          normalized[key] = value;
        }
      }

      return tool.execute(toolCallId, normalized, context, signal);
    },
  };
}
