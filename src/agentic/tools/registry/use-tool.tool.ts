import { Injectable } from '@nestjs/common';
import type { AgentTool, AgentToolResult } from '../agent-tool.types.js';
import { errorResult } from '../agent-tool.types.js';
import type { AgentContext } from '../../interfaces/agentic.interface.js';

/**
 * use_tool meta-tool — execute any tool from the registry by name.
 * Equivalent to openclaw's dynamic plugin tool execution.
 * The actual tool lookup is delegated to ToolRegistryService which injects
 * the registry at construction time (avoids circular dep).
 */
@Injectable()
export class UseToolTool {
  // Registry injected by ToolRegistryService after assembly
  private toolLookup: ((name: string) => AgentTool | undefined) | null = null;

  setToolLookup(fn: (name: string) => AgentTool | undefined): void {
    this.toolLookup = fn;
  }

  getTool(): AgentTool {
    const self = this;

    return {
      name: 'use_tool',
      description:
        'Execute any tool from the registry by name. ' +
        'First use search_tools to find the right tool name, then call use_tool with that name and params.',
      inputSchema: {
        type: 'object',
        properties: {
          tool_name: {
            type: 'string',
            description: 'Exact tool name from search_tools results',
          },
          params: {
            type: 'object',
            description: 'Parameters to pass to the tool (as JSON object)',
            properties: {},
          },
        },
        required: ['tool_name', 'params'],
      },
      riskTier: 0, // will be overridden at dispatch time based on the target tool
      async execute(
        toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
        signal?: AbortSignal,
      ): Promise<AgentToolResult> {
        const toolName = params['tool_name'] as string;
        const toolParams =
          (params['params'] as Record<string, unknown> | undefined) ?? {};

        if (!self.toolLookup) {
          return errorResult('use_tool: tool registry not initialized');
        }

        const tool = self.toolLookup(toolName);
        if (!tool) {
          return errorResult(
            `use_tool: tool "${toolName}" not found in registry. Use search_tools to find available tools.`,
          );
        }

        // Delegate to the actual tool (wrapping already applied at assembly time)
        return tool.execute(toolCallId, toolParams, context, signal);
      },
    };
  }
}
