import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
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

interface SandboxOutputFileRaw {
  name: string;
  size: number;
  content_b64: string | null;
  mime_type: string;
  too_large?: boolean;
}

interface SandboxLambdaBody {
  stdout: string;
  stderr: string;
  exit_code: number;
  output_files?: SandboxOutputFileRaw[];
  error?: string;
}

interface DiscoveryLambdaBody {
  results?: Array<{ skill: string; description: string; repo: string }>;
  skill_content?: string;
  error?: string;
}

const AGENTIC_OUTPUTS_BUCKET = 'agentic-outputs';

/**
 * SandboxService — invokes AWS Lambda for isolated code execution
 * and skill discovery. Degrades gracefully when Lambda ARNs are absent.
 *
 * Credential strategy: uses the AWS SDK default credential provider chain.
 * In local dev this picks up ~/.aws/credentials automatically.
 * In production (Railway/ECS) set AWS_ACCESS_KEY_ID + AWS_SECRET_ACCESS_KEY env vars.
 *
 * Two Lambda functions:
 *  - vici-sandbox   (Python 3.12) — code execution with pre-installed ML packages
 *  - vici-discovery (Node 20)    — skills.sh CLI + domain-whitelisted HTTP fetch
 */
@Injectable()
export class SandboxService implements OnModuleInit {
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

    this.sandboxArn = this.config.get<string>('LAMBDA_SANDBOX_ARN') ?? '';
    this.discoveryArn = this.config.get<string>('LAMBDA_DISCOVERY_ARN') ?? '';

    // Only require region + ARN — credentials come from the AWS SDK default
    // provider chain: env vars → ~/.aws/credentials → EC2 instance profile.
    if (awsRegion && this.sandboxArn) {
      this.lambdaClient = new LambdaClient({ region: awsRegion });
      this.lambdaAvailable = true;
      this.logger.log('SandboxService: Lambda client initialised');
    } else {
      this.lambdaClient = null;
      this.lambdaAvailable = false;
      this.logger.warn(
        'SandboxService: AWS_REGION or LAMBDA_SANDBOX_ARN not set — sandbox disabled',
      );
    }
  }

  /** Ensure required storage buckets exist on startup. */
  async onModuleInit(): Promise<void> {
    await this.ensureBucket(AGENTIC_OUTPUTS_BUCKET, 52428800); // 50 MB — agent output files
    await this.ensureBucket('user-files', 104857600); // 100 MB — user input uploads
  }

  private async ensureBucket(
    name: string,
    fileSizeLimit: number,
  ): Promise<void> {
    try {
      const { error } = await this.supabase.admin.storage.createBucket(name, {
        public: false,
        fileSizeLimit,
      });
      if (error && !error.message.includes('already exists')) {
        this.logger.error(`Failed to create '${name}' bucket`, error.message);
      } else if (!error) {
        this.logger.log(`Storage bucket '${name}' created`);
      }
    } catch (err) {
      this.logger.warn(`onModuleInit: bucket check failed for '${name}'`, err);
    }
  }

  /**
   * Execute code in the isolated Lambda sandbox.
   * Uses pre-signed Supabase Storage URLs for file I/O (avoids Lambda payload limits).
   * Returns signed download URLs (1 hour expiry) for each output file.
   */
  async executeCode(
    userId: string,
    goalId: string,
    options: SandboxExecutionOptions & { input_file_paths?: string[] },
  ): Promise<SandboxExecutionResult> {
    if (!this.lambdaAvailable || !this.lambdaClient) {
      throw new Error(
        'Code sandbox unavailable: AWS_REGION or LAMBDA_SANDBOX_ARN not configured',
      );
    }

    if (!this.isCodeSafe(options.code)) {
      throw new Error('Code contains prohibited operations');
    }

    const startTime = Date.now();

    // Generate pre-signed download URLs for any input files stored in Supabase.
    // Checks agentic-outputs first (files written by file_write), then user-files (uploaded by user).
    const inputFileUrls: Array<{ name: string; url: string }> = [];
    if (options.input_file_paths?.length) {
      for (const path of options.input_file_paths) {
        let signedUrl: string | null = null;

        // Try agentic-outputs bucket first (file_write saves here)
        const { data: agenticData } = await this.supabase.admin.storage
          .from(AGENTIC_OUTPUTS_BUCKET)
          .createSignedUrl(path, 3600);
        if (agenticData?.signedUrl) {
          signedUrl = agenticData.signedUrl;
        } else {
          // Fall back to user-files bucket (user uploads)
          const { data: userData, error: userError } =
            await this.supabase.admin.storage
              .from('user-files')
              .createSignedUrl(path, 3600);
          if (userError || !userData) {
            throw new Error(`File not found in storage: ${path}`);
          }
          signedUrl = userData.signedUrl;
        }

        const fileName = path.split('/').pop() ?? path;
        inputFileUrls.push({ name: fileName, url: signedUrl });
      }
    }

    const outputPrefix = `${userId}/${goalId}/outputs/${Date.now()}`;

    const payload: SandboxExecutionOptions = {
      language: options.language,
      code: options.code,
      input_file_urls: inputFileUrls,
    };

    const lambdaResult = await this.invokeLambda<SandboxLambdaBody>(
      this.sandboxArn,
      payload,
    );

    if (!lambdaResult || lambdaResult.statusCode !== 200) {
      const errMsg = lambdaResult?.body
        ? (JSON.parse(lambdaResult.body) as { error?: string })?.error
        : 'Lambda invocation failed';
      throw new Error(errMsg ?? 'Lambda invocation failed');
    }

    const body: SandboxLambdaBody = JSON.parse(lambdaResult.body);

    // Upload base64-encoded output files to Supabase and generate download URLs
    const outputFiles: SandboxOutputFile[] = [];
    for (const file of body.output_files ?? []) {
      const storagePath = `${outputPrefix}/${file.name}`;

      if (file.too_large || !file.content_b64) {
        // File was too large to include in Lambda response — report without download URL
        outputFiles.push({
          name: file.name,
          size: file.size,
          storage_path: storagePath,
          download_url: undefined,
        });
        this.logger.warn(`Output file ${file.name} (${file.size} bytes) exceeded 4MB limit — no download link`);
        continue;
      }

      try {
        const fileBuffer = Buffer.from(file.content_b64, 'base64');

        const { error: uploadErr } = await this.supabase.admin.storage
          .from(AGENTIC_OUTPUTS_BUCKET)
          .upload(storagePath, fileBuffer, {
            contentType: file.mime_type,
            upsert: true,
          });

        if (uploadErr) {
          this.logger.warn(`Failed to upload ${file.name}: ${uploadErr.message}`);
          outputFiles.push({ name: file.name, size: file.size, storage_path: storagePath, download_url: undefined });
          continue;
        }

        const { data: signedData } = await this.supabase.admin.storage
          .from(AGENTIC_OUTPUTS_BUCKET)
          .createSignedUrl(storagePath, 3600);

        outputFiles.push({
          name: file.name,
          size: file.size,
          storage_path: storagePath,
          download_url: signedData?.signedUrl,
        });
      } catch (err) {
        this.logger.warn(`Error processing output file ${file.name}: ${(err as Error).message}`);
        outputFiles.push({ name: file.name, size: file.size, storage_path: storagePath, download_url: undefined });
      }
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
    // NOTE: urllib.request, requests, and http.client are ALLOWED — Lambda has
    // internet access and agents need these to fetch real datasets (Kaggle, UCI, etc.)
    const PROHIBITED = [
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

    if (code.length > 20000) {
      this.logger.warn('Blocked code: too long (>20K chars)');
      return false;
    }

    return true;
  }
}
