/**
 * BehavioralMemoryService
 *
 * Bridges the behavioral_profiles DB table (raw signal data) with Mem0
 * (the agent's long-term memory surface).
 *
 * Converts raw behavioral patterns into 3–5 natural-language facts that
 * the agent can retrieve via memory_recall("schedule", "patterns", etc.).
 *
 * Trigger points:
 *   1. Weekly: after BehavioralSignalService.computeAndPersist() on Sundays
 *   2. Post-session: if ≥ 3 sessions completed since last synthesis
 */
import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { MemoryService } from '../memory/memory.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import {
  buildBehavioralSynthesisMessage,
} from '../llm/prompts/behavioral-synthesis.prompt.js';
import type { BehavioralSynthesisInput } from '../llm/prompts/behavioral-synthesis.prompt.js';

@Injectable()
export class BehavioralMemoryService {
  private readonly logger = new Logger(BehavioralMemoryService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
    private readonly memory: MemoryService,
  ) {}

  /**
   * Main entry point.
   * Fetches behavioral profile + recent analytics, generates natural-language
   * facts via gpt-4o-mini, and stores each fact in Mem0 via MemoryService.
   *
   * Safe to call fire-and-forget. Never throws — errors are logged only.
   */
  async synthesizeAndStore(userId: string): Promise<void> {
    try {
      // Fetch behavioral profile
      const { data: profile } = await this.supabase.admin
        .from('behavioral_profiles')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (!profile) {
        this.logger.debug(`[BehavioralMemory] No profile for user=${userId} — skipping`);
        return;
      }

      const bp = profile as {
        preferred_hours: number[];
        skip_hours: number[];
        skip_days: number[];
        high_energy_viable: boolean;
        avg_completion_day_offset: number;
        habit_streaks: Record<string, number>;
        sample_size: number;
        last_synthesized_at?: string;
      };

      // Fetch last 30 days of analytics (optional enrichment)
      const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().split('T')[0];
      const { data: analytics } = await this.supabase.admin
        .from('daily_analytics')
        .select('date, task_completion_rate, streak_days, growth_score')
        .eq('user_id', userId)
        .gte('date', thirtyDaysAgo)
        .order('date', { ascending: false })
        .limit(30);

      const input: BehavioralSynthesisInput = {
        preferred_hours: bp.preferred_hours ?? [],
        skip_hours: bp.skip_hours ?? [],
        skip_days: bp.skip_days ?? [],
        high_energy_viable: bp.high_energy_viable ?? true,
        avg_completion_day_offset: bp.avg_completion_day_offset ?? 0,
        habit_streaks: bp.habit_streaks ?? {},
        sample_size: bp.sample_size ?? 0,
        analytics: (analytics ?? []) as BehavioralSynthesisInput['analytics'],
      };

      // Generate facts via LLM
      const message = buildBehavioralSynthesisMessage(input);
      const response = await this.llm.complete({
        taskType: LlmTaskType.BEHAVIORAL_SYNTHESIS,
        userMessage: message,
        maxTokens: 300,
      });

      if (!response) {
        this.logger.warn(`[BehavioralMemory] Empty LLM response for user=${userId}`);
        return;
      }

      // Parse one fact per line, store each in Mem0
      const facts = response
        .split('\n')
        .map((f: string) => f.trim())
        .filter((f: string) => f.length > 15 && !f.startsWith('#') && !f.startsWith('-'));

      this.logger.log(
        `[BehavioralMemory] Storing ${facts.length} facts for user=${userId}`,
      );

      for (const fact of facts) {
        await this.memory.extractAndStore({
          userId,
          sourceType: 'behavioral_synthesis',
          content: fact,
        });
      }

      // Update last_synthesized_at
      await this.supabase.admin
        .from('behavioral_profiles')
        .update({ last_synthesized_at: new Date().toISOString() })
        .eq('user_id', userId);

      this.logger.log(
        `[BehavioralMemory] Synthesis complete for user=${userId} — ${facts.length} facts stored`,
      );
    } catch (err) {
      this.logger.warn(
        `[BehavioralMemory] synthesizeAndStore failed for user=${userId}: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Checks whether synthesis should run post-session.
   * Returns true if ≥3 sessions completed since last_synthesized_at.
   */
  async shouldSynthesizePostSession(userId: string): Promise<boolean> {
    const { data: profile } = await this.supabase.admin
      .from('behavioral_profiles')
      .select('last_synthesized_at')
      .eq('user_id', userId)
      .maybeSingle();

    const lastSynth = (profile as { last_synthesized_at?: string } | null)?.last_synthesized_at;
    const since = lastSynth ? new Date(lastSynth).toISOString() : new Date(0).toISOString();

    const { count } = await this.supabase.admin
      .from('agent_sessions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'completed')
      .gt('updated_at', since);

    return (count ?? 0) >= 3;
  }
}
