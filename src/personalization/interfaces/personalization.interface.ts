/** Row from user_profiles table (after migration 000009 — skill_level is INTEGER). */
export interface UserProfileRow {
  user_id: string;
  domain: string | null;
  subdomain: string | null;
  /** Integer 0–100. Only updated on milestone/phase completion. */
  skill_level: number;
  learning_style: Record<string, unknown>;
  background: string[];
  energy_patterns: Record<string, unknown>;
  optimal_work_hours: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

/** Row from activity_level_cache table. */
export interface ActivityLevelCacheRow {
  id: string;
  activity_name_normalized: string;
  /** Integer 1–10 evaluated by LLM on first encounter, cached for all subsequent. */
  level_jump_value: number;
  created_at: string;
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
