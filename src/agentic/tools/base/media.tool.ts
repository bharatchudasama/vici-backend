import { Injectable } from '@nestjs/common';
import { SandboxService } from '../../sandbox.service.js';
import { LlmRouterService } from '../../../llm/llm-router.service.js';
import { LlmTaskType } from '../../../llm/llm-task-type.enum.js';
import { SupabaseService } from '../../../supabase/supabase.service.js';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { textResult, errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';
import type { AgentContext } from '../../interfaces/agentic.interface.js';

@Injectable()
@AgentToolProvider({ category: 'media', optional: true })
export class MediaTool {
  constructor(
    private readonly sandbox: SandboxService,
    private readonly llm: LlmRouterService,
    private readonly supabase: SupabaseService,
  ) {}

  getTools(): AgentTool[] {
    return [
      tagTool(this.pdfExtractTool(), { category: 'media', optional: true }),
      tagTool(this.imageAnalyzeTool(), { category: 'media', optional: true }),
    ];
  }

  private pdfExtractTool(): AgentTool {
    const sandbox = this.sandbox;
    return {
      name: 'pdf_extract',
      description:
        'Extract text and tables from a PDF file stored in user-files.',
      inputSchema: {
        type: 'object',
        properties: {
          storage_path: {
            type: 'string',
            description: 'Storage path of the PDF in user-files bucket',
          },
        },
        required: ['storage_path'],
      },
      riskTier: 0,
      requiresPermission: 'file_access_enabled',
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        const storagePath = params['storage_path'] as string;

        if (!storagePath.startsWith(`${context.userId}/`)) {
          return errorResult(
            'Access denied: file must belong to your user directory.',
          );
        }

        const extractCode = `
import pdfplumber
import json, sys

try:
    with pdfplumber.open("input.pdf") as pdf:
        pages = []
        for i, page in enumerate(pdf.pages):
            text = page.extract_text() or ""
            tables = page.extract_tables() or []
            pages.append({"page": i+1, "text": text, "tables": tables})
    print(json.dumps({"pages": pages, "total": len(pages)}))
except Exception as e:
    print(json.dumps({"error": str(e)}), file=sys.stderr)
    sys.exit(1)
`;

        try {
          const result = await sandbox.executeCode(
            context.userId,
            context.sessionId,
            {
              language: 'python',
              code: extractCode,
              input_file_paths: [storagePath],
            },
          );

          if (result.exit_code !== 0) {
            return errorResult(`PDF extraction failed: ${result.stderr}`);
          }

          const parsed = JSON.parse(result.stdout) as {
            pages?: Array<{ page: number; text: string; tables: unknown[][] }>;
            total?: number;
            error?: string;
          };

          if (parsed.error) {
            return errorResult(`PDF extraction error: ${parsed.error}`);
          }

          const textContent = (parsed.pages ?? [])
            .map((p) => `--- Page ${p.page} ---\n${p.text}`)
            .join('\n\n');

          return textResult(
            `Extracted ${parsed.total ?? 0} pages from PDF:\n\n${textContent.slice(0, 20000)}`,
          );
        } catch (err) {
          return errorResult(`pdf_extract failed: ${(err as Error).message}`);
        }
      },
    };
  }

  private imageAnalyzeTool(): AgentTool {
    const supabase = this.supabase;
    const llm = this.llm;
    return {
      name: 'image_analyze',
      description:
        'Analyze an image file using vision AI. Returns a description of the image content.',
      inputSchema: {
        type: 'object',
        properties: {
          storage_path: {
            type: 'string',
            description: 'Storage path of the image in user-files bucket',
          },
          question: {
            type: 'string',
            description:
              'Specific question to answer about the image (optional)',
          },
        },
        required: ['storage_path'],
      },
      riskTier: 0,
      requiresPermission: 'file_access_enabled',
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        const storagePath = params['storage_path'] as string;

        if (!storagePath.startsWith(`${context.userId}/`)) {
          return errorResult(
            'Access denied: file must belong to your user directory.',
          );
        }

        try {
          const { data, error } = await supabase.admin.storage
            .from('user-files')
            .createSignedUrl(storagePath, 60);

          if (error || !data) {
            return errorResult(`Failed to access image: ${error?.message}`);
          }

          const question =
            (params['question'] as string | undefined) ??
            'Describe what you see in this image in detail.';

          const description = await llm.complete({
            taskType: LlmTaskType.INSIGHT_GENERATION,
            userMessage: `[Image URL: ${data.signedUrl}]\n\n${question}`,
            systemPrompt:
              'You are an image analysis assistant. Analyze the image at the provided URL and answer the question.',
            maxTokens: 1024,
          });

          return textResult(description);
        } catch (err) {
          return errorResult(`image_analyze failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
