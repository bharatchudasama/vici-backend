import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LambdaClient,
  InvokeCommand,
  InvokeCommandOutput,
} from '@aws-sdk/client-lambda';
import { SupabaseService } from '../supabase/supabase.service.js';
import type {
  SandboxExecutionOptions,
  SandboxExecutionResult,
  SandboxOutputFile,
  SkillDiscoveryRequest,
  SkillDiscoveryResult,
} from './interfaces/agentic.interface.js';

interface LambdaResponse {
  statusCode: number;
  body: string;
}

interface SandboxLambdaBody {
  stdout: string;
  stderr: string;
  exit_code: number;
  output_files?: Array<{ name: string; size: number }>;
  error?: string;
}

interface DiscoveryLambdaBody {
  results?: Array<{ skill: string; description: string; repo: string }>;
  skill_content?: string;
  error?: string;
}

/**
 * SandboxService — invokes AWS Lambda for isolated code execution
 * and skill discovery. Degrades gracefully when AWS credentials are absent.
 *
 * Two Lambda functions:
 *  - vici-sandbox   (Python 3.12) — code execution with pre-installed ML packages
 *  - vici-discovery (Node 20)    — skills.sh CLI + domain-whitelisted HTTP fetch
 */
@Injectable()
export class SandboxService {
  private readonly logger = new Logger(SandboxService.name);
  private readonly lambdaClient: LambdaClient | null;
  private readonly sandboxArn: string;
  private readonly discoveryArn: string;
  private readonly lambdaAvailable: boolean;

  constructor(
    private readonly config: ConfigService,
    private readonly supabase: SupabaseService,
  ) {
    const awsRegion = this.config.get<string>('AWS_REGION');
    const awsKey = this.config.get<string>('AWS_ACCESS_KEY_ID');
    const awsSecret = this.config.get<string>('AWS_SECRET_ACCESS_KEY');

    this.sandboxArn = this.config.get<string>('LAMBDA_SANDBOX_ARN') ?? '';
    this.discoveryArn = this.config.get<string>('LAMBDA_DISCOVERY_ARN') ?? '';

    if (awsRegion && awsKey && awsSecret && this.sandboxArn) {
      this.lambdaClient = new LambdaClient({
        region: awsRegion,
        credentials: {
          accessKeyId: awsKey,
          secretAccessKey: awsSecret,
        },
      });
      this.lambdaAvailable = true;
      this.logger.log('SandboxService: Lambda client initialised');
    } else {
      this.lambdaClient = null;
      this.lambdaAvailable = false;
      this.logger.warn(
        'SandboxService: AWS credentials not configured — sandbox disabled',
      );
    }
  }

  /**
   * Execute code in the isolated Lambda sandbox.
   * Uses pre-signed Supabase Storage URLs for file I/O (avoids Lambda payload limits).
   */
  async executeCode(
    userId: string,
    goalId: string,
    options: SandboxExecutionOptions & { input_file_paths?: string[] },
  ): Promise<SandboxExecutionResult> {
    if (!this.lambdaAvailable || !this.lambdaClient) {
      throw new Error(
        'Code sandbox unavailable: AWS Lambda not configured for this environment',
      );
    }

    if (!this.isCodeSafe(options.code)) {
      throw new Error('Code contains prohibited operations');
    }

    const startTime = Date.now();

    // Generate pre-signed URLs for any input files stored in Supabase
    const inputFileUrls: Array<{ name: string; url: string }> = [];
    if (options.input_file_paths?.length) {
      for (const path of options.input_file_paths) {
        const { data, error } = await this.supabase.admin.storage
          .from('user-files')
          .createSignedUrl(path, 3600);

        if (error || !data) {
          throw new Error(`Failed to sign input URL for ${path}: ${error?.message}`);
        }

        const fileName = path.split('/').pop() ?? path;
        inputFileUrls.push({ name: fileName, url: data.signedUrl });
      }
    }

    // Generate a pre-signed upload path for outputs
    const outputBucket = `${userId}/${goalId}/outputs/${Date.now()}`;
    const { data: uploadUrlData, error: uploadError } =
      await this.supabase.admin.storage
        .from('user-files')
        .createSignedUploadUrl(outputBucket);

    if (uploadError || !uploadUrlData) {
      throw new Error(`Failed to create output upload URL: ${uploadError?.message}`);
    }

    const payload: SandboxExecutionOptions = {
      language: options.language,
      code: options.code,
      input_file_urls: inputFileUrls,
      output_upload_url: uploadUrlData.signedUrl,
    };

    const lambdaResult = await this.invokeLambda<SandboxLambdaBody>(
      this.sandboxArn,
      payload,
    );

    if (!lambdaResult || lambdaResult.statusCode !== 200) {
      const errMsg = lambdaResult?.body
        ? JSON.parse(lambdaResult.body)?.error
        : 'Lambda invocation failed';
      throw new Error(errMsg as string);
    }

    const body: SandboxLambdaBody = JSON.parse(lambdaResult.body);

    // Build public URLs for output files
    const outputFiles: SandboxOutputFile[] = [];
    for (const file of body.output_files ?? []) {
      const filePath = `${outputBucket}/${file.name}`;
      const { data: publicData } = this.supabase.admin.storage
        .from('user-files')
        .getPublicUrl(filePath);

      outputFiles.push({
        name: file.name,
        size: file.size,
        url: publicData?.publicUrl,
      });
    }

    const executionTime = Date.now() - startTime;

    this.logger.log(
      `Code executed: lang=${options.language} time=${executionTime}ms exit=${body.exit_code} files=${outputFiles.length}`,
    );

    return {
      stdout: body.stdout,
      stderr: body.stderr,
      exit_code: body.exit_code,
      output_files: outputFiles,
      execution_time_ms: executionTime,
    };
  }

  /**
   * Discover skills from the skills.sh registry (via Discovery Lambda).
   * Returns empty results if Lambda is unavailable — caller falls back to DB.
   */
  async findSkills(
    query: string,
    maxRetries = 2,
  ): Promise<SkillDiscoveryResult> {
    if (!this.lambdaAvailable || !this.lambdaClient || !this.discoveryArn) {
      this.logger.debug('Skill discovery skipped: Lambda not configured');
      return { results: [] };
    }

    let lastError: Error | undefined;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const request: SkillDiscoveryRequest = {
          action: 'find_skills',
          query,
        };

        const result = await this.invokeLambda<DiscoveryLambdaBody>(
          this.discoveryArn,
          request,
        );

        if (result?.statusCode === 200) {
          return JSON.parse(result.body) as SkillDiscoveryResult;
        }

        throw new Error(`Discovery Lambda returned ${result?.statusCode}`);
      } catch (err) {
        lastError = err as Error;

        if (attempt < maxRetries) {
          const delaySec = 3 * Math.pow(2, attempt - 1);
          this.logger.warn(
            `Skill discovery attempt ${attempt}/${maxRetries} failed. Retrying in ${delaySec}s...`,
          );
          await new Promise((resolve) => setTimeout(resolve, delaySec * 1000));
        }
      }
    }

    this.logger.error(
      `Skill discovery failed after ${maxRetries} attempts`,
      lastError,
    );
    return { results: [] };
  }

  /**
   * Fetch full SKILL.md content from a GitHub repo via Discovery Lambda.
   */
  async fetchSkill(repo: string, skillPath: string): Promise<string | null> {
    if (!this.lambdaAvailable || !this.lambdaClient || !this.discoveryArn) {
      return null;
    }

    try {
      const request: SkillDiscoveryRequest = {
        action: 'fetch_skill',
        repo,
        skillPath,
      };

      const result = await this.invokeLambda<DiscoveryLambdaBody>(
        this.discoveryArn,
        request,
      );

      if (result?.statusCode !== 200) return null;

      const body: DiscoveryLambdaBody = JSON.parse(result.body);
      return body.skill_content ?? null;
    } catch (err) {
      this.logger.error('Skill fetch failed', err);
      return null;
    }
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private async invokeLambda<T>(
    arn: string,
    payload: unknown,
  ): Promise<LambdaResponse | null> {
    if (!this.lambdaClient) return null;

    try {
      const command = new InvokeCommand({
        FunctionName: arn,
        Payload: Buffer.from(JSON.stringify(payload)),
      });

      const response: InvokeCommandOutput =
        await this.lambdaClient.send(command);

      if (!response.Payload) return null;

      const decoded = new TextDecoder().decode(response.Payload);
      return JSON.parse(decoded) as LambdaResponse;
    } catch (err) {
      this.logger.error(`Lambda invocation failed for ${arn}`, err);
      return null;
    }
  }

  /** Security: reject code with dangerous patterns before sending to Lambda. */
  private isCodeSafe(code: string): boolean {
    const PROHIBITED = [
      /import requests/i,
      /urllib\.request/i,
      /http\.client/i,
      /os\.system\(/i,
      /eval\(/i,
      /__import__\(/i,
      /\/etc\//,
      /\/home\//,
      /\/root\//,
      /child_process/i,
    ];

    for (const pattern of PROHIBITED) {
      if (pattern.test(code)) {
        this.logger.warn(`Blocked code: matched ${pattern}`);
        return false;
      }
    }

    if (code.length > 10000) {
      this.logger.warn('Blocked code: too long (>10K chars)');
      return false;
    }

    return true;
  }
}
