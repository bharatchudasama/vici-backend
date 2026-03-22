import { Injectable } from '@nestjs/common';
import { LlmRouterService } from '../../../llm/llm-router.service.js';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';

@Injectable()
@AgentToolProvider({ category: 'vision', optional: true })
export class VisionTool {
  constructor(private readonly llm: LlmRouterService) {}

  getTools(): AgentTool[] {
    return [tagTool(this.analyzeImageTool(), { category: 'vision', optional: true })];
  }

  private analyzeImageTool(): AgentTool {
    const llm = this.llm;
    return {
      name: 'analyze_image',
      description:
        'Analyze an image (chart, plot, photo, diagram, screenshot) using AI vision. ' +
        'Pass the URL of an image artifact to get a detailed text description and data interpretation. ' +
        'USE THIS after execute_code produces plots — call analyze_image on each plot URL before writing ' +
        'your report so you can describe actual chart contents, trends, and conclusions. ' +
        'Also use for: interpreting uploaded screenshots, reading tables from images, ' +
        'understanding diagram structures.',
      inputSchema: {
        type: 'object',
        properties: {
          image_url: {
            type: 'string',
            description: 'Public or signed URL of the image to analyze (from execute_code artifacts, Supabase Storage, or web)',
          },
          question: {
            type: 'string',
            description:
              'Specific question about the image (optional). E.g. "What is the class imbalance ratio?", ' +
              '"Which algorithm has the highest F1 score?", "What trend does this chart show?"',
          },
        },
        required: ['image_url'],
      },
      riskTier: 0,
      async execute(_toolCallId, params) {
        const imageUrl = params['image_url'] as string | undefined;
        if (!imageUrl) return errorResult('image_url is required');

        try {
          const analysis = await llm.analyzeImage(
            imageUrl,
            params['question'] as string | undefined,
          );
          return {
            content: [{ type: 'text' as const, text: analysis }],
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return errorResult(`Image analysis failed: ${message}`);
        }
      },
    };
  }
}
