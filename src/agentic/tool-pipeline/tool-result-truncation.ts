import type { AgentTool, AgentToolResult } from '../tools/agent-tool.types.js';
import type { AgentContext } from '../interfaces/agentic.interface.js';

const DEFAULT_MAX_CHARS = 4000; // was 8000 — halves accumulated web result tokens in history

/**
 * wrapToolWithResultTruncation — clamp tool output to maxCharsPerBlock.
 * Adapted from openclaw's tool-result-truncation.
 * Prevents context window overflow from large tool outputs.
 */
export function wrapToolWithResultTruncation(
  tool: AgentTool,
  maxCharsPerBlock = DEFAULT_MAX_CHARS,
): AgentTool {
  return {
    ...tool,
    async execute(
      toolCallId: string,
      params: Record<string, unknown>,
      context: AgentContext,
      signal?: AbortSignal,
    ): Promise<AgentToolResult> {
      const result = await tool.execute(toolCallId, params, context, signal);
      return {
        ...result,
        content: result.content.map((block) => {
          if (block.type === 'text' && block.text.length > maxCharsPerBlock) {
            return {
              type: 'text' as const,
              text:
                block.text.slice(0, maxCharsPerBlock) +
                '\n\n[TRUNCATED — output exceeded limit]',
            };
          }
          return block;
        }),
      };
    },
  };
}
