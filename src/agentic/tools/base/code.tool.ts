import { Injectable } from '@nestjs/common';
import { SandboxService } from '../../sandbox.service.js';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { textResult, errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';
import type { AgentContext } from '../../interfaces/agentic.interface.js';

@Injectable()
@AgentToolProvider({ category: 'code', optional: true })
export class CodeTool {
  constructor(private readonly sandbox: SandboxService) {}

  getTools(): AgentTool[] {
    return [
      tagTool(this.executeCodeTool(), { category: 'code', optional: true }),
    ];
  }

  private executeCodeTool(): AgentTool {
    const sandbox = this.sandbox;
    return {
      name: 'execute_code',
      description:
        'Execute Python or Node.js code in an isolated AWS Lambda sandbox. ' +
        'Use for data analysis, file generation (Excel, CSV, PDF), computations. ' +
        'Input files must be uploaded first via file_upload_url. ' +
        'Returns stdout, stderr, exit code, and signed download URLs for output files.',
      inputSchema: {
        type: 'object',
        properties: {
          language: {
            type: 'string',
            enum: ['python', 'node'],
            description: 'Programming language',
          },
          code: {
            type: 'string',
            description:
              'Code to execute. Max 10,000 chars. No network access except Supabase signed URLs.',
          },
          input_file_paths: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Supabase storage paths of input files (user-files bucket)',
          },
        },
        required: ['language', 'code'],
      },
      riskTier: 1,
      requiresPermission: 'code_execution_enabled',
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        const language = params['language'] as 'python' | 'node';
        const code = params['code'] as string;
        const inputFilePaths =
          (params['input_file_paths'] as string[] | undefined) ?? [];

        try {
          const result = await sandbox.executeCode(
            context.userId,
            context.goalId ?? context.sessionId,
            { language, code, input_file_paths: inputFilePaths },
          );

          const lines: string[] = [
            `Exit code: ${result.exit_code}`,
            `Execution time: ${result.execution_time_ms}ms`,
          ];

          if (result.stdout) lines.push(`\nSTDOUT:\n${result.stdout}`);
          if (result.stderr) lines.push(`\nSTDERR:\n${result.stderr}`);

          if (result.output_files.length > 0) {
            lines.push('\nOutput files:');
            for (const f of result.output_files) {
              lines.push(`- ${f.name} (${f.size} bytes)`);
              if (f.download_url) lines.push(`  Download: ${f.download_url}`);
              if (f.storage_path)
                lines.push(`  Storage path: ${f.storage_path}`);
            }
          }

          if (result.exit_code !== 0) {
            return {
              content: [{ type: 'text' as const, text: lines.join('\n') }],
              isError: true,
            };
          }

          return textResult(lines.join('\n'));
        } catch (err) {
          return errorResult(`execute_code failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
