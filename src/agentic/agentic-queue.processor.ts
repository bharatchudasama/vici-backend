import { Processor, Process } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import * as Bull from 'bull';
import { AgentRunnerService } from './agent-runner.service.js';
import { AgentStateService } from './agent-state.service.js';
import { BriefWebSocketGateway } from './brief-websocket.gateway.js';
import { SupabaseService } from '../supabase/supabase.service.js';
import type {
  DailyExecutionJobData,
  AgentRunJobData,
  AgenticPermissions,
} from './interfaces/agentic.interface.js';

/**
 * AgenticQueueProcessor — BullMQ worker for the 'proactive' queue.
 *
 * Handles two job types:
 *   - 'daily-execution': legacy brief generation (kept for backward compat)
 *   - 'agent-run': new agent runner (POST /agentic/run)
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
    private readonly supabase: SupabaseService,
  ) {}

  @Process('agent-run')
  async handleAgentRun(job: Bull.Job<AgentRunJobData>): Promise<void> {
    const { sessionId, userId, task } = job.data;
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

      if (result.status === 'completed') {
        this.wsGateway.emitToAgent(userId, {
          type: 'agent_completed',
          sessionId,
          artifacts: result.artifacts,
          totalTokensUsed: result.totalTokensUsed,
          turnsUsed: result.turnsUsed,
        });
      } else if (result.status === 'suspended') {
        // approval_required already emitted by onSuspended callback
        this.logger.log(
          `[agent-run] session=${sessionId} suspended for approval`,
        );
      } else {
        this.wsGateway.emitToAgent(userId, {
          type: 'agent_failed',
          sessionId,
          error: result.error ?? 'Unknown error',
        });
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

      // Update session to failed
      try {
        await this.agentState.update(sessionId, {
          status: 'failed',
          error_message: message,
        });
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
      // Create a session for the brief execution
      const session = await this.agentState.createSession({
        userId,
        triggerType: 'brief',
        triggerData: { triggeredAt: job.data.triggeredAt },
      });

      const permissions = await this.loadPermissions(userId);

      const result = await this.agentRunner.run({
        task: 'Generate my daily brief: review my active goals, pending tasks, and create a summary of what I should focus on today.',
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
      code_execution_enabled: false,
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
