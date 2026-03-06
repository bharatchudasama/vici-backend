import { Injectable } from '@nestjs/common';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { artifactResult, errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';
import type { AgentArtifact } from '../../interfaces/agentic.interface.js';
import { randomUUID } from 'crypto';

@Injectable()
@AgentToolProvider({ category: 'document', optional: false })
export class DocumentTool {
  getTools(): AgentTool[] {
    return [
      tagTool(this.createDocumentTool(), {
        category: 'document',
        optional: false,
      }),
    ];
  }

  private createDocumentTool(): AgentTool {
    return {
      name: 'create_document',
      description:
        'Create a document artifact — a structured output stored in the session. ' +
        'Use for research summaries, plans, reports, or any long-form content. ' +
        'This is reversible: the document is NOT sent or published anywhere.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Document title' },
          content: {
            type: 'string',
            description: 'Markdown content of the document',
          },
          doc_type: {
            type: 'string',
            enum: ['research', 'plan', 'report', 'summary', 'draft', 'other'],
            description: 'Type of document',
          },
        },
        required: ['title', 'content'],
      },
      riskTier: 1,
      async execute(_toolCallId, params) {
        try {
          const artifact: AgentArtifact = {
            id: randomUUID(),
            type: 'document',
            title: params['title'] as string,
            content: params['content'] as string,
            metadata: { doc_type: params['doc_type'] ?? 'other' },
            created_at: new Date().toISOString(),
          };

          return artifactResult(
            artifact,
            `Document created: "${artifact.title}" (${artifact.content.length} chars)`,
          );
        } catch (err) {
          return errorResult(
            `create_document failed: ${(err as Error).message}`,
          );
        }
      },
    };
  }
}
