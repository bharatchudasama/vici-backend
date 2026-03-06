import { Injectable } from '@nestjs/common';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';

@Injectable()
@AgentToolProvider({ category: 'meta', optional: false })
export class MetaTool {
  getTools(): AgentTool[] {
    return [
      tagTool(this.spawnSubtaskTool(), { category: 'meta', optional: false }),
      tagTool(this.requestClarificationTool(), {
        category: 'meta',
        optional: false,
      }),
    ];
  }

  private spawnSubtaskTool(): AgentTool {
    return {
      name: 'spawn_subtask',
      description:
        'Create an async sub-task that runs independently in the background. ' +
        'Use when a complex task should be delegated or run in parallel.',
      inputSchema: {
        type: 'object',
        properties: {
          task: {
            type: 'string',
            description: 'Description of the sub-task to execute',
          },
          priority: {
            type: 'string',
            enum: ['low', 'normal', 'high'],
            description: 'Priority level (default: normal)',
          },
        },
        required: ['task'],
      },
      riskTier: 2, // triggers guardrail
      async execute(_toolCallId, params) {
        // This will not be reached in normal flow — guardrail intercepts
        // But if called after explicit approval:
        return {
          content: [
            {
              type: 'text' as const,
              text: `Sub-task queued: "${params['task'] as string}"`,
            },
          ],
        };
      },
    };
  }

  private requestClarificationTool(): AgentTool {
    return {
      name: 'request_user_clarification',
      description:
        'Ask the user a clarifying question when the task is ambiguous. ' +
        'Only use when you genuinely cannot proceed without more information.',
      inputSchema: {
        type: 'object',
        properties: {
          question: {
            type: 'string',
            description: 'The question to ask the user',
          },
          options: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional list of choices for the user',
          },
        },
        required: ['question'],
      },
      riskTier: 2, // triggers guardrail — user must reply
      async execute(_toolCallId, params) {
        // Guardrail intercepts before this executes
        return errorResult(
          `Clarification requested: ${params['question'] as string}`,
        );
      },
    };
  }
}
