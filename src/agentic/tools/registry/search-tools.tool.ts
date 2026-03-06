import { Injectable } from '@nestjs/common';
import type { AgentTool, AgentToolResult } from '../agent-tool.types.js';
import { textResult, errorResult } from '../agent-tool.types.js';
import type {
  AgentContext,
  ToolRegistrySearchResult,
} from '../../interfaces/agentic.interface.js';
import { SupabaseService } from '../../../supabase/supabase.service.js';
import { LlmRouterService } from '../../../llm/llm-router.service.js';

/**
 * search_tools meta-tool — semantic search over tool_registry.
 * Equivalent to openclaw's dynamic plugin tool discovery.
 * Built as a singleton (not via @AgentToolProvider since it depends on ToolRegistryService).
 */
@Injectable()
export class SearchToolsTool {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
  ) {}

  getTool(): AgentTool {
    const supabase = this.supabase;
    const llm = this.llm;

    return {
      name: 'search_tools',
      description:
        'Search the tool registry for specialized tools by capability. ' +
        'Use when you need to find a tool for a specific task (e.g., "parse Excel file", "send Slack message"). ' +
        'Returns tool names and descriptions. Then use use_tool to execute them.',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description:
              'What you are trying to do (e.g., "extract text from PDF", "create Excel report")',
          },
          limit: { type: 'number', description: 'Max results (default: 5)' },
        },
        required: ['query'],
      },
      riskTier: 0,
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        _context: AgentContext,
      ): Promise<AgentToolResult> {
        const query = params['query'] as string;
        const limit = Math.min(
          10,
          (params['limit'] as number | undefined) ?? 5,
        );

        try {
          const embedding = await llm.embed(query);

          const { data, error } = await supabase.admin.rpc('match_tools', {
            query_embedding: embedding,
            match_count: limit,
            threshold: 0.3,
          });

          if (error) {
            return errorResult(`search_tools failed: ${error.message}`);
          }

          const results = (data as ToolRegistrySearchResult[] | null) ?? [];

          if (results.length === 0) {
            return textResult(
              `No tools found matching "${query}". The available built-in tools may already cover this need.`,
            );
          }

          const lines = results.map(
            (r) =>
              `**${r.tool_name}** (score: ${r.final_score.toFixed(2)})\n  ${r.description}\n  Reversible: ${r.is_reversible ? 'yes' : 'NO — requires approval'}`,
          );

          return textResult(
            `Tools matching "${query}":\n\n${lines.join('\n\n')}`,
          );
        } catch (err) {
          return errorResult(`search_tools failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
