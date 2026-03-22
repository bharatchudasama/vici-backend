import { Processor, Process, InjectQueue } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import * as Bull from 'bull';
import { AgentRunnerService } from './agent-runner.service.js';
import { AgentStateService } from './agent-state.service.js';
import { BriefWebSocketGateway } from './brief-websocket.gateway.js';
import { ProactiveSchedulerService } from './proactive-scheduler.service.js';
import { BehavioralMemoryService } from '../behavioral/behavioral-memory.service.js';
import { PipelineStateService } from './pipeline-state.service.js';
import { SupabaseService } from '../supabase/supabase.service.js';
import { EmailService } from '../email/email.service.js';
import type {
  DailyExecutionJobData,
  AgentRunJobData,
  AgenticPermissions,
  ChainedTask,
} from './interfaces/agentic.interface.js';

/**
 * AgenticQueueProcessor — BullMQ worker for the 'proactive' queue.
 *
 * Handles job types:
 *   - 'agent-run'               : new agent runner (POST /agentic/run)
 *   - 'daily-execution'         : brief generation per user
 *   - 'proactive-daily-brief'   : cron → fans out daily-execution for all active users
 *   - 'proactive-milestone-scan': cron → scans overdue milestones, queues nudge agents
 *
 * WebSocket emissions happen HERE (not in AgentRunnerService) to avoid
 * circular dependency: runner ↔ gateway.
 */
@Processor('proactive')
export class AgenticQueueProcessor {
  private readonly logger = new Logger(AgenticQueueProcessor.name);

  constructor(
    private readonly agentRunner: AgentRunnerService,
    private readonly agentState: AgentStateService,
    private readonly wsGateway: BriefWebSocketGateway,
    private readonly proactiveScheduler: ProactiveSchedulerService,
    private readonly behavioralMemory: BehavioralMemoryService,
    private readonly pipelineState: PipelineStateService,
    private readonly supabase: SupabaseService,
    private readonly emailService: EmailService,
    @InjectQueue('proactive') private readonly proactiveQueue: Bull.Queue,
  ) {}

  @Process('agent-run')
  async handleAgentRun(job: Bull.Job<AgentRunJobData>): Promise<void> {
    const { userId, task, goalId } = job.data;

    // Create session if not provided (e.g. triggered from GoalsController after breakdown)
    const sessionId =
      job.data.sessionId ??
      (
        await this.agentState.createSession({
          userId,
          triggerType: 'scheduled',
          triggerData: { task, goalId, triggeredAt: job.data.triggeredAt },
        })
      ).id;

    this.logger.log(
      `[agent-run] job=${job.id} session=${sessionId} user=${userId}`,
    );

    // Emit start event
    this.wsGateway.emitToAgent(userId, {
      type: 'agent_started',
      sessionId,
      message: `Agent started: "${task.slice(0, 80)}"`,
    });

    try {
      const permissions = await this.loadPermissions(userId);

      const result = await this.agentRunner.run({
        task,
        userId,
        sessionId,
        permissions,
        goalId: job.data.goalId,
        signal: undefined,
        onToolCall: (toolName, paramsSummary) => {
          this.wsGateway.emitToAgent(userId, {
            type: 'agent_tool_call',
            sessionId,
            toolName,
            paramsSummary,
          });
        },
        onToolResult: (toolName, success) => {
          this.wsGateway.emitToAgent(userId, {
            type: 'agent_tool_result',
            sessionId,
            toolName,
            success,
          });
        },
        onArtifact: (artifact) => {
          this.wsGateway.emitToAgent(userId, {
            type: 'agent_artifact_created',
            sessionId,
            artifact,
          });
        },
        onSuspended: (pendingApproval) => {
          this.wsGateway.emitToAgent(userId, {
            type: 'agent_approval_required',
            sessionId,
            pendingApproval,
          });
        },
      });

      // Always try to advance the chain, regardless of whether this task
      // succeeded or failed (failed tasks are logged but should not block
      // downstream steps — e.g. step 4 failing must not prevent steps 5-10).
      const chainedTasks = job.data.chainedTasks as ChainedTask[] | undefined;
      const advanceChain = (reason: string) => {
        if (!chainedTasks || chainedTasks.length === 0) {
          // Final task in chain — clear pipeline state so next week's run starts fresh
          if (job.data.goalId && userId) {
            void this.pipelineState.clear(job.data.goalId, userId).catch(() => { /* non-fatal */ });
          }
          return;
        }
        const [next, ...rest] = chainedTasks;
        void this.proactiveQueue
          .add(
            'agent-run',
            {
              userId,
              goalId: job.data.goalId,
              goalTitle: job.data.goalTitle,
              task: next.agentPrompt,
              triggeredAt: new Date().toISOString(),
              chainedTasks: rest,
            } satisfies AgentRunJobData,
            { attempts: 1, removeOnComplete: 50, removeOnFail: 100 },
          )
          .then(() => {
            this.logger.log(
              `[chain:${reason}] Queued next task "${next.title}" (${rest.length} remaining) for goal=${job.data.goalId ?? 'unknown'}`,
            );
          })
          .catch((err: unknown) => {
            this.logger.warn(`[chain] Failed to queue next task: ${String(err)}`);
          });
      };

      if (result.status === 'completed') {
        this.wsGateway.emitToAgent(userId, {
          type: 'agent_completed',
          sessionId,
          artifacts: result.artifacts,
          totalTokensUsed: result.totalTokensUsed,
          turnsUsed: result.turnsUsed,
          report: result.finalText,  // consolidated execution report
        });
        advanceChain('completed');

        // Post-session behavioral synthesis — fire-and-forget
        // Runs if ≥ 3 sessions completed since last synthesis
        void this.behavioralMemory.shouldSynthesizePostSession(userId).then((should) => {
          if (should) {
            this.logger.log(`[agent-run] Triggering post-session behavioral synthesis for user=${userId}`);
            return this.behavioralMemory.synthesizeAndStore(userId);
          }
        }).catch((err: Error) => {
          this.logger.warn(`[agent-run] Post-session synthesis check failed: ${err.message}`);
        });
      } else if (result.status === 'suspended') {
        // approval_required already emitted by onSuspended callback
        this.logger.log(
          `[agent-run] session=${sessionId} suspended for approval`,
        );
        void this.sendApprovalEmail(userId, sessionId, result.pendingApproval?.tool_name);
        // DO NOT advance chain — downstream tasks may depend on this task's output.
        // The chain resumes when the user approves and the session re-runs to completion.
      } else if (result.error === 'Session cancelled by user') {
        // User pressed Stop — halt the entire chain (intentional cancellation)
        this.logger.log(`[agent-run] session=${sessionId} stopped by user — chain halted`);
      } else {
        // Task failed (max turns, error, etc.) — emit failure but continue chain
        this.wsGateway.emitToAgent(userId, {
          type: 'agent_failed',
          sessionId,
          error: result.error ?? 'Unknown error',
        });
        advanceChain('failed');
      }

      this.logger.log(
        `[agent-run] completed session=${sessionId} status=${result.status}`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      this.logger.error(`[agent-run] job=${job.id} failed: ${message}`);

      this.wsGateway.emitToAgent(userId, {
        type: 'agent_failed',
        sessionId,
        error: message,
      });

      // Update session to failed (unless user already cancelled it)
      try {
        const current = await this.agentState.findById(sessionId);
        if (current.status !== 'cancelled') {
          await this.agentState.update(sessionId, {
            status: 'failed',
            error_message: message,
          });
        }
      } catch (updateErr) {
        this.logger.error('Failed to update session status', updateErr);
      }

      throw err; // BullMQ will retry per job config
    }
  }

  @Process('daily-execution')
  async handleDailyExecution(
    job: Bull.Job<DailyExecutionJobData>,
  ): Promise<void> {
    const { userId } = job.data;
    this.logger.log(`[daily-execution] job=${job.id} user=${userId}`);

    this.wsGateway.emitToBrief(userId, {
      type: 'execution_started',
      message: 'VICI is working on your daily brief…',
    });

    try {
      // ── Aggregate today's completed sessions into the brief context ──
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const { data: todaySessions } = await this.supabase.admin
        .from('agent_sessions')
        .select('id, completion_report, trigger_data, created_at')
        .eq('user_id', userId)
        .eq('status', 'completed')
        .neq('trigger_type', 'brief')
        .gte('created_at', todayStart.toISOString())
        .order('created_at', { ascending: true })
        .limit(12);

      let sessionAggregation = '';
      if (todaySessions && todaySessions.length > 0) {
        // Group sessions by goal
        const byGoal = new Map<string, string[]>();
        for (const s of todaySessions) {
          const triggerData = s.trigger_data as { goalId?: string; task?: string } | null;
          const goalKey = triggerData?.goalId ?? 'no-goal';
          const report = (s.completion_report as string)?.slice(0, 300) ?? 'No report';
          const taskDesc = (triggerData?.task as string)?.slice(0, 80) ?? 'Unknown task';
          if (!byGoal.has(goalKey)) byGoal.set(goalKey, []);
          byGoal.get(goalKey)!.push(`  - ${taskDesc}: ${report}`);
        }

        const lines: string[] = [
          `\n\nToday's completed agent sessions (${todaySessions.length} total) — consolidate these into ONE unified report:`,
        ];
        for (const [goalId, reports] of byGoal) {
          lines.push(`\nGoal ${goalId === 'no-goal' ? '(general)' : goalId}:`);
          // Cap at 4 reports per goal to avoid prompt bloat
          for (const r of reports.slice(0, 4)) {
            lines.push(r);
          }
          if (reports.length > 4) {
            lines.push(`  ... and ${(reports.length - 4).toString()} more sessions`);
          }
        }
        sessionAggregation = lines.join('\n');
      }

      // Create a session for the brief execution
      const session = await this.agentState.createSession({
        userId,
        triggerType: 'brief',
        triggerData: { triggeredAt: job.data.triggeredAt },
      });

      const permissions = await this.loadPermissions(userId);

      const briefTask = todaySessions && todaySessions.length > 0
        ? `Generate my daily brief: review my active goals, pending tasks, and create a SINGLE consolidated summary of what was accomplished today and what to focus on next.${sessionAggregation}`
        : 'Generate my daily brief: review my active goals, pending tasks, and create a summary of what I should focus on today.';

      const result = await this.agentRunner.run({
        task: briefTask,
        userId,
        sessionId: session.id,
        permissions,
        onArtifact: (artifact) => {
          this.wsGateway.emitToBrief(userId, {
            type: 'agent_artifact_created',
            sessionId: session.id,
            artifact,
          });
        },
      });

      // Save brief to daily_briefs table
      const today = new Date().toISOString().split('T')[0];
      await this.supabase.admin.from('daily_briefs').upsert(
        {
          user_id: userId,
          brief_date: today,
          brief_data: {
            date: today,
            summary: result.finalText ?? 'Brief generated',
            artifacts: result.artifacts,
            tokens_used: result.totalTokensUsed,
            turns: result.turnsUsed,
          },
        },
        { onConflict: 'user_id,brief_date' },
      );

      this.wsGateway.emitToBrief(userId, {
        type: 'execution_completed',
        sessionId: session.id,
        artifacts: result.artifacts,
        message: 'Daily brief complete',
      });

      void job.progress(100);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      this.logger.error(`[daily-execution] job=${job.id} failed: ${message}`);
      this.wsGateway.emitToBrief(userId, {
        type: 'execution_failed',
        error: message,
      });
      throw err;
    }
  }

  @Process('proactive-daily-brief')
  async handleProactiveDailyBrief(job: Bull.Job): Promise<void> {
    this.logger.log(`[proactive-daily-brief] job=${job.id} — fanning out to all active users`);
    await this.proactiveScheduler.runDailyBriefForAllUsers();
  }

  @Process('proactive-milestone-scan')
  async handleProactiveMilestoneScan(job: Bull.Job): Promise<void> {
    this.logger.log(`[proactive-milestone-scan] job=${job.id} — scanning overdue milestones`);
    await this.proactiveScheduler.runMilestoneSlipScan();
  }

  @Process('behavioral-profile-update')
  async handleBehavioralProfileUpdate(job: Bull.Job): Promise<void> {
    this.logger.log(`[behavioral-profile-update] job=${job.id} — updating behavioral profiles`);
    await this.proactiveScheduler.runBehavioralProfileUpdate();
  }

  @Process('velocity-refresh')
  async handleVelocityRefresh(job: Bull.Job): Promise<void> {
    this.logger.log(`[velocity-refresh] job=${job.id} — refreshing velocity snapshots`);
    await this.proactiveScheduler.runVelocityRefresh();
  }

  @Process('integration-sync')
  async handleIntegrationSync(job: Bull.Job): Promise<void> {
    this.logger.log(`[integration-sync] job=${job.id} — syncing integrations`);
    await this.proactiveScheduler.runIntegrationSync();
  }

  /** Fire-and-forget email when agent needs user approval */
  private sendApprovalEmail(
    userId: string,
    sessionId: string,
    toolName?: string,
  ): Promise<void> {
    return (async () => {
      try {
        const { data: userRow } = await this.supabase.admin
          .from('users')
          .select('email, name')
          .eq('id', userId)
          .maybeSingle();

        if (!userRow) return;
        const { email, name } = userRow as { email: string; name: string };
        const firstName = name.split(' ')[0];

        await this.emailService.sendEmail({
          to: email,
          subject: `VICI needs your approval`,
          text: [
            `Hey ${firstName},`,
            '',
            `Your VICI agent is waiting for your approval before it continues.`,
            toolName
              ? `It wants to use the "${toolName}" tool, which requires your sign-off.`
              : `It has reached a step that requires your permission.`,
            '',
            `Open the VICI app → Agent tab to review and approve or reject.`,
            '',
            `Session ID: ${sessionId}`,
          ].join('\n'),
        });
      } catch (err) {
        this.logger.warn(
          `Approval email failed for user ${userId}: ${String(err)}`,
        );
      }
    })();
  }

  private async loadPermissions(userId: string): Promise<AgenticPermissions> {
    const { data } = await this.supabase.admin
      .from('agentic_permissions')
      .select('*')
      .eq('user_id', userId)
      .single();

    return (data ?? {
      user_id: userId,
      email_enabled: false,
      document_enabled: true,
      research_enabled: true,
      scheduling_enabled: false,
      code_execution_enabled: true,
      auto_approve: false,
      web_search_enabled: true,
      file_access_enabled: true,
      task_write_enabled: true,
      calendar_enabled: false,
      daily_token_budget: 50000,
      updated_at: new Date().toISOString(),
    }) as AgenticPermissions;
  }
}
