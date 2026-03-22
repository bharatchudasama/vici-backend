export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'REVIEW' | 'DONE' | 'CANCELLED';
export type TaskType = 'TASK' | 'HABIT';
export type EnergyLevel = 'high' | 'medium' | 'low';

export interface Task {
  task_id: string;
  user_id: string;
  goal_id?: string | null;
  milestone_id?: string | null;
  title: string;
  description?: string | null;
  task_type: TaskType;
  status: TaskStatus;
  energy_level_required?: EnergyLevel | null;
  priority?: number;
  due_at?: string | null;
  week_start?: string | null;
  completed_at?: string | null;
  is_recommended?: boolean;
  recommendation_dismissed_at?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface HabitLog {
  id: string;
  task_id: string;
  logged_date: string;
  value?: number;
  unit?: string;
}

export interface FocusTasksResponse {
  deep_work: Task[];
  quick_tasks: Task[];
  waiting: Task[];
}

export interface TodayTasksResponse {
  today: Task[];
  week_unscheduled: Task[];
}
