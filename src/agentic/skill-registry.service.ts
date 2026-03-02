import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { SandboxService } from './sandbox.service.js';
import type { SkillMatch, SkillMetaData } from './interfaces/agentic.interface.js';

interface SeedSkillInput {
  skill_name: string;
  description: string;
  content: string;
  /** Example task titles/phrases that map to this skill — used to enrich the embedding. */
  example_queries?: string[];
  meta_data?: SkillMetaData;
}

interface SkillRegistryRow {
  id: string;
  skill_name: string;
  description: string;
  content: string;
  quality_score: number;
  similarity: number;
  final_score: number;
  meta_data: SkillMetaData;
}

/**
 * SkillRegistryService — manages skill discovery, semantic search,
 * and quality tracking for the agentic execution engine.
 *
 * Architecture: all LLM calls go through LlmRouterService. No direct SDK imports.
 */
@Injectable()
export class SkillRegistryService {
  private readonly logger = new Logger(SkillRegistryService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
    private readonly sandbox: SandboxService,
  ) {}

  /**
   * Find relevant skills using quality-weighted semantic search (pgvector HNSW).
   *
   * Query strategy: use task title only (not description) to avoid diluting the
   * embedding with specific technical context (e.g. "flash attention") that doesn't
   * appear in generic skill descriptions. Falls back to Lambda discovery when local
   * scores are low.
   */
  async findRelevantSkills(
    taskTitle: string,
    _taskDescription: string,
    limit = 5,
  ): Promise<SkillMatch[]> {
    try {
      // Use task title only — prevents specific technical terms from lowering similarity
      const embedding = await this.llm.embed(taskTitle);

      const { data, error } = await this.supabase.admin.rpc('match_skills', {
        query_embedding: embedding,
        match_count: limit,
        match_threshold: 0.3,
      });

      if (error) {
        this.logger.error('Skill search failed', error);
        return [];
      }

      const rows = (data ?? []) as SkillRegistryRow[];
      const bestScore = rows[0]?.final_score ?? 0;

      this.logger.log(
        `Found ${rows.length} skills for: ${taskTitle.slice(0, 50)} (best=${bestScore.toFixed(3)})`,
      );

      // If local DB has no good match, try discovery Lambda as fallback
      if (bestScore < 0.45 && rows.length < limit) {
        const discovered = await this.discoverAndCacheSkills(taskTitle, limit);
        if (discovered.length > 0) {
          // Merge discovered with local results, deduplicate by skill_name
          const existingNames = new Set(rows.map((r) => r.skill_name));
          for (const d of discovered) {
            if (!existingNames.has(d.skill_name)) {
              rows.push(d as unknown as SkillRegistryRow);
            }
          }
        }
      }

      return rows as SkillMatch[];
    } catch (err) {
      this.logger.error('findRelevantSkills failed', err);
      return [];
    }
  }

  /**
   * Discover skills via Lambda fallback, save them to the registry, and return matches.
   * Fire-and-forget safe if caller ignores the result.
   */
  private async discoverAndCacheSkills(
    query: string,
    limit: number,
  ): Promise<SkillMatch[]> {
    try {
      const discovery = await this.sandbox.findSkills(query);

      if (!discovery.results || discovery.results.length === 0) {
        return [];
      }

      const saved: SkillMatch[] = [];

      for (const result of discovery.results.slice(0, 3)) {
        // Fetch full skill content from the repo
        const content = await this.sandbox.fetchSkill(result.repo, 'SKILL.md');
        if (!content) continue;

        if (!this.auditSkillContent(content)) {
          this.logger.warn(`Discovered skill failed audit: ${result.skill}`);
          continue;
        }

        await this.saveDiscoveredSkill(
          result.skill,
          result.description,
          content,
          result.repo,
        );

        // Re-query to get the freshly inserted skill with proper score
        const embedding = await this.llm.embed(query);
        const { data } = await this.supabase.admin.rpc('match_skills', {
          query_embedding: embedding,
          match_count: limit,
          match_threshold: 0.3,
        });

        if (data) {
          return (data as SkillRegistryRow[]) as SkillMatch[];
        }
      }

      return saved;
    } catch (err) {
      this.logger.warn('Skill discovery fallback failed', err);
      return [];
    }
  }

  /**
   * Update skill quality metrics after execution.
   * success=true → increments both times_used and times_succeeded.
   * success=false → increments times_used only.
   */
  async updateSkillQuality(
    skillNames: string[],
    success: boolean,
  ): Promise<void> {
    try {
      for (const skillName of skillNames) {
        if (success) {
          await this.supabase.admin.rpc('increment_skill_success', {
            p_skill_name: skillName,
          });
        } else {
          await this.supabase.admin.rpc('increment_skill_used', {
            p_skill_name: skillName,
          });
        }
      }
      // Deactivate consistently underperforming skills
      await this.supabase.admin.rpc('deactivate_low_quality_skills');
    } catch (err) {
      this.logger.error('Failed to update skill quality', err);
    }
  }

  /**
   * Seed built-in skills into the registry.
   * forceReseed=true deletes existing built-in skills first and re-embeds with
   * richer text (skill_name + description + example_queries) so that real task
   * titles match correctly via pgvector similarity.
   */
  async seedBuiltInSkills(
    skillsData: SeedSkillInput[],
    forceReseed = false,
  ): Promise<void> {
    this.logger.log(
      `Seeding ${skillsData.length} built-in skills (forceReseed=${forceReseed})...`,
    );

    if (forceReseed) {
      // Delete all built-in skills so embeddings are regenerated
      await this.supabase.admin
        .from('skill_registry')
        .delete()
        .eq('source', 'built-in');
      this.logger.log('Deleted existing built-in skills for re-seed');
    }

    for (const skill of skillsData) {
      try {
        // Build a rich embedding text that includes example task phrasings.
        // This ensures that real task titles like "Research papers on X" will
        // match "research-academic-papers" even when the task has specific context.
        const embeddingParts = [
          skill.skill_name,
          skill.description,
        ];
        if (skill.example_queries && skill.example_queries.length > 0) {
          embeddingParts.push(`Example tasks: ${skill.example_queries.join(', ')}`);
        }
        const embeddingText = embeddingParts.join('\n');

        const embedding = await this.llm.embed(embeddingText);

        await this.supabase.admin.from('skill_registry').insert({
          skill_name: skill.skill_name,
          description: skill.description,
          content: skill.content,
          embedding,
          source: 'built-in',
          quality_score: 0.5,
          is_active: true,
          meta_data: skill.meta_data ?? {},
        });

        this.logger.log(`Seeded: ${skill.skill_name}`);
      } catch (err) {
        this.logger.debug(
          `Skipped (likely duplicate): ${skill.skill_name} — ${(err as Error).message}`,
        );
      }
    }

    this.logger.log('✅ Built-in skills seed complete');
  }

  /**
   * Save a dynamically discovered skill to the registry.
   * Fire-and-forget safe — caller should not await if non-critical.
   */
  async saveDiscoveredSkill(
    skillName: string,
    description: string,
    content: string,
    packageName: string,
  ): Promise<void> {
    try {
      // Use skill_name + description for discovered skills (no example_queries available)
      const embedding = await this.llm.embed(`${skillName}\n${description}`);

      await this.supabase.admin.from('skill_registry').insert({
        skill_name: skillName,
        description,
        content,
        embedding,
        source: 'skills.sh',
        package_name: packageName,
        quality_score: 0.5,
        is_active: true,
      });

      this.logger.log(`Saved discovered skill: ${skillName}`);
    } catch (err) {
      // Likely duplicate — safe to ignore
      this.logger.debug(`Could not save skill ${skillName}: ${(err as Error).message}`);
    }
  }

  /**
   * Audit skill content for security before saving discovered skills.
   */
  auditSkillContent(content: string): boolean {
    const BLOCKED_PATTERNS = [
      /curl\s+.*\|.*sh/i,
      /eval\s*\(/,
      /process\.env/,
      /require\(['"]child_process/,
      /os\.system|subprocess/,
      /wget|curl.*-o/,
      /rm\s+-rf/,
      /sudo/,
      /ssh|scp|rsync/,
      /ANTHROPIC_API_KEY|OPENAI/,
    ];

    for (const pattern of BLOCKED_PATTERNS) {
      if (pattern.test(content)) {
        this.logger.warn(`Skill content blocked: matched ${pattern}`);
        return false;
      }
    }

    const wordCount = content.split(/\s+/).length;
    if (wordCount > 5000) {
      this.logger.warn('Skill content blocked: too long (>5000 words)');
      return false;
    }

    return true;
  }
}
