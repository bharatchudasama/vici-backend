/** Row from user_profiles table (skill_level removed — now in user_skill_levels). */
export interface UserProfileRow {
  user_id: string;
  domain: string | null;
  subdomain: string | null;
  learning_style: Record<string, unknown>;
  background: string[];
  energy_patterns: Record<string, unknown>;
  optimal_work_hours: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

/**
 * Row from user_skill_levels table.
 * One row per (user_id, domain, subdomain) pair.
 * subdomain='' means domain-level tracking.
 */
export interface UserSkillLevelRow {
  id: string;
  user_id: string;
  domain: string;
  subdomain: string;
  skill_level: number; // 0-100
  created_at: string;
  updated_at: string;
}

/** Row from activity_level_cache table. */
export interface ActivityLevelCacheRow {
  id: string;
  activity_name_normalized: string;
  /** Integer 1–10 evaluated by LLM on first encounter, cached for all subsequent. */
  level_jump_value: number;
  /**
   * pgvector embedding (text-embedding-3-small, 1536 dims).
   * Returned as a string by Supabase JS client: '[0.1,0.2,...]'.
   * Null for legacy rows inserted before migration 000012.
   */
  embedding: string | null;
  created_at: string;
}

/** Row returned by the match_activities() Postgres function. */
export interface ActivityCacheMatch {
  id: string;
  activity_name_normalized: string;
  level_jump_value: number;
  /** Cosine similarity score, 0–1. Always > the threshold passed to match_activities(). */
  similarity: number;
}

/** JSON returned by the SKILL_LEVEL_EVAL LLM call. */
export interface SkillLevelEvalResult {
  level_jump: number;
}

/** Options for SystemPromptBuilderService.buildSystemPrompt(). */
export interface BuildSystemPromptOptions {
  userId: string;
  /** If provided, the active goal context is injected into the prompt. */
  goalId?: string;
  /** The feature-specific system prompt to augment. */
  baseSystemPrompt: string;
}
