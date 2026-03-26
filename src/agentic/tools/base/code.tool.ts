import { Injectable } from '@nestjs/common';
import { SandboxService } from '../../sandbox.service.js';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { artifactResult, errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';
import type { AgentContext, AgentArtifact } from '../../interfaces/agentic.interface.js';
import { randomUUID } from 'crypto';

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
        'numpy, pandas, scikit-learn, matplotlib, seaborn are pre-installed. ' +
        'The sandbox HAS internet access — fetch real datasets with urllib or requests. ' +
        'CRITICAL: The ONLY way to get output is print(). ' +
        'Variable assignments, return values, and file writes produce NO visible output. ' +
        'Every piece of data you want to see MUST be passed to print(). ' +
        'Example: print(df.describe()) not just df.describe(). ' +
        'print(df.shape), print(df.dtypes), print(df.isnull().sum()) — use print for everything.',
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
              'Code to execute. Max 10,000 chars. Full internet access — use requests or urllib to fetch external datasets.',
          },
          input_file_paths: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Supabase storage paths of files to load into the sandbox. ' +
              'Checks agentic-outputs bucket first (files saved by file_write or previous tasks), ' +
              'then falls back to user-files bucket (user uploads). ' +
              'For files saved by a previous task in this goal, use the stable path: ' +
              '{userId}/projects/{goalId}/{filename} — e.g. "abc123/projects/goal456/dataset.csv". ' +
              'Always try to load an existing file before re-downloading data.',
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

          if (result.exit_code !== 0) {
            const errLines = [`Exit code: ${result.exit_code}`];
            if (result.stderr) errLines.push(`STDERR:\n${result.stderr}`);
            if (result.stdout) errLines.push(`STDOUT:\n${result.stdout}`);
            return { content: [{ type: 'text' as const, text: errLines.join('\n') }], isError: true };
          }

          // Validate and clean stdout
          const rawStdout = result.stdout ?? '';
          if (!rawStdout.trim()) {
            return {
              content: [
                {
                  type: 'text' as const,
                  text: 'Code executed successfully but produced no output. Add print() statements to display your results.',
                },
              ],
              isError: true,
            };
          }

          // Truncate stdout to 4000 chars to keep context manageable
          const STDOUT_MAX = 4000;
          const truncated = rawStdout.length > STDOUT_MAX;
          const stdout = truncated
            ? rawStdout.slice(0, STDOUT_MAX) +
              `\n... [output truncated — ${rawStdout.length - STDOUT_MAX} chars omitted]`
            : rawStdout;

          // Build artifact content: code + real output
          const contentParts: string[] = [
            `\`\`\`${language}`,
            code,
            `\`\`\``,
            ``,
            `**Output** (${result.execution_time_ms}ms):`,
            `\`\`\``,
            stdout,
            `\`\`\``,
          ];

          if (result.output_files.length > 0) {
            contentParts.push(``, `**Generated files:**`);
            for (const f of result.output_files) {
              contentParts.push(`- ${f.name} (${f.size} bytes)`);
              if (f.download_url) contentParts.push(`  [Download](${f.download_url})`);
            }
          }

          const artifact: AgentArtifact = {
            id: randomUUID(),
            type: 'code',
            title: `Code execution result`,
            content: contentParts.join('\n'),
            metadata: {
              language,
              exit_code: result.exit_code,
              execution_time_ms: result.execution_time_ms,
              output_files: result.output_files.map((f) => f.name),
            },
            created_at: new Date().toISOString(),
          };

          return artifactResult(artifact, `Code ran successfully. Exit 0. ${result.output_files.length} output file(s).`);
        } catch (err) {
          return errorResult(`execute_code failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
