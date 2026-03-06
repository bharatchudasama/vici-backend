import { Injectable, Logger } from '@nestjs/common';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import {
  PLAYBOOK_GENERATE_SYSTEM,
  buildPlaybookMessage,
} from '../llm/prompts/discovery-query.prompt.js';
import { SupabaseService } from '../supabase/supabase.service.js';
import type { Playbook, TaskIntent } from './interfaces/agentic.interface.js';

@Injectable()
export class PlaybookService {
  private readonly logger = new Logger(PlaybookService.name);

  constructor(
    private readonly llm: LlmRouterService,
    private readonly supabase: SupabaseService,
  ) {}

  /**
   * Find relevant playbooks for this task via pgvector semantic search.
   * Returns top-3 matching playbooks (similarity >= 0.55).
   */
  async findRelevant(intent: TaskIntent, userId: string): Promise<Playbook[]> {
    try {
      const query = `${intent.desired_outcome} ${(intent.required_capabilities ?? []).join(' ')}`;
      const embedding = await this.llm.embed(query);

      const { data, error } = await this.supabase.admin.rpc('match_playbooks', {
        p_user_id: userId,
        p_domain: intent.domain ?? 'general',
        query_embedding: JSON.stringify(embedding),
        match_count: 3,
        threshold: 0.55,
      });

      if (error || !data) return [];

      return (data as unknown[]).map((row) => {
        const r = row as {
          id: string;
          domain: string;
          task_pattern: string;
          tool_sequence: string[];
          steps_json: Record<string, unknown>[];
          success_rate: number;
          uses: number;
          similarity: number;
        };
        return {
          id: r.id,
          domain: r.domain,
          task_pattern: r.task_pattern,
          tool_sequence: r.tool_sequence,
          steps_json: r.steps_json,
          success_rate: r.success_rate,
          uses: r.uses,
          similarity: r.similarity,
        };
      });
    } catch (err) {
      this.logger.warn(
        `[Playbook] findRelevant failed: ${(err as Error).message}`,
      );
      return [];
    }
  }

  /**
   * Record a winning tool sequence as a playbook after successful task completion.
   * Fire-and-forget: never throws.
   */
  recordWin(
    intent: TaskIntent,
    toolsUsed: string[],
    sessionId: string,
    userId: string,
  ): void {
    void this.generateAndSave(intent, toolsUsed, sessionId, userId);
  }

  private async generateAndSave(
    intent: TaskIntent,
    toolsUsed: string[],
    sessionId: string,
    userId: string,
  ): Promise<void> {
    try {
      // Generate structured playbook via LLM
      const raw = await this.llm.complete({
        taskType: LlmTaskType.PLAYBOOK_GENERATE,
        systemPrompt: PLAYBOOK_GENERATE_SYSTEM,
        userMessage: buildPlaybookMessage(intent.desired_outcome, toolsUsed),
        maxTokens: 512,
      });

      let parsed: {
        task_pattern?: string;
        domain?: string;
        tool_sequence?: string[];
        steps?: Record<string, unknown>[];
      };

      try {
        const json = this.extractJson(raw);
        parsed = JSON.parse(json) as typeof parsed;
      } catch {
        parsed = {
          task_pattern: intent.desired_outcome.slice(0, 60),
          domain: intent.domain ?? 'general',
          tool_sequence: toolsUsed,
          steps: toolsUsed.map((t, i) => ({
            step: i + 1,
            tool: t,
            purpose: '',
          })),
        };
      }

      // Embed the task pattern for future semantic search
      const query = `${parsed.task_pattern ?? intent.desired_outcome} ${toolsUsed.join(' ')}`;
      const embedding = await this.llm.embed(query);

      await this.supabase.admin.rpc('upsert_playbook', {
        p_user_id: userId,
        p_domain: parsed.domain ?? intent.domain ?? 'general',
        p_task_pattern:
          parsed.task_pattern ?? intent.desired_outcome.slice(0, 100),
        p_task_embedding: JSON.stringify(embedding),
        p_tool_sequence: parsed.tool_sequence ?? toolsUsed,
        p_steps_json: parsed.steps ?? [],
        p_session_id: sessionId,
      });

      this.logger.debug(
        `[Playbook] saved playbook for "${(parsed.task_pattern ?? '').slice(0, 60)}"`,
      );
    } catch (err) {
      this.logger.warn(
        `[Playbook] generateAndSave failed: ${(err as Error).message}`,
      );
    }
  }

  private extractJson(raw: string): string {
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced) return fenced[1].trim();
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start !== -1 && end !== -1) return raw.slice(start, end + 1);
    return raw.trim();
  }
}
