import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import {
  TAG_EXTRACTION_SYSTEM,
  buildTagExtractionUserMessage,
} from './prompts/tag-extraction.prompt.js';
import type {
  MatchProfileUpsert,
  TopSkillDomain,
} from './interfaces/match-profile.interface.js';

interface GoalRow {
  id: string;
  title: string;
  domain: string;
  subdomain: string | null;
  status: string;
  target_date: string;
}

interface PhaseRow {
  title: string;
  status: string;
}

interface MilestoneRow {
  title: string;
  completed: boolean;
}

interface SkillRow {
  domain: string;
  subdomain: string;
  skill_level: number;
}

interface PublicProfileRow {
  profile_document: Record<string, unknown>;
}

/**
 * MatchProfileBuilderService
 *
 * Builds and maintains the match_profiles row for a user.
 * Called fire-and-forget on:
 *   - Goal creation → rebuild needs_embedding
 *   - Phase transition → rebuild needs_embedding
 *   - Milestone completed → rebuild expertise_embedding + update count
 *   - Goal completed → full rebuild (domain moves to completed_goal_domains)
 *
 * Two embeddings per user:
 *   expertise_embedding: what I've done (completed goals + milestones + skills)
 *   needs_embedding:     what I need help with now (active goal + current phase + current milestones)
 *
 * Matching = seeker.needs_embedding cosine-similar to candidate.expertise_embedding.
 */
@Injectable()
export class MatchProfileBuilderService {
  private readonly logger = new Logger(MatchProfileBuilderService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
  ) {}

  /**
   * Full profile rebuild for a user.
   * Safe to call multiple times — always upserts.
   */
  async rebuildProfile(userId: string): Promise<void> {
    try {
      // ── 1. Fetch all data in parallel ───────────────────────────────────
      const [
        publicProfileResult,
        allGoalsResult,
        skillsResult,
        existingProfileResult,
      ] = await Promise.allSettled([
        this.supabase.admin
          .from('public_profiles')
          .select('profile_document')
          .eq('user_id', userId)
          .maybeSingle(),

        this.supabase.admin
          .from('user_goals')
          .select('id, title, domain, subdomain, status, target_date')
          .eq('user_id', userId)
          .in('status', ['active', 'completed']),

        this.supabase.admin
          .from('user_skill_levels')
          .select('domain, subdomain, skill_level')
          .eq('user_id', userId)
          .order('skill_level', { ascending: false })
          .limit(10),

        this.supabase.admin
          .from('match_profiles')
          .select('expertise_text, needs_text')
          .eq('user_id', userId)
          .maybeSingle(),
      ]);

      const bio = this.extractBio(publicProfileResult);
      const allGoals = this.extractData<GoalRow[]>(allGoalsResult, []);
      const skills = this.extractData<SkillRow[]>(skillsResult, []);
      const existingProfile = this.extractData<{
        expertise_text: string | null;
        needs_text: string | null;
      } | null>(existingProfileResult, null);

      // ── 2. Separate active vs completed goals ───────────────────────────
      const activeGoals = allGoals.filter((g) => g.status === 'active');
      const completedGoals = allGoals.filter((g) => g.status === 'completed');
      const activeGoal = activeGoals[0] ?? null;

      // ── 3. Fetch phases + milestones for active goal ─────────────────────
      let currentPhaseTitle: string | null = null;
      let currentMilestoneTitles: string[] = [];

      if (activeGoal) {
        const { data: phases } = await this.supabase.admin
          .from('goal_phases')
          .select('title, status, milestones(title, completed)')
          .eq('goal_id', activeGoal.id)
          .eq('user_id', userId)
          .order('phase_number', { ascending: true });

        if (phases && phases.length > 0) {
          const activePhase =
            (phases as Array<PhaseRow & { milestones: MilestoneRow[] }>).find(
              (p) => p.status === 'active',
            ) ??
            (phases as Array<PhaseRow & { milestones: MilestoneRow[] }>)[0];

          if (activePhase) {
            currentPhaseTitle = activePhase.title;
            currentMilestoneTitles = (activePhase.milestones ?? [])
              .filter((m) => !m.completed)
              .slice(0, 5)
              .map((m) => m.title);
          }
        }
      }

      // ── 4. Fetch completed milestones for expertise ──────────────────────
      let completedMilestoneTitles: string[] = [];
      let completedMilestoneCount = 0;

      const { data: completedMilestones } = await this.supabase.admin
        .from('milestones')
        .select('title')
        .eq('user_id', userId)
        .eq('completed', true)
        .order('completed_at', { ascending: false })
        .limit(20);

      if (completedMilestones) {
        completedMilestoneTitles = completedMilestones.map(
          (m: { title: string }) => m.title,
        );
        completedMilestoneCount = completedMilestones.length;
      }

      // ── 5. Build text representations ───────────────────────────────────
      const expertiseText = this.buildExpertiseText(
        bio,
        completedGoals,
        completedMilestoneTitles,
        skills,
      );

      const needsText = activeGoal
        ? this.buildNeedsText(
            bio,
            activeGoal,
            currentPhaseTitle,
            currentMilestoneTitles,
          )
        : null;

      // ── 6. Only regenerate embeddings if source text changed ─────────────
      const prevExpertise = existingProfile?.expertise_text ?? null;
      const prevNeeds = existingProfile?.needs_text ?? null;

      const needsExpertiseEmbed = expertiseText !== prevExpertise;
      const needsNeedsEmbed = needsText !== prevNeeds;

      const [
        expertiseEmbedResult,
        needsEmbedResult,
        expertiseTagsResult,
        needsTagsResult,
      ] = await Promise.allSettled([
        needsExpertiseEmbed && expertiseText
          ? this.llm.embed(expertiseText)
          : Promise.resolve(null),
        needsNeedsEmbed && needsText
          ? this.llm.embed(needsText)
          : Promise.resolve(null),
        expertiseText ? this.extractTags(expertiseText) : Promise.resolve([]),
        needsText ? this.extractTags(needsText) : Promise.resolve([]),
      ]);

      const expertiseEmbedding = this.extractData<number[] | null>(
        expertiseEmbedResult,
        null,
      );
      const needsEmbedding = this.extractData<number[] | null>(
        needsEmbedResult,
        null,
      );
      const experienceTags = this.extractData<string[]>(
        expertiseTagsResult,
        [],
      );
      const targetTags = this.extractData<string[]>(needsTagsResult, []);

      // ── 7. Build top_skill_domains (top 5) ──────────────────────────────
      const topSkillDomains: TopSkillDomain[] = skills.slice(0, 5).map((s) => ({
        domain: s.domain,
        subdomain: s.subdomain,
        level: s.skill_level,
      }));

      // ── 8. Build all unique domains ──────────────────────────────────────
      const domainSet = new Set<string>();
      for (const g of allGoals) domainSet.add(g.domain);
      const domains = Array.from(domainSet);

      const completedGoalDomains = completedGoals.map((g) => g.domain);

      // ── 9. Upsert match_profiles ─────────────────────────────────────────
      const upsertData: MatchProfileUpsert = {
        user_id: userId,
        domains,
        completed_goal_domains: completedGoalDomains,
        completed_milestone_count: completedMilestoneCount,
        active_goal_domain: activeGoal?.domain ?? null,
        current_phase_title: currentPhaseTitle,
        expertise_text: expertiseText,
        needs_text: needsText,
        expertise_embedding: expertiseEmbedding
          ? `[${expertiseEmbedding.join(',')}]`
          : null,
        needs_embedding: needsEmbedding
          ? `[${needsEmbedding.join(',')}]`
          : null,
        top_skill_domains: topSkillDomains,
        target_tags: targetTags,
        experience_tags: experienceTags,
        last_active_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const { error } = await this.supabase.admin
        .from('match_profiles')
        .upsert(upsertData, { onConflict: 'user_id' });

      if (error) {
        this.logger.error(
          `match_profiles upsert failed for user ${userId}: ${error.message}`,
        );
      } else {
        this.logger.log(
          `match_profiles rebuilt for user ${userId} — ` +
            `expertise_text_len=${expertiseText?.length ?? 0}, ` +
            `needs_text_len=${needsText?.length ?? 0}, ` +
            `experience_tags=${experienceTags.length}, target_tags=${targetTags.length}`,
        );
      }
    } catch (err) {
      this.logger.error(
        `rebuildProfile failed for user ${userId}: ${String(err)}`,
      );
    }
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private buildExpertiseText(
    bio: string,
    completedGoals: GoalRow[],
    completedMilestoneTitles: string[],
    skills: SkillRow[],
  ): string {
    const parts: string[] = [];

    if (bio) parts.push(bio);

    if (completedGoals.length > 0) {
      const goalStrs = completedGoals
        .map(
          (g) =>
            `"${g.title}" (${g.domain}${g.subdomain ? ` / ${g.subdomain}` : ''})`,
        )
        .join(', ');
      parts.push(`Completed goals: ${goalStrs}.`);
    }

    if (completedMilestoneTitles.length > 0) {
      parts.push(
        `Completed milestones: ${completedMilestoneTitles.join(', ')}.`,
      );
    }

    if (skills.length > 0) {
      const skillStrs = skills
        .slice(0, 5)
        .map((s) => `${s.subdomain || s.domain} ${s.skill_level}/100`)
        .join(', ');
      parts.push(`Skills: ${skillStrs}.`);
    }

    return parts.join(' ');
  }

  private buildNeedsText(
    bio: string,
    activeGoal: GoalRow,
    currentPhaseTitle: string | null,
    currentMilestoneTitles: string[],
  ): string {
    const parts: string[] = [];

    parts.push(
      `Currently working on: ${activeGoal.title}. Domain: ${activeGoal.domain}${activeGoal.subdomain ? ` / ${activeGoal.subdomain}` : ''}. Target: ${activeGoal.target_date}.`,
    );

    if (currentPhaseTitle) {
      parts.push(`Current phase: ${currentPhaseTitle}.`);
    }

    if (currentMilestoneTitles.length > 0) {
      parts.push(`Needs to: ${currentMilestoneTitles.join(', ')}.`);
    }

    if (bio) parts.push(`Background: ${bio}`);

    return parts.join(' ');
  }

  private async extractTags(text: string): Promise<string[]> {
    try {
      const raw = await this.llm.complete({
        taskType: LlmTaskType.TAG_EXTRACTION,
        systemPrompt: TAG_EXTRACTION_SYSTEM,
        userMessage: buildTagExtractionUserMessage(text),
        maxTokens: 256,
      });

      const cleaned = raw
        .replace(/```json?\n?/g, '')
        .replace(/```/g, '')
        .trim();
      const tags = JSON.parse(cleaned) as string[];
      return Array.isArray(tags) ? tags.slice(0, 15) : [];
    } catch (err) {
      this.logger.warn(`Tag extraction failed: ${String(err)}`);
      return [];
    }
  }

  private extractBio(
    result: PromiseSettledResult<{
      data: PublicProfileRow | null;
      error: unknown;
    }>,
  ): string {
    if (result.status !== 'fulfilled') return '';
    const data = result.value?.data;
    if (!data) return '';
    const doc = data.profile_document;
    return (doc['bio'] as string) ?? (doc['about'] as string) ?? '';
  }

  private extractData<T>(
    result: PromiseSettledResult<unknown>,
    fallback: T,
  ): T {
    if (result.status !== 'fulfilled') return fallback;
    const value = result.value as { data?: unknown } | null | undefined;
    if (value && typeof value === 'object' && 'data' in value) {
      return (value.data ?? fallback) as T;
    }
    return (value ?? fallback) as T;
  }
}
