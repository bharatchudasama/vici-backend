// ── Enums ────────────────────────────────────────────────────────────────────

export type TaskType = 'TASK' | 'HABIT';

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'REVIEW' | 'DONE';

export type EnergyLevel = 'low' | 'medium' | 'high';

export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'night';

export type HabitSource = 'manual' | 'apple_health' | 'github' | 'strava' | 'garmin' | 'fitbit' | 'other';

// ── Recurrence Rule ───────────────────────────────────────────────────────────

export interface RecurrenceRule {
  frequency: 'daily' | 'weekly';
  interval?: number; // default 1
  days?: Array<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'>; // for weekly
}

// ── DB Row Types ──────────────────────────────────────────────────────────────

export interface TaskRow {
  task_id: string;
  user_id: string;
  goal_id: string | null;
  milestone_id: string | null;
  parent_task_id: string | null;
  root_task_id: string | null;
  task_type: TaskType;
  status: TaskStatus;
  priority: number;
  title: string;
  description: string | null;
  week_start: string | null;       // ISO date string
  due_at: string | null;           // ISO timestamp
  start_at: string | null;
  expected_duration_minutes: number | null;
  energy_level_required: EnergyLevel | null;
  optimal_time_of_day: TimeOfDay | null;
  recurrence_rule: RecurrenceRule | null;
  recurrence_ends_at: string | null;
  /** Actual booked calendar slot (optional — null means "do it when you get time") */
  scheduled_at: string | null;       // ISO timestamp e.g. "2026-03-03T14:00:00Z"
  scheduled_end_at: string | null;   // ISO timestamp e.g. "2026-03-03T15:30:00Z"
  auto_verify_enabled: boolean;
  integration_source: string | null;
  integration_config: Record<string, unknown> | null;
  verified_at: string | null;
  content: Record<string, unknown> | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface HabitLogRow {
  log_id: string;
  task_id: string;
  user_id: string;
  logged_date: string;   // ISO date
  logged_at: string;
  value: number | null;
  unit: string | null;
  target_value: number | null;
  target_unit: string | null;
  auto_verified: boolean;
  source: HabitSource;
  notes: string | null;
  created_at: string;
}

export interface TaskHandoffRow {
  handoff_id: string;
  task_id: string;
  from_user: string | null;
  to_user: string | null;
  reason: string | null;
  handed_off_at: string;
}

// ── LLM Output Types ─────────────────────────────────────────────────────────

export interface LlmTaskItem {
  milestone_id: string;
  task_type: TaskType;
  title: string;
  description: string;
  expected_duration_minutes: number;
  energy_level_required: EnergyLevel;
  optimal_time_of_day: TimeOfDay;
  priority: number;
  recurrence_rule?: RecurrenceRule;
  habit_target_value?: number;
  habit_target_unit?: string;
}

export interface LlmTaskBreakdownResponse {
  tasks: LlmTaskItem[];
}

// ── Enriched Response Types ───────────────────────────────────────────────────

export interface TaskWithLogs extends TaskRow {
  habit_logs?: HabitLogRow[];
  /** For habits: number of times logged this week */
  weekly_log_count?: number;
  /** Completion rate this week (0-1) */
  weekly_completion_rate?: number;
}

export interface GenerateWeekTasksResult {
  generated: TaskRow[];
  milestone_ids_processed: string[];
  week_start: string;
  week_end: string;
}
