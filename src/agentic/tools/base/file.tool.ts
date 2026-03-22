import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { SupabaseService } from '../../../supabase/supabase.service.js';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { artifactResult, textResult, errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';
import type { AgentContext, AgentArtifact } from '../../interfaces/agentic.interface.js';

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
        'Write text content to a file in Supabase Storage (agentic-outputs bucket). Returns a download URL.',
      inputSchema: {
        type: 'object',
        properties: {
          filename: {
            type: 'string',
            description: 'Filename to save (e.g., report.md, data.csv)',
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
        // Use a stable, goal-scoped path so repeated writes upsert the same file
        // instead of creating duplicate timestamped versions.
        const scope = context.goalId ?? context.sessionId;
        const storagePath = `${context.userId}/projects/${scope}/${filename}`;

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

          // Generate a 1-hour signed download URL immediately
          const { data: signed } = await supabase.admin.storage
            .from('agentic-outputs')
            .createSignedUrl(storagePath, 3600);

          const downloadUrl = signed?.signedUrl ?? null;

          // Return as a 'file' artifact so the UI can render a download button
          const artifact: AgentArtifact = {
            id: randomUUID(),
            type: 'file' as AgentArtifact['type'],
            title: filename,
            content: downloadUrl ?? storagePath,
            metadata: {
              storage_path: storagePath,
              download_url: downloadUrl,
              filename,
              mime_type: mimeType,
              size: uint8.length,
            },
            created_at: new Date().toISOString(),
          };

          return artifactResult(
            artifact,
            downloadUrl
              ? `File saved. Download: ${downloadUrl}`
              : `File saved to: ${storagePath}`,
          );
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
      description:
        "List files in the user's storage. " +
        "By default lists both project files (agentic-outputs/projects/) and uploads (user-files/uploads/). " +
        "Pass prefix='projects/{goalId}' to list files saved by a specific goal's tasks.",
      inputSchema: {
        type: 'object',
        properties: {
          prefix: {
            type: 'string',
            description:
              "Sub-directory prefix to list (optional). " +
              "Use 'projects/{goalId}' to find files saved by previous tasks for this goal.",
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
        const customPrefix = params['prefix'] as string | undefined;

        try {
          const results: string[] = [];

          if (customPrefix) {
            // Custom prefix — search both buckets
            const agenticPrefix = `${context.userId}/${customPrefix}`;
            const userPrefix = `${context.userId}/${customPrefix}`;

            const [agenticRes, userRes] = await Promise.all([
              supabase.admin.storage.from('agentic-outputs').list(agenticPrefix),
              supabase.admin.storage.from('user-files').list(userPrefix),
            ]);

            for (const f of agenticRes.data ?? []) {
              results.push(`agentic-outputs:${agenticPrefix}/${f.name}`);
            }
            for (const f of userRes.data ?? []) {
              results.push(`user-files:${userPrefix}/${f.name}`);
            }
          } else {
            // Default: list project outputs + user uploads
            const projectPrefix = `${context.userId}/projects`;
            const uploadsPrefix = `${context.userId}/uploads`;

            const [agenticRes, userRes] = await Promise.all([
              supabase.admin.storage.from('agentic-outputs').list(projectPrefix),
              supabase.admin.storage.from('user-files').list(uploadsPrefix),
            ]);

            for (const f of agenticRes.data ?? []) {
              results.push(`agentic-outputs:${projectPrefix}/${f.name}`);
            }
            for (const f of userRes.data ?? []) {
              results.push(`user-files:${uploadsPrefix}/${f.name}`);
            }
          }

          return textResult(
            results.length
              ? results.join('\n')
              : 'No files found. Use execute_code to download/generate data.',
          );
        } catch (err) {
          return errorResult(`file_list failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
