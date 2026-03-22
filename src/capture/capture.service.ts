import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import * as Bull from 'bull';
import { SupabaseService } from '../supabase/supabase.service.js';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import { AgentStateService } from '../agentic/agent-state.service.js';
import { AgenticService } from '../agentic/agentic.service.js';
import {
  CAPTURE_CLASSIFY_SYSTEM,
  buildCaptureClassifyMessage,
} from '../llm/prompts/capture-classify.prompt.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import type { AgentRunJobData } from '../agentic/interfaces/agentic.interface.js';

export interface CaptureProposal {
  type: 'task' | 'goal' | 'habit' | 'agent';
  confidence: number;
  proposal: {
    title: string;
    energy_level?: 'low' | 'medium' | 'high';
    priority?: number;
    suggested_goal?: string | null;
    suggested_deadline?: string | null;
    suggested_subtasks?: string[];
    domain?: string;
    suggested_phases?: string[];
    recurrence?: 'daily' | 'weekly';
    recurrence_days?: string[];
    action_type?: string;
  };
  clarification_needed: boolean;
  clarification_question?: string | null;
}

export interface ConfirmResult {
  status: 'queued' | 'created' | 'skipped';
  session_id?: string;
  agentic_task_id?: string;
  job_id?: string;
  message?: string;
}

@Injectable()
export class CaptureService {
  private readonly logger = new Logger(CaptureService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
    private readonly agentState: AgentStateService,
    private readonly agenticService: AgenticService,
    @InjectQueue('proactive') private readonly proactiveQueue: Bull.Queue,
  ) {}

  async classify(user: AuthUser, text: string): Promise<CaptureProposal> {
    const today = new Date().toISOString().split('T')[0];

    // Fetch user's active goal titles for context
    const { data: goals } = await this.supabase.admin
      .from('user_goals')
      .select('title')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .limit(10);

    const goalTitles = (goals ?? []).map((g: { title: string }) => g.title);

    const raw = await this.llm.complete({
      taskType: LlmTaskType.CAPTURE_CLASSIFY,
      systemPrompt: CAPTURE_CLASSIFY_SYSTEM,
      userMessage: buildCaptureClassifyMessage(text, today, goalTitles),
      maxTokens: 600,
    });

    try {
      const cleaned = raw.replace(/```json\n?|\n?```/g, '').trim();
      return JSON.parse(cleaned) as CaptureProposal;
    } catch {
      this.logger.warn(`Capture classify parse failed, raw: ${raw.slice(0, 200)}`);
      // Fallback: treat as task
      return {
        type: 'task',
        confidence: 0.5,
        proposal: { title: text, energy_level: 'medium', priority: 3 },
        clarification_needed: false,
      };
    }
  }

  /**
   * Confirm and act on a capture proposal.
   * - type='agent' + confidence >= 0.8 → auto-queue BullMQ agent run
   * - other types → return skipped (client handles create flow)
   */
  async confirm(
    user: AuthUser,
    proposal: CaptureProposal,
    goalId?: string,
  ): Promise<ConfirmResult> {
    if (proposal.type === 'agent' && proposal.confidence >= 0.8) {
      const task = proposal.proposal.title;

      const agenticTask = await this.agenticService.create({
        user_id: user.id,
        goal_id: goalId,
        task_type: 'generic',
        classification: 'FULL_EXECUTE',
        status: 'pending',
        input_data: { task, source: 'capture' },
      });

      const session = await this.agentState.createSession({
        userId: user.id,
        triggerType: 'manual',
        triggerData: { task, source: 'capture', triggeredAt: new Date().toISOString() },
        agenticTaskId: agenticTask.agentic_task_id,
      });

      await this.agenticService.update(agenticTask.agentic_task_id, { status: 'executing' });

      const jobData: AgentRunJobData = {
        sessionId: session.id,
        userId: user.id,
        task,
        triggeredAt: new Date().toISOString(),
        goalId,
      };

      const job = await this.proactiveQueue.add('agent-run', jobData, {
        attempts: 2,
        backoff: { type: 'fixed', delay: 5000 },
        removeOnComplete: 50,
        removeOnFail: 200,
      });

      this.logger.log(
        `[Capture] auto-queued agent run: session=${session.id} job=${String(job.id)}`,
      );

      return {
        status: 'queued',
        session_id: session.id,
        agentic_task_id: agenticTask.agentic_task_id,
        job_id: String(job.id),
      };
    }

    return {
      status: 'skipped',
      message: `Type "${proposal.type}" requires manual confirmation in the client.`,
    };
  }
}
