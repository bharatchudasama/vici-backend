import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../../../supabase/supabase.service.js';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { textResult, errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';
import type { AgentContext } from '../../interfaces/agentic.interface.js';

@Injectable()
@AgentToolProvider({ category: 'file', optional: false })
export class FileTool {
  constructor(private readonly supabase: SupabaseService) {}

  getTools(): AgentTool[] {
    return [
      tagTool(this.fileReadTool(), { category: 'file', optional: false }),
      tagTool(this.fileWriteTool(), { category: 'file', optional: false }),
      tagTool(this.fileListTool(), { category: 'file', optional: false }),
    ];
  }

  private fileReadTool(): AgentTool {
    return {
      name: 'file_read',
      description:
        'Read the text content of a file stored in Supabase Storage (user-files bucket).',
      inputSchema: {
        type: 'object',
        properties: {
          storage_path: {
            type: 'string',
            description: 'Storage path like userId/uploads/file.txt',
          },
          bucket: {
            type: 'string',
            description: 'Bucket name, default: user-files',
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
        const bucket = (params['bucket'] as string | undefined) ?? 'user-files';

        // Security: path must belong to this user
        if (!storagePath.startsWith(`${context.userId}/`)) {
          return errorResult(
            'Access denied: file path must belong to your user directory.',
          );
        }

        try {
          // Get a signed URL and fetch the content
          const { data, error } = await (
            this as unknown as FileTool
          ).supabase.admin.storage
            .from(bucket)
            .createSignedUrl(storagePath, 60);

          if (error || !data) {
            return errorResult(`Failed to access file: ${error?.message}`);
          }

          const response = await fetch(data.signedUrl);
          if (!response.ok) {
            return errorResult(
              `Failed to fetch file content: HTTP ${response.status}`,
            );
          }

          const text = await response.text();
          return textResult(text.slice(0, 50000)); // max 50K chars
        } catch (err) {
          return errorResult(`file_read failed: ${(err as Error).message}`);
        }
      },
    };
  }

  private fileWriteTool(): AgentTool {
    const supabase = this.supabase;
    return {
      name: 'file_write',
      description:
        'Write text content to a file in Supabase Storage (agentic-outputs bucket).',
      inputSchema: {
        type: 'object',
        properties: {
          filename: {
            type: 'string',
            description: 'Filename to save (e.g., report.md)',
          },
          content: { type: 'string', description: 'Text content to write' },
          mime_type: {
            type: 'string',
            description: 'MIME type, default: text/plain',
          },
        },
        required: ['filename', 'content'],
      },
      riskTier: 1,
      requiresPermission: 'file_access_enabled',
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        const filename = (params['filename'] as string).replace(
          /[^a-zA-Z0-9._-]/g,
          '_',
        );
        const content = params['content'] as string;
        const mimeType =
          (params['mime_type'] as string | undefined) ?? 'text/plain';
        const storagePath = `${context.userId}/${context.sessionId}/${Date.now()}-${filename}`;

        try {
          const blob = new Blob([content], { type: mimeType });
          const arrayBuffer = await blob.arrayBuffer();
          const uint8 = new Uint8Array(arrayBuffer);

          const { error } = await supabase.admin.storage
            .from('agentic-outputs')
            .upload(storagePath, uint8, {
              contentType: mimeType,
              upsert: true,
            });

          if (error) {
            return errorResult(`file_write failed: ${error.message}`);
          }

          return textResult(`File saved to storage path: ${storagePath}`);
        } catch (err) {
          return errorResult(`file_write failed: ${(err as Error).message}`);
        }
      },
    };
  }

  private fileListTool(): AgentTool {
    const supabase = this.supabase;
    return {
      name: 'file_list',
      description: "List files in the user's upload directory.",
      inputSchema: {
        type: 'object',
        properties: {
          prefix: {
            type: 'string',
            description: 'Sub-directory prefix to list (optional)',
          },
        },
        required: [],
      },
      riskTier: 0,
      requiresPermission: 'file_access_enabled',
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        const prefix = (params['prefix'] as string | undefined)
          ? `${context.userId}/${params['prefix'] as string}`
          : `${context.userId}/uploads`;

        try {
          const { data, error } = await supabase.admin.storage
            .from('user-files')
            .list(prefix);

          if (error) {
            return errorResult(`file_list failed: ${error.message}`);
          }

          const files = (data ?? []).map((f) => `${prefix}/${f.name}`);
          return textResult(
            files.length ? files.join('\n') : 'No files found.',
          );
        } catch (err) {
          return errorResult(`file_list failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
