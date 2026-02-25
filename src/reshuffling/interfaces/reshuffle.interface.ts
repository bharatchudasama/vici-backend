/** Summary of a single milestone for diff/proposal objects. */
export interface MilestoneSummary {
  id: string;
  title: string;
  effort_score: number;
  energy_level_required: string;
  estimated_duration_minutes: number;
  week_number: number | null;
  week_start_date: string | null;
  week_end_date: string | null;
}

/** Snapshot of one week's worth of milestones. Used in old_plan / new_plan diffs. */
export interface WeeklyPlanSnapshot {
  week_number: number;
  week_start: string;
  week_end: string;
  milestones: MilestoneSummary[];
}

/** The changes section of a reshuffle proposal. */
export interface ReshuffleChanges {
  dropped: MilestoneSummary[];       // removed because no capacity
  compressed: MilestoneSummary[];    // kept but moved to a later week
  preserved: MilestoneSummary[];     // unchanged high-priority milestones
}

/** The tradeoffs section shown in the side-by-side diff UI. */
export interface ReshuffleTradeoffs {
  preserved_outcomes: string[];  // e.g. "Core contribution intact"
  sacrificed: string[];          // e.g. "Secondary dataset dropped"
  llm_explanation: string;       // LLM's priority reasoning
}

/** Full reshuffle proposal returned to the client and stored in reshuffle_history. */
export interface ReshuffleProposal {
  history_id: string;
  strategy: 'COMPRESS' | 'DROP' | 'PARALLELIZE';
  reason: string;
  old_plan: WeeklyPlanSnapshot[];
  new_plan: WeeklyPlanSnapshot[];
  changes: ReshuffleChanges;
  tradeoffs: ReshuffleTradeoffs;
  output_first_mode: boolean;    // true when capacity < 25% of remaining work
  created_at: string;
}

/** Result of the stagnation analysis (rule-based). */
export interface StagnationAnalysis {
  is_stagnant: boolean;
  severity: 'none' | 'mild' | 'moderate' | 'severe';
  consecutive_missed_blocks: number;
  velocity_per_day: number;        // milestones completed per day
  projected_completion_date: string | null;
  weekly_slip_pct: number;         // % slip vs current week deadline
  hard_deadline_slip_pct: number;  // % slip vs goal target_date
  output_first_mode: boolean;      // capacity < 25% of remaining work
  missed_weeks: number[];          // week_numbers that are missed
  remaining_milestones: number;
  completed_milestones: number;
}

/** Hard constraints collected from DB. */
export interface HardConstraints {
  deadline: Date;
  max_consec_high_energy_days: number; // default 5
}

/** Soft preferences from user_profiles. */
export interface SoftPreferences {
  energy_patterns: Record<string, string>;   // {morning:'high', afternoon:'medium', evening:'low'}
  working_hours: { start: string; end: string };
}

/** LLM output from DAILY_SCHEDULE. */
export interface ScheduledBlockProposal {
  milestone_id: string;
  milestone_title: string;
  date: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  energy_level: string;
  reason: string;
}
