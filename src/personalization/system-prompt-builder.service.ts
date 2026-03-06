import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { MemoryService } from '../memory/memory.service.js';
import type {
  BuildSystemPromptOptions,
  UserProfileRow,
  UserSkillLevelRow,
} from './interfaces/personalization.interface.js';

/**
 * SystemPromptBuilderService
 *
 * Assembles a rich, user-specific system prompt by combining:
 *   1. DB user profile   (authoritative — always wins over memory)
 *   2. Active goal context
 *   3. Mem0 memory facts (filtered through local shadow store)
 *
 * Conflict resolution rule:
 *   DB profile values are injected BEFORE memory facts and explicitly
 *   labelled as authoritative so the LLM gives them priority.
 *
 * Usage:
 *   const systemPrompt = await this.promptBuilder.buildSystemPrompt({
 *     userId, goalId, baseSystemPrompt: MY_FEATURE_SYSTEM_PROMPT,
 *   });
 *   await this.llm.complete({ taskType, systemPrompt, userMessage });
 */
@Injectable()
export class SystemPromptBuilderService {
  private readonly logger = new Logger(SystemPromptBuilderService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly memory: MemoryService,
  ) {}

  async buildSystemPrompt(options: BuildSystemPromptOptions): Promise<string> {
    const { userId, goalId, baseSystemPrompt } = options;

    // ── Fetch all context sources in parallel ────────────────────────────────
    const [profileResult, skillLevelsResult, goalResult, memoryResult] =
      await Promise.allSettled([
        this.fetchProfile(userId),
        this.fetchSkillLevels(userId),
        goalId ? this.fetchGoalContext(userId, goalId) : Promise.resolve(''),
        this.memory.retrieveForContext(userId, { goalId, limit: 15 }),
      ]);

    const profileStr =
      profileResult.status === 'fulfilled' && profileResult.value
        ? this.formatProfile(
            profileResult.value,
            skillLevelsResult.status === 'fulfilled'
              ? skillLevelsResult.value
              : [],
          )
        : '';

    const goalStr = goalResult.status === 'fulfilled' ? goalResult.value : '';

    const memFacts =
      memoryResult.status === 'fulfilled' ? memoryResult.value : [];

    if (profileResult.status === 'rejected') {
      this.logger.warn(`Profile fetch failed: ${String(profileResult.reason)}`);
    }

    const contextBlock = this.assembleContextBlock(
      profileStr,
      goalStr,
      memFacts,
    );

    if (!contextBlock) return baseSystemPrompt;

    return `${baseSystemPrompt}\n\n---\n${contextBlock}`;
  }

  // ── Private helpers ──────────────────────────────────────────────────────

  private async fetchSkillLevels(userId: string): Promise<UserSkillLevelRow[]> {
    const { data, error } = await this.supabase.admin
      .from('user_skill_levels')
      .select('domain, subdomain, skill_level')
      .eq('user_id', userId)
      .order('domain')
      .order('subdomain');

    if (error) {
      this.logger.warn(`fetchSkillLevels failed: ${error.message}`);
      return [];
    }

    return (data ?? []) as UserSkillLevelRow[];
  }

  private async fetchProfile(userId: string): Promise<UserProfileRow | null> {
    const { data, error } = await this.supabase.admin
      .from('user_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      this.logger.warn(`fetchProfile failed: ${error.message}`);
      return null;
    }

    return data as UserProfileRow | null;
  }

  private async fetchGoalContext(
    userId: string,
    goalId: string,
  ): Promise<string> {
    const { data, error } = await this.supabase.admin
      .from('user_goals')
      .select('title, domain, subdomain, target_date')
      .eq('id', goalId)
      .eq('user_id', userId)
      .maybeSingle();

    if (error || !data) return '';

    const g = data as {
      title: string;
      domain: string;
      subdomain: string | null;
      target_date: string;
    };

    return `ACTIVE GOAL: "${g.title}" (${g.domain}${g.subdomain ? ` / ${g.subdomain}` : ''}) — deadline ${g.target_date}`;
  }

  private formatProfile(
    profile: UserProfileRow,
    skillLevels: UserSkillLevelRow[],
  ): string {
    const lines: string[] = [
      'USER PROFILE (authoritative — these facts override any conflicting memory):',
    ];

    if (profile.domain) {
      lines.push(
        `- Primary domain: ${profile.domain}${profile.subdomain ? ` / ${profile.subdomain}` : ''}`,
      );
    }

    if (skillLevels.length > 0) {
      lines.push('- Skill levels by domain:');
      for (const s of skillLevels) {
        const label = s.subdomain
          ? `  ${s.domain} / ${s.subdomain}`
          : `  ${s.domain}`;
        lines.push(`${label}: ${s.skill_level}/100`);
      }
    }

    if (profile.background && profile.background.length > 0) {
      lines.push(`- Background: ${profile.background.join(', ')}`);
    }

    const ls = profile.learning_style;
    if (ls && Object.keys(ls).length > 0) {
      lines.push(`- Learning style: ${JSON.stringify(ls)}`);
    }

    const ep = profile.energy_patterns;
    if (ep && Object.keys(ep).length > 0) {
      lines.push(`- Energy patterns: ${JSON.stringify(ep)}`);
    }

    return lines.join('\n');
  }

  private assembleContextBlock(
    profileStr: string,
    goalStr: string,
    memFacts: string[],
  ): string {
    const parts: string[] = [];

    if (profileStr) parts.push(profileStr);
    if (goalStr) parts.push(goalStr);
    if (memFacts.length > 0) {
      parts.push(
        `USER MEMORY CONTEXT:\n${memFacts.map((f) => `- ${f}`).join('\n')}`,
      );
    }

    return parts.join('\n\n');
  }
}
