import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import {
  SKILL_LEVEL_EVAL_SYSTEM,
  buildSkillLevelEvalUserMessage,
} from '../llm/prompts/skill-level.prompt.js';
import type {
  ActivityCacheMatch,
  SkillLevelEvalResult,
} from './interfaces/personalization.interface.js';

/** Cosine similarity threshold for semantic cache hits (0–1). */
const SIMILARITY_THRESHOLD = 0.76;

/**
 * SkillTrackerService
 *
 * Milestone completion → domain/subdomain skill level update pipeline:
 *
 *   1. Embed the milestone title with text-embedding-3-small (1536 dims)
 *   2. Query activity_level_cache via match_activities() Postgres function
 *      — returns any entry with cosine similarity > 0.85
 *      "Run 5k", "Run 5 kilometers", "Run 3 miles" all hit the same entry
 *   3. Cache hit  → use stored level_jump_value directly
 *   4. Cache miss → call SKILL_LEVEL_EVAL LLM (Tier 1, gpt-4o-mini),
 *                   INSERT new row with jump + embedding for future lookups
 *   5. Apply atomic clamped upsert via increment_domain_skill_level()
 *
 * Always called fire-and-forget from GoalsController.
 * Embedding failure degrades gracefully to LLM eval only (no cache write).
 */
@Injectable()
export class SkillTrackerService {
  private readonly logger = new Logger(SkillTrackerService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
  ) {}

  /**
   * @param userId         — user who completed the milestone
   * @param milestoneTitle — title used for embedding + LLM eval
   * @param domain         — GoalDomain of the parent goal (e.g. 'ENGINEERING')
   * @param subdomain      — subdomain of the parent goal, or '' for domain-level
   */
  async onMilestoneCompleted(
    userId: string,
    milestoneTitle: string,
    domain: string,
    subdomain: string,
  ): Promise<void> {
    // ── 1. Resolve jump ───────────────────────────────────────────────────
    // First milestone in a new subdomain gets a flat 10-12 point boost —
    // representing "entered the bottom percentile of human performers"
    // in that domain/subdomain. Subsequent milestones use the semantic cache.
    const isFirstInSubdomain = await this.isFirstMilestoneInSubdomain(
      userId,
      domain,
      subdomain,
    );
    const jump = isFirstInSubdomain
      ? this.firstMilestoneJump()
      : await this.resolveJump(milestoneTitle);

    if (isFirstInSubdomain) {
      this.logger.log(
        `First milestone in [${domain}/${subdomain}] for user ${userId} — applying entry boost: +${jump}`,
      );
    }

    // ── 2. Atomic upsert into user_skill_levels (0–100 clamped) ──────────
    const { error } = await this.supabase.admin.rpc(
      'increment_domain_skill_level',
      {
        p_user_id: userId,
        p_domain: domain,
        p_subdomain: subdomain,
        p_jump: jump,
      },
    );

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

  /**
   * Returns true if the user has no existing skill level row for this
   * domain/subdomain — i.e. this is their very first milestone in it.
   */
  private async isFirstMilestoneInSubdomain(
    userId: string,
    domain: string,
    subdomain: string,
  ): Promise<boolean> {
    const { data } = await this.supabase.admin
      .from('user_skill_levels')
      .select('skill_level')
      .eq('user_id', userId)
      .eq('domain', domain)
      .eq('subdomain', subdomain)
      .maybeSingle();

    return data === null;
  }

  /**
   * Returns a random integer between 10 and 12 (inclusive).
   * Used only for the first milestone in a new subdomain —
   * represents "entered the bottom percentile of human performers".
   */
  private firstMilestoneJump(): number {
    const jump = Math.floor(Math.random() * 3) + 10; // 10, 11, or 12
    this.logger.debug(`First-milestone boost: jump=${jump}`);
    return jump;
  }

  private async resolveJump(milestoneTitle: string): Promise<number> {
    // ── Step 1: generate embedding ────────────────────────────────────────
    let embedding: number[] | null = null;
    try {
      embedding = await this.llm.embed(milestoneTitle);
    } catch (err) {
      this.logger.warn(
        `Embedding generation failed for "${milestoneTitle}", skipping semantic cache: ${String(err)}`,
      );
    }

    // ── Step 2: semantic similarity search ───────────────────────────────
    if (embedding !== null) {
      const hit = await this.semanticCacheLookup(embedding);
      if (hit) {
        this.logger.debug(
          `Semantic cache HIT: "${milestoneTitle}" → matched "${hit.activity_name_normalized}" ` +
            `(similarity: ${hit.similarity.toFixed(3)}, jump: ${hit.level_jump_value})`,
        );
        return hit.level_jump_value;
      }
    }

    // ── Step 3: cache miss — evaluate with LLM and store ─────────────────
    const normalized = milestoneTitle.toLowerCase().trim();
    return this.evaluateAndCache(normalized, milestoneTitle, embedding);
  }

  /**
   * Calls the match_activities() Postgres function.
   * Returns the best match above SIMILARITY_THRESHOLD, or null on miss/error.
   */
  private async semanticCacheLookup(
    embedding: number[],
  ): Promise<ActivityCacheMatch | null> {
    try {
      // pgvector expects the vector as a bracketed string: '[0.1,0.2,...]'
      const embeddingStr = `[${embedding.join(',')}]`;

      const { data, error } = await this.supabase.admin.rpc(
        'match_activities',
        {
          query_embedding: embeddingStr,
          similarity_threshold: SIMILARITY_THRESHOLD,
          match_count: 1,
        },
      );

      if (error) {
        this.logger.warn(`match_activities RPC error: ${error.message}`);
        return null;
      }

      const results = (data ?? []) as ActivityCacheMatch[];
      return results.length > 0 ? results[0] : null;
    } catch (err) {
      this.logger.warn(`semanticCacheLookup threw: ${String(err)}`);
      return null;
    }
  }

  /**
   * LLM evaluates the milestone complexity → returns jump (1–10).
   * Inserts the result + embedding into activity_level_cache for future hits.
   * Embedding may be null if the embed call failed; the row is still inserted
   * so at least exact-normalized matches can benefit from the stored jump.
   */
  private async evaluateAndCache(
    normalized: string,
    originalTitle: string,
    embedding: number[] | null,
  ): Promise<number> {
    let jump = 3; // safe fallback

    try {
      const raw = await this.llm.complete({
        taskType: LlmTaskType.SKILL_LEVEL_EVAL,
        systemPrompt: SKILL_LEVEL_EVAL_SYSTEM,
        userMessage: buildSkillLevelEvalUserMessage(originalTitle),
        maxTokens: 64,
      });

      const jsonStr = raw
        .replace(/```json?\n?/g, '')
        .replace(/```/g, '')
        .trim();
      const parsed = JSON.parse(jsonStr) as SkillLevelEvalResult;
      jump = Math.min(10, Math.max(1, Math.round(parsed.level_jump)));
      this.logger.debug(`SKILL_LEVEL_EVAL: "${originalTitle}" → jump=${jump}`);
    } catch (err) {
      this.logger.warn(
        `SKILL_LEVEL_EVAL parse failed, defaulting jump=3. Error: ${String(err)}`,
      );
    }

    // Build cache row — include embedding only when available
    const cacheRow: Record<string, unknown> = {
      activity_name_normalized: normalized,
      level_jump_value: jump,
    };

    if (embedding !== null) {
      // pgvector insert format: '[dim0,dim1,...]'
      cacheRow['embedding'] = `[${embedding.join(',')}]`;
    }

    const { error: cacheErr } = await this.supabase.admin
      .from('activity_level_cache')
      .upsert(cacheRow, { onConflict: 'activity_name_normalized' });

    if (cacheErr) {
      this.logger.warn(
        `activity_level_cache upsert failed: ${cacheErr.message}`,
      );
    }

    return jump;
  }
}
