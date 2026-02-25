/**
 * Strict enum matching the `goal_domain` PostgreSQL type.
 * LLM infers the value — user never selects manually.
 * Do NOT add healthcare/medical — map such goals to FITNESS or OTHER.
 */
export enum GoalDomain {
  ENGINEERING      = 'ENGINEERING',       // software, hardware, systems, data
  ENTREPRENEURSHIP = 'ENTREPRENEURSHIP',  // startups, SaaS, product, business
  CAREER           = 'CAREER',            // job search, promotion, networking, freelancing
  LEARNING         = 'LEARNING',          // self-education, courses, skill acquisition
  EXAM_PREP        = 'EXAM_PREP',         // GRE, GMAT, bar exam, coding interviews, certs
  ACADEMIA         = 'ACADEMIA',          // thesis, research papers, PhD, university
  FITNESS          = 'FITNESS',           // training, sports, body composition, performance
  CREATIVE         = 'CREATIVE',          // writing, art, music, design, content, film
  FINANCE          = 'FINANCE',           // saving, investing, budgeting, FIRE
  PRODUCTIVITY     = 'PRODUCTIVITY',      // habits, routines, time management, systems
  OTHER            = 'OTHER',             // catch-all
}

/** Milestone as returned by the LLM breakdown JSON. */
export interface MilestonePlan {
  title: string;
  description?: string;
  effort_score: number; // 1-5
  estimated_duration_minutes?: number; // 30–480
  energy_level_required?: 'low' | 'medium' | 'high';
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
  // Populated when the goal text contains an explicit or implied deadline
  inferred_target_date?: string; // ISO "YYYY-MM-DD"
}

/** Shape returned by GET /api/v1/goals/dashboard */
export interface GoalDashboardItem {
  id: string;
  title: string;
  domain: GoalDomain;
  subdomain: string | null;
  target_date: string;
  start_date: string;
  phases: Array<PhaseRow & { milestones: MilestoneRow[] }>;
  phase_progress: { total: number; completed: number };
  current_week_milestones: MilestoneRow[];
  next_week_milestones: MilestoneRow[];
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
  start_date: string;
  status: 'active' | 'completed' | 'paused' | 'abandoned';
  proposed_reshuffle_json: unknown | null;
  last_reshuffle_at: string | null;
  stagnation_flagged_at: string | null;
  created_at: string;
  updated_at: string;
  // Computed fields (not in DB, added by service layer)
  is_stagnant?: boolean;
}

/** Phase row from DB. */
export interface PhaseRow {
  id: string;
  goal_id: string;
  user_id: string;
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

/** Milestone row from DB (weekly target). */
export interface MilestoneRow {
  id: string;
  phase_id: string;
  user_id: string;
  title: string;
  description: string | null;
  effort_score: number;
  estimated_duration_minutes: number;
  energy_level_required: 'low' | 'medium' | 'high' | null;
  week_number: number | null;
  week_start_date: string | null;
  week_end_date: string | null;
  status: 'pending' | 'active' | 'completed' | 'missed' | 'dropped';
  completed: boolean;
  completed_at: string | null;
  created_at: string;
}

/** Row from scheduled_blocks table (tactical time-blocked task). */
export interface ScheduledBlockRow {
  id: string;
  milestone_id: string;
  goal_id: string;
  user_id: string;
  title: string;
  scheduled_date: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  energy_level: 'low' | 'medium' | 'high' | null;
  is_completed: boolean;
  completed_at: string | null;
  created_at: string;
}

/** Row from weekly_outcomes table. */
export interface WeeklyOutcomeRow {
  id: string;
  goal_id: string;
  user_id: string;
  week_number: number;
  week_start: string;
  week_end: string;
  status: 'pending' | 'completed' | 'missed' | 'partial';
  milestones_total: number;
  milestones_completed: number;
}

/** Subscription quota limits for active goals. */
export const ACTIVE_GOAL_QUOTA: Record<string, number> = {
  free: Infinity,
  pro: Infinity,
  team: Infinity,
  enterprise: Infinity,
};
