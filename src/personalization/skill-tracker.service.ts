import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import {
  SKILL_LEVEL_EVAL_SYSTEM,
  buildSkillLevelEvalUserMessage,
} from '../llm/prompts/skill-level.prompt.js';
import type {
  ActivityLevelCacheRow,
  SkillLevelEvalResult,
} from './interfaces/personalization.interface.js';

/**
 * SkillTrackerService
 *
 * Handles milestone completion → skill level update pipeline:
 *   1. Normalize milestone title (lowercase + trim)
 *   2. Check activity_level_cache for existing jump value (O(1) lookup)
 *   3. If cache miss: call SKILL_LEVEL_EVAL LLM (Tier 1, gpt-4o-mini), cache result
 *   4. Apply atomic clamped increment to user_profiles.skill_level via
 *      increment_skill_level() Postgres function (no read-modify-write race)
 *
 * Always called fire-and-forget from GoalsController — failures are logged
 * but never surface to the client.
 */
@Injectable()
export class SkillTrackerService {
  private readonly logger = new Logger(SkillTrackerService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
  ) {}

  /**
   * @param userId       - the user who completed the milestone
   * @param milestoneTitle - used for LLM evaluation + cache key
   * @param domain       - GoalDomain of the parent goal (e.g. 'ENGINEERING')
   * @param subdomain    - subdomain of the parent goal (e.g. 'full-stack web development'), or ''
   */
  async onMilestoneCompleted(
    userId: string,
    milestoneTitle: string,
    domain: string,
    subdomain: string,
  ): Promise<void> {
    const normalized = milestoneTitle.toLowerCase().trim();

    // ── 1. Cache lookup ───────────────────────────────────────────────────
    const jump = await this.resolveJump(normalized, milestoneTitle);

    // ── 2. Atomic upsert into domain/subdomain skill level (0–100 clamped) ─
    const { error } = await this.supabase.admin.rpc('increment_domain_skill_level', {
      p_user_id:   userId,
      p_domain:    domain,
      p_subdomain: subdomain,
      p_jump:      jump,
    });

    if (error) {
      this.logger.error(
        `increment_domain_skill_level failed for user ${userId} [${domain}/${subdomain}]: ${error.message}`,
      );
    } else {
      this.logger.log(
        `skill_level[${domain}/${subdomain}] +${jump} for user ${userId} (milestone: "${milestoneTitle}")`,
      );
    }
  }

  // ── Private helpers ──────────────────────────────────────────────────────

  private async resolveJump(normalized: string, originalTitle: string): Promise<number> {
    // Check cache first
    const { data } = await this.supabase.admin
      .from('activity_level_cache')
      .select('level_jump_value')
      .eq('activity_name_normalized', normalized)
      .maybeSingle();

    if (data) {
      const cached = data as Pick<ActivityLevelCacheRow, 'level_jump_value'>;
      this.logger.debug(`Cache hit for "${normalized}": jump=${cached.level_jump_value}`);
      return cached.level_jump_value;
    }

    // Cache miss — evaluate via LLM
    return this.evaluateAndCache(normalized, originalTitle);
  }

  private async evaluateAndCache(normalized: string, originalTitle: string): Promise<number> {
    let jump = 3; // safe default if LLM call or parse fails

    try {
      const raw = await this.llm.complete({
        taskType: LlmTaskType.SKILL_LEVEL_EVAL,
        systemPrompt: SKILL_LEVEL_EVAL_SYSTEM,
        userMessage: buildSkillLevelEvalUserMessage(originalTitle),
        maxTokens: 64,
      });

      const jsonStr = raw.replace(/```json?\n?/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(jsonStr) as SkillLevelEvalResult;
      jump = Math.min(10, Math.max(1, Math.round(parsed.level_jump)));
      this.logger.debug(`SKILL_LEVEL_EVAL: "${originalTitle}" → jump=${jump}`);
    } catch (err) {
      this.logger.warn(
        `SKILL_LEVEL_EVAL parse failed, defaulting jump=3. Error: ${String(err)}`,
      );
    }

    // Upsert into cache — ignore errors (next miss will re-evaluate)
    const { error: cacheErr } = await this.supabase.admin
      .from('activity_level_cache')
      .upsert(
        { activity_name_normalized: normalized, level_jump_value: jump },
        { onConflict: 'activity_name_normalized' },
      );

    if (cacheErr) {
      this.logger.warn(`activity_level_cache upsert failed: ${cacheErr.message}`);
    }

    return jump;
  }
}
