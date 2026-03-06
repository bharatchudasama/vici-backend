import { Injectable } from '@nestjs/common';
import { MemoryService } from '../../../memory/memory.service.js';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { textResult, errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';
import type { AgentContext } from '../../interfaces/agentic.interface.js';

@Injectable()
@AgentToolProvider({ category: 'memory', optional: false })
export class MemoryTool {
  constructor(private readonly memory: MemoryService) {}

  getTools(): AgentTool[] {
    return [
      tagTool(this.memoryRecallTool(), { category: 'memory', optional: false }),
      tagTool(this.memoryStoreTool(), { category: 'memory', optional: false }),
    ];
  }

  private memoryRecallTool(): AgentTool {
    const memory = this.memory;
    return {
      name: 'memory_recall',
      description:
        "Retrieve relevant facts from the user's long-term memory. Call before starting complex tasks.",
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description:
              'What to search for in memory (e.g., "user preferences", "goal details", "past decisions")',
          },
          limit: {
            type: 'number',
            description: 'Max facts to return (default: 10)',
          },
        },
        required: ['query'],
      },
      riskTier: 0,
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        try {
          const facts = await memory.retrieveForContext(context.userId, {
            query: params['query'] as string,
            limit: (params['limit'] as number | undefined) ?? 10,
          });

          if (facts.length === 0) {
            return textResult('No relevant memories found for this query.');
          }

          return textResult(
            `Memory facts:\n${facts.map((f, i) => `${i + 1}. ${f}`).join('\n')}`,
          );
        } catch (err) {
          return errorResult(`memory_recall failed: ${(err as Error).message}`);
        }
      },
    };
  }

  private memoryStoreTool(): AgentTool {
    const memory = this.memory;
    return {
      name: 'memory_store',
      description:
        'Store an important new fact about the user or their goals in long-term memory.',
      inputSchema: {
        type: 'object',
        properties: {
          fact: {
            type: 'string',
            description: 'The fact to remember. Be specific and concise.',
          },
        },
        required: ['fact'],
      },
      riskTier: 1,
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        try {
          await memory.extractAndStore({
            userId: context.userId,
            goalId: context.goalId,
            sourceType: 'profile_update',
            content: params['fact'] as string,
          });
          return textResult(`Stored in memory: "${params['fact'] as string}"`);
        } catch (err) {
          return errorResult(`memory_store failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
