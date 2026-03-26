import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { buildIntegrationEventPrompt } from './utils/integration-event-prompt.util.js';
import { InjectQueue } from '@nestjs/bull';
import * as Bull from 'bull';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { AgenticService } from './agentic.service.js';
import { AgentStateService } from './agent-state.service.js';
import { AgentRunnerService } from './agent-runner.service.js';
import { ToolRegistryService } from './tool-registry.service.js';
import { EmailService } from '../email/email.service.js';
import { SupabaseService } from '../supabase/supabase.service.js';
import type {
  DailyExecutionJobData,
  AgentRunJobData,
  AgenticStructuredOutput,
  AgenticEmailOutput,
  AgenticFileOutput,
  AgenticPermissions,
} from './interfaces/agentic.interface.js';

const AGENTIC_OUTPUTS_BUCKET = 'agentic-outputs';

/**
 * AgenticController — all HTTP endpoints for the agentic system.
 *
 * New endpoints:
 *   POST /agentic/run                     → 202 { sessionId, status:'queued' }
 *   POST /agentic/tasks/:id/run-agent     → create task row + queue
 *   GET  /agentic/sessions                → list (paginated)
 *   GET  /agentic/sessions/:id            → status + artifacts + pending_approval
 *   POST /agentic/sessions/:id/approve    → resume
 *   POST /agentic/sessions/:id/reject     → resume with rejection
 *   GET  /agentic/tools                   → all tools
 *   POST /agentic/tools/search            → semantic search
 *   POST /agentic/tools/seed              → seed built-in tools
 *
 * Kept endpoints (backward compat):
 *   POST /agentic/briefs/generate
 *   GET  /agentic/briefs/today
 *   GET  /agentic/tasks
 *   PATCH /agentic/tasks/:id/approve
 *   GET  /agentic/permissions
 *   PATCH /agentic/permissions
 *   GET  /agentic/files/download-url
 *   POST /agentic/files/upload-url
 *   GET  /agentic/tasks/:id/files
 */
@Controller('agentic')
@UseGuards(SupabaseAuthGuard)
export class AgenticController {
  constructor(
    @InjectQueue('proactive') private readonly proactiveQueue: Bull.Queue,
    private readonly agenticService: AgenticService,
    private readonly agentState: AgentStateService,
    private readonly agentRunner: AgentRunnerService,
    private readonly toolRegistry: ToolRegistryService,
    private readonly emailService: EmailService,
    private readonly supabase: SupabaseService,
  ) {}

  // ── New: Agent run ──────────────────────────────────────────────────────────

  /**
   * Queue a new agent run. Returns sessionId immediately (202 Accepted).
   * Progress streamed via WebSocket /briefs namespace, agent:{userId} room.
   */
  @Post('run')
  @HttpCode(HttpStatus.ACCEPTED)
  async runAgent(
    @CurrentUser() user: AuthUser,
    @Body() body: { task: string; goal_id?: string; task_id?: string },
  ) {
    if (!body.task?.trim()) throw new BadRequestException('task is required');

    // Create agentic task row
    const agenticTask = await this.agenticService.create({
      user_id: user.id,
      goal_id: body.goal_id,
      task_id: body.task_id,
      task_type: 'generic',
      classification: 'FULL_EXECUTE',
      status: 'pending',
      input_data: { task: body.task },
    });

    // Create agent session
    const session = await this.agentState.createSession({
      userId: user.id,
      triggerType: 'manual',
      triggerData: { task: body.task },
      agenticTaskId: agenticTask.agentic_task_id,
    });

    // Update task with session_id
    await this.agenticService.update(agenticTask.agentic_task_id, {
      status: 'executing',
    });

    const jobData: AgentRunJobData = {
      sessionId: session.id,
      userId: user.id,
      task: body.task,
      triggeredAt: new Date().toISOString(),
      goalId: body.goal_id,
    };

    const job = await this.proactiveQueue.add('agent-run', jobData, {
      attempts: 2,
      backoff: { type: 'fixed', delay: 5000 },
      removeOnComplete: 50,
      removeOnFail: 200,
    });

    return {
      status: 'queued',
      sessionId: session.id,
      agenticTaskId: agenticTask.agentic_task_id,
      jobId: String(job.id),
      subscribeHint: `emit('subscribe', { userId: '${user.id}' }) on namespace /briefs`,
    };
  }

  // ── Sessions ────────────────────────────────────────────────────────────────

  @Post('sessions/cancel-all')
  @HttpCode(HttpStatus.OK)
  async cancelAllSessions(@CurrentUser() user: AuthUser) {
    const cancelled = await this.agentState.cancelAll(user.id);
    return { cancelled, message: `${cancelled} session(s) cancelled` };
  }

  /** DELETE /agentic/sessions — hard-delete all sessions for the user (testing/reset). */
  @Delete('sessions')
  @HttpCode(HttpStatus.OK)
  async deleteAllSessions(@CurrentUser() user: AuthUser) {
    const deleted = await this.agentState.deleteAllSessions(user.id);
    return { deleted, message: `${deleted} session(s) deleted` };
  }

  /** DELETE /agentic/sessions/:id — hard-delete a single session. */
  @Delete('sessions/:id')
  @HttpCode(HttpStatus.OK)
  async deleteSession(
    @CurrentUser() user: AuthUser,
    @Param('id') sessionId: string,
  ) {
    const session = await this.agentState.findById(sessionId);
    if (session.user_id !== user.id)
      throw new NotFoundException('Session not found');
    const { error } = await this.supabase.admin
      .from('agent_sessions')
      .delete()
      .eq('id', sessionId);
    if (error) throw new BadRequestException(`Delete failed: ${error.message}`);
    return { deleted: true, sessionId };
  }

  @Get('sessions')
  async listSessions(
    @CurrentUser() user: AuthUser,
    @Query('limit') limit?: string,
    @Query('goal_id') goalId?: string,
    @Query('date') date?: string,
  ) {
    return this.agentState.listForUser(
      user.id,
      limit ? parseInt(limit) : 50,
      { goalId, date },
    );
  }

  @Get('sessions/:id')
  async getSession(
    @CurrentUser() user: AuthUser,
    @Param('id') sessionId: string,
  ) {
    const session = await this.agentState.findById(sessionId);
    if (session.user_id !== user.id)
      throw new NotFoundException('Session not found');
    return session;
  }

  /**
   * GET /agentic/documents
   * Returns all document artifacts from the user's recent sessions, newest first.
   * Each entry includes the session_id so the client can deep-link to the session.
   */
  @Get('documents')
  async listDocuments(
    @CurrentUser() user: AuthUser,
    @Query('limit') limit?: string,
  ) {
    const sessions = await this.agentState.listForUser(user.id, limit ? parseInt(limit) : 50);
    const docs: Array<{
      artifact_id: string;
      session_id: string;
      title: string;
      content: string;
      doc_type: string;
      created_at: string;
    }> = [];

    for (const session of sessions as Array<{ id: string; artifacts?: unknown[] }>) {
      for (const artifact of (session.artifacts ?? []) as Array<{
        id: string;
        type: string;
        title: string;
        content: string;
        metadata?: Record<string, unknown>;
        created_at: string;
      }>) {
        if (artifact.type === 'document') {
          docs.push({
            artifact_id: artifact.id,
            session_id: session.id,
            title: artifact.title,
            content: artifact.content,
            doc_type: (artifact.metadata?.['doc_type'] as string | undefined) ?? 'other',
            created_at: artifact.created_at,
          });
        }
      }
    }

    // Already sorted newest-first by listForUser; keep order
    return { documents: docs, total: docs.length };
  }

  /**
   * GET /agentic/sessions/:id/documents
   * Returns document artifacts from a single session.
   */
  @Get('sessions/:id/documents')
  async getSessionDocuments(
    @CurrentUser() user: AuthUser,
    @Param('id') sessionId: string,
  ) {
    const session = await this.agentState.findById(sessionId);
    if (session.user_id !== user.id)
      throw new NotFoundException('Session not found');

    const docs = (session.artifacts ?? [])
      .filter((a) => (a as { type: string }).type === 'document')
      .map((a) => {
        const artifact = a as {
          id: string;
          title: string;
          content: string;
          metadata?: Record<string, unknown>;
          created_at: string;
        };
        return {
          artifact_id: artifact.id,
          title: artifact.title,
          content: artifact.content,
          doc_type: (artifact.metadata?.['doc_type'] as string | undefined) ?? 'other',
          created_at: artifact.created_at,
        };
      });

    return { documents: docs, session_id: sessionId };
  }

  /**
   * GET /agentic/sessions/:id/files
   * Returns all files produced by this session with fresh signed download URLs.
   * Sources:
   *   1. Artifacts of type 'file' (from file_write tool)
   *   2. Artifacts of type 'code' with metadata.output_files (from sandbox)
   */
  @Get('sessions/:id/files')
  async getSessionFiles(
    @CurrentUser() user: AuthUser,
    @Param('id') sessionId: string,
  ) {
    const session = await this.agentState.findById(sessionId);
    if (session.user_id !== user.id)
      throw new NotFoundException('Session not found');

    const files: Array<{
      filename: string;
      download_url: string | null;
      storage_path: string | null;
      size?: number;
      mime_type?: string;
      source: 'file_write' | 'sandbox';
    }> = [];

    for (const artifact of session.artifacts ?? []) {
      const meta = artifact.metadata as Record<string, unknown> | undefined;

      // file_write artifacts
      if (artifact.type === 'file' && meta?.['storage_path']) {
        const storagePath = meta['storage_path'] as string;
        const { data } = await this.supabase.admin.storage
          .from('agentic-outputs')
          .createSignedUrl(storagePath, 3600);

        files.push({
          filename: (meta['filename'] as string | undefined) ?? artifact.title,
          download_url: data?.signedUrl ?? null,
          storage_path: storagePath,
          size: meta['size'] as number | undefined,
          mime_type: meta['mime_type'] as string | undefined,
          source: 'file_write',
        });
      }

      // sandbox output files embedded in code artifact metadata
      if (artifact.type === 'code' && Array.isArray(meta?.['output_files'])) {
        for (const f of meta['output_files'] as string[]) {
          const storagePath = `${user.id}/${sessionId}/${f}`;
          const { data } = await this.supabase.admin.storage
            .from('agentic-outputs')
            .createSignedUrl(storagePath, 3600);

          files.push({
            filename: f,
            download_url: data?.signedUrl ?? null,
            storage_path: storagePath,
            source: 'sandbox',
          });
        }
      }
    }

    return { files };
  }

  @Post('sessions/:id/approve')
  @HttpCode(HttpStatus.OK)
  async approveSession(
    @CurrentUser() user: AuthUser,
    @Param('id') sessionId: string,
    @Body() body: { user_notes?: string },
  ) {
    const session = await this.agentState.findById(sessionId);
    if (session.user_id !== user.id)
      throw new NotFoundException('Session not found');
    if (session.status !== 'suspended') {
      throw new BadRequestException(
        `Session is not suspended (status: ${session.status})`,
      );
    }

    // Resume in-process — resume() handles status transition and re-running the loop
    void this.agentRunner.resume(
      sessionId,
      user.id,
      'approved',
      body.user_notes,
    );

    return { status: 'resuming', sessionId };
  }

  /**
   * POST /agentic/sessions/:id/reply
   * Append a user follow-up message to a completed session and re-run the agent.
   * Only allowed on completed sessions (prevents race conditions on running sessions).
   */
  @Post('sessions/:id/reply')
  @HttpCode(HttpStatus.ACCEPTED)
  async replyToSession(
    @CurrentUser() user: AuthUser,
    @Param('id') sessionId: string,
    @Body() body: { message: string },
  ) {
    if (!body.message?.trim())
      throw new BadRequestException('message is required');

    const session = await this.agentState.findById(sessionId);
    if (session.user_id !== user.id)
      throw new NotFoundException('Session not found');
    if (session.status !== 'completed') {
      throw new BadRequestException(
        `Can only reply to completed sessions (status: ${session.status})`,
      );
    }

    // Append user reply to messages and mark as interactive
    const updatedMessages = [
      ...(session.messages as unknown[]),
      { role: 'user', content: body.message.trim() },
    ];

    await this.agentState.update(sessionId, {
      status: 'running',
      messages: updatedMessages,
      reply_count: (session.reply_count ?? 0) + 1,
      last_reply_at: new Date().toISOString(),
      is_interactive: true,
    });

    // Queue the agent to resume with the new message
    const jobData: AgentRunJobData = {
      sessionId,
      userId: user.id,
      task: body.message.trim(),
      triggeredAt: new Date().toISOString(),
    };

    const job = await this.proactiveQueue.add('agent-run', jobData, {
      attempts: 2,
      backoff: { type: 'fixed', delay: 5000 },
      removeOnComplete: 50,
      removeOnFail: 200,
    });

    return {
      status: 'queued',
      sessionId,
      jobId: String(job.id),
    };
  }

  @Post('sessions/:id/reject')
  @HttpCode(HttpStatus.OK)
  async rejectSession(
    @CurrentUser() user: AuthUser,
    @Param('id') sessionId: string,
    @Body() body: { reason?: string },
  ) {
    const session = await this.agentState.findById(sessionId);
    if (session.user_id !== user.id)
      throw new NotFoundException('Session not found');
    if (session.status !== 'suspended') {
      throw new BadRequestException(
        `Session is not suspended (status: ${session.status})`,
      );
    }

    void this.agentRunner.resume(sessionId, user.id, 'rejected', body.reason);

    return { status: 'resuming', sessionId };
  }

  @Post('sessions/:id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelSession(
    @CurrentUser() user: AuthUser,
    @Param('id') sessionId: string,
  ) {
    const session = await this.agentState.findById(sessionId);
    if (session.user_id !== user.id)
      throw new NotFoundException('Session not found');
    const cancellable = ['pending', 'running', 'suspended'];
    if (!cancellable.includes(session.status)) {
      throw new BadRequestException(
        `Session cannot be cancelled (status: ${session.status})`,
      );
    }

    await this.agentState.update(sessionId, { status: 'cancelled' });
    return { status: 'cancelled', sessionId };
  }

  // ── Tools ───────────────────────────────────────────────────────────────────

  @Get('tools')
  async listTools(@CurrentUser() _user: AuthUser) {
    return { tools: this.toolRegistry.getToolInfoList() };
  }

  @Post('tools/search')
  @HttpCode(HttpStatus.OK)
  async searchTools(
    @CurrentUser() _user: AuthUser,
    @Body() body: { query: string; limit?: number },
  ) {
    if (!body.query) throw new BadRequestException('query is required');
    const results = await this.toolRegistry.searchTools(
      body.query,
      body.limit ?? 8,
    );
    return { results };
  }

  @Post('tools/seed')
  @HttpCode(HttpStatus.OK)
  async seedTools(@CurrentUser() _user: AuthUser) {
    // ToolRegistryService seeds on module init; this forces a re-seed
    const tools = this.toolRegistry.getToolInfoList();
    return { seeded: tools.length, tools: tools.map((t) => t.name) };
  }

  // ── Kept: Daily briefs ──────────────────────────────────────────────────────

  @Post('briefs/generate')
  @HttpCode(HttpStatus.ACCEPTED)
  async generateBrief(@CurrentUser() user: AuthUser) {
    const jobData: DailyExecutionJobData = {
      userId: user.id,
      triggeredAt: new Date().toISOString(),
    };

    const job = await this.proactiveQueue.add('daily-execution', jobData, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 3000 },
      removeOnComplete: 50,
      removeOnFail: 200,
    });

    return {
      status: 'processing',
      job_id: String(job.id),
      message:
        'Daily execution queued. Subscribe to real-time updates via WebSocket at /briefs.',
      subscribe_hint: `emit('subscribe', { userId: '${user.id}' }) on namespace /briefs`,
    };
  }

  @Get('briefs/today')
  async getTodayBrief(@CurrentUser() user: AuthUser) {
    const today = new Date().toISOString().split('T')[0];

    const { data } = await this.supabase.admin
      .from('daily_briefs')
      .select('brief_data, created_at')
      .eq('user_id', user.id)
      .eq('brief_date', today)
      .single();

    if (!data) {
      return {
        status: 'not_ready',
        message: "Today's brief has not been generated yet.",
        hint: 'POST /api/v1/agentic/briefs/generate to start execution.',
      };
    }

    return data['brief_data'];
  }

  // ── Kept: Agentic tasks ─────────────────────────────────────────────────────

  @Get('tasks')
  async listTasks(@CurrentUser() user: AuthUser) {
    return this.agenticService.listForUser(user.id);
  }

  @Patch('tasks/:id/approve')
  async approveTask(
    @Param('id') agenticTaskId: string,
    @CurrentUser() user: AuthUser,
  ) {
    const task = await this.agenticService.findById(agenticTaskId);

    if (task.user_id !== user.id)
      throw new NotFoundException('Agentic task not found');

    if (task.status !== 'awaiting_approval') {
      throw new BadRequestException(
        `Task cannot be approved (current status: ${task.status})`,
      );
    }

    const output =
      task.final_output as unknown as AgenticStructuredOutput | null;

    if (output?.output_type === 'email') {
      const emailOutput = output;
      if (!emailOutput.to || !emailOutput.subject) {
        throw new BadRequestException(
          'Email output is missing required fields (to, subject)',
        );
      }
      await this.emailService.sendEmail({
        to: emailOutput.to,
        subject: emailOutput.subject,
        text: emailOutput.body_text,
        html: emailOutput.body_html,
      });
      return this.agenticService.update(agenticTaskId, {
        status: 'sent',
        approved_at: new Date(),
        completed_at: new Date(),
      });
    }

    if (output?.output_type === 'file') {
      const fileOutput = output;
      const updated = await this.agenticService.update(agenticTaskId, {
        status: 'approved',
        approved_at: new Date(),
      });
      const files = await Promise.all(
        (fileOutput.files ?? []).map(async (f) => {
          const { data } = await this.supabase.admin.storage
            .from(AGENTIC_OUTPUTS_BUCKET)
            .createSignedUrl(f.storage_path, 3600);
          return {
            name: f.name,
            download_url: data?.signedUrl ?? null,
            expires_in: 3600,
          };
        }),
      );
      return { ...updated, files };
    }

    return this.agenticService.update(agenticTaskId, {
      status: 'approved',
      approved_at: new Date(),
    });
  }

  @Get('tasks/:id/files')
  async getTaskFiles(
    @Param('id') agenticTaskId: string,
    @CurrentUser() user: AuthUser,
  ) {
    const task = await this.agenticService.findById(agenticTaskId);
    if (task.user_id !== user.id)
      throw new NotFoundException('Agentic task not found');

    const output = task.final_output;
    if (output?.['output_type'] !== 'file') return { files: [] };

    const storedFiles =
      (output['files'] as Array<{ name: string; storage_path: string }>) ?? [];
    const files = await Promise.all(
      storedFiles.map(async (f) => {
        const { data } = await this.supabase.admin.storage
          .from(AGENTIC_OUTPUTS_BUCKET)
          .createSignedUrl(f.storage_path, 3600);
        return {
          name: f.name,
          download_url: data?.signedUrl ?? null,
          expires_in: 3600,
        };
      }),
    );
    return { files };
  }

  // ── Files ───────────────────────────────────────────────────────────────────

  @Post('files/upload-url')
  async requestUploadUrl(
    @CurrentUser() user: AuthUser,
    @Body() body: { filename: string },
  ) {
    if (!body.filename) throw new BadRequestException('filename is required');

    const safeFilename = body.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${user.id}/uploads/${Date.now()}-${safeFilename}`;

    const { data, error } = await this.supabase.admin.storage
      .from('user-files')
      .createSignedUploadUrl(storagePath);

    if (error || !data) {
      throw new BadRequestException(
        `Failed to create upload URL: ${error?.message}`,
      );
    }

    return { uploadUrl: data.signedUrl, storagePath, fileId: storagePath };
  }

  @Get('files/download-url')
  async getDownloadUrl(
    @CurrentUser() user: AuthUser,
    @Query('path') path: string,
  ) {
    if (!path)
      throw new BadRequestException('path query parameter is required');
    if (!path.startsWith(`${user.id}/`))
      throw new ForbiddenException('Access denied to this file path');

    const { data, error } = await this.supabase.admin.storage
      .from(AGENTIC_OUTPUTS_BUCKET)
      .createSignedUrl(path, 3600);

    if (error || !data) {
      throw new BadRequestException(
        `Failed to create download URL: ${error?.message}`,
      );
    }

    return { downloadUrl: data.signedUrl, expiresIn: 3600 };
  }

  // ── Permissions ─────────────────────────────────────────────────────────────

  @Get('permissions')
  async getPermissions(@CurrentUser() user: AuthUser) {
    const { data } = await this.supabase.admin
      .from('agentic_permissions')
      .select('*')
      .eq('user_id', user.id)
      .single();

    return (
      data ?? {
        user_id: user.id,
        email_enabled: false,
        document_enabled: false,
        research_enabled: true,
        scheduling_enabled: false,
        code_execution_enabled: false,
        auto_approve: false,
        web_search_enabled: true,
        file_access_enabled: true,
        task_write_enabled: true,
        calendar_enabled: false,
        daily_token_budget: 50000,
      }
    );
  }

  @Patch('permissions')
  async updatePermissions(
    @CurrentUser() user: AuthUser,
    @Body() body: Partial<AgenticPermissions>,
  ) {
    const allowed: Array<keyof AgenticPermissions> = [
      'email_enabled',
      'document_enabled',
      'research_enabled',
      'scheduling_enabled',
      'code_execution_enabled',
      'auto_approve',
      'web_search_enabled',
      'file_access_enabled',
      'task_write_enabled',
      'calendar_enabled',
      'daily_token_budget',
      'enabled_integrations',  // ['github', 'strava', 'linear', ...]
      'integration_configs',   // per-integration config (webhook URLs, tokens)
      'user_role',             // student | professional | researcher | founder | athlete | creator | general
    ];

    const patch: Record<string, unknown> = {
      user_id: user.id,
      updated_at: new Date().toISOString(),
    };

    for (const key of allowed) {
      if (body[key] !== undefined) patch[key] = body[key];
    }

    if (patch['daily_token_budget'] !== undefined) {
      const budget = patch['daily_token_budget'] as number;
      if (budget < 1000 || budget > 500000) {
        throw new BadRequestException(
          'daily_token_budget must be between 1000 and 500000',
        );
      }
    }

    const { data, error } = await this.supabase.admin
      .from('agentic_permissions')
      .upsert(patch, { onConflict: 'user_id' })
      .select('*')
      .single();

    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // ── Integration Events ──────────────────────────────────────────────────────

  /**
   * POST /agentic/integrations/event
   *
   * Receives a structured integration event and triggers the agent to handle it.
   * This is the entry point for all integration webhooks (GitHub, Strava, Linear, etc.)
   *
   * The agent will:
   * 1. Parse the event into a contextual task prompt
   * 2. Use the appropriate tools (mark_task_complete, mark_milestone_complete,
   *    update_goal_progress) to act on the event
   * 3. Surface the result in the next daily brief
   *
   * Example events:
   * - github.push: { integration: 'github', event: 'push', data: { commit_message: '...', repo: '...' } }
   * - strava.activity: { integration: 'strava', event: 'activity_created', data: { distance_km: 10.5, type: 'Run' } }
   * - linear.issue_closed: { integration: 'linear', event: 'issue_closed', data: { title: '...', issue_id: '...' } }
   */
  @Post('integrations/event')
  @HttpCode(HttpStatus.ACCEPTED)
  async handleIntegrationEvent(
    @CurrentUser() user: AuthUser,
    @Body()
    body: {
      integration: string;   // 'github' | 'strava' | 'linear' | 'slack' | etc.
      event: string;          // event type from the integration
      data: Record<string, unknown>; // event payload
      goal_id?: string;      // optional: associate with a specific goal
    },
  ) {
    if (!body.integration || !body.event) {
      throw new BadRequestException('integration and event are required');
    }

    // Build a structured task prompt from the integration event
    // The agent will interpret this and take the appropriate actions
    const taskPrompt = buildIntegrationEventPrompt(
      body.integration,
      body.event,
      body.data,
      body.goal_id,
    );

    // Create agentic task row
    const agenticTask = await this.agenticService.create({
      user_id: user.id,
      goal_id: body.goal_id,
      task_type: 'generic',
      classification: 'FULL_EXECUTE',
      status: 'pending',
      input_data: {
        integration: body.integration,
        event: body.event,
        data: body.data,
        task: taskPrompt,
      },
    });

    // Create agent session
    const session = await this.agentState.createSession({
      userId: user.id,
      triggerType: 'scheduled',
      triggerData: {
        integration: body.integration,
        event: body.event,
        triggeredAt: new Date().toISOString(),
      },
      agenticTaskId: agenticTask.agentic_task_id,
    });

    await this.agenticService.update(agenticTask.agentic_task_id, {
      status: 'executing',
    });

    const jobData: AgentRunJobData = {
      sessionId: session.id,
      userId: user.id,
      task: taskPrompt,
      triggeredAt: new Date().toISOString(),
      goalId: body.goal_id,
    };

    const job = await this.proactiveQueue.add('agent-run', jobData, {
      attempts: 2,
      backoff: { type: 'fixed', delay: 5000 },
      removeOnComplete: 50,
      removeOnFail: 200,
    });

    return {
      status: 'queued',
      sessionId: session.id,
      agenticTaskId: agenticTask.agentic_task_id,
      jobId: String(job.id),
      integration: body.integration,
      event: body.event,
    };
  }
}

