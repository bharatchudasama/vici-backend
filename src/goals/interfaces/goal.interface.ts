/** Strict enum matching the `goal_domain` PostgreSQL type. */
export enum GoalDomain {
  ACADEMIA = 'ACADEMIA',
  SOFTWARE_ENGINEERING = 'SOFTWARE_ENGINEERING',
  STARTUP = 'STARTUP',
  FITNESS = 'FITNESS',
  EXAM_PREP = 'EXAM_PREP',
  CREATIVE = 'CREATIVE',
  OTHER = 'OTHER',
}

/** Milestone as returned by the LLM breakdown JSON. */
export interface MilestonePlan {
  title: string;
  description?: string;
  effort_score: number; // 1-5
}

/** Phase as returned by the LLM breakdown JSON. */
export interface PhasePlan {
  phase_number: number;
  title: string;
  description: string;
  estimated_duration_days: number;
  milestones: MilestonePlan[];
}

/** Top-level JSON the LLM emits between VICI_JSON_START / VICI_JSON_END. */
export interface BreakdownPlanJson {
  phases: PhasePlan[];
}

/** Result of the goal validation + inference LLM call. */
export interface GoalValidationResult {
  is_clear: boolean;
  is_feasible: boolean;
  domain: GoalDomain;
  subdomain: string;
  // Populated when is_clear === false
  clarification_options?: string[];
  // Populated when is_feasible === false
  infeasibility_reason?: string;
  infeasibility_suggestion?: string;
}

/** Row returned from user_goals DB query. */
export interface GoalRow {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  domain: GoalDomain;
  subdomain: string | null;
  target_date: string;
  status: 'active' | 'completed' | 'paused' | 'abandoned';
  proposed_reshuffle_json: unknown | null;
  created_at: string;
  updated_at: string;
}

/** Phase row from DB. */
export interface PhaseRow {
  id: string;
  goal_id: string;
  phase_number: number;
  title: string;
  description: string | null;
  estimated_duration_days: number;
  start_date: string | null;
  end_date: string | null;
  status: 'pending' | 'active' | 'completed' | 'skipped';
  created_at: string;
  updated_at: string;
}

/** Milestone row from DB. */
export interface MilestoneRow {
  id: string;
  phase_id: string;
  title: string;
  description: string | null;
  effort_score: number;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
}

/** Subscription quota limits for active goals. */
export const ACTIVE_GOAL_QUOTA: Record<string, number> = {
  free: 1,
  pro: Infinity,
  team: Infinity,
  enterprise: Infinity,
};
