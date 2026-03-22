export type HomeCardType =
  | 'agent_approval'
  | 'agent_running'
  | 'agent_completed'
  | 'focus_task'
  | 'deadline_warning'
  | 'goal_progress'
  | 'milestone_completed'
  | 'milestone_slipping';

export interface HomeCardData {
  // focus_task fields
  task_id?: string;
  title?: string;
  energy_level?: string;
  goal_id?: string;
  due_at?: string;
  more_count?: number;
  // goal_progress / deadline_warning fields
  domain?: string;
  progress?: number;
  target_date?: string;
  days_left?: number;
  // agent fields
  session_id?: string;
  intent?: string;
  output?: unknown;
  // milestone_completed
  milestone_title?: string;
  // milestone_slipping
  milestone_id?: string;
  goal_title?: string;
  week_end?: string;
  days_overdue?: number;
}

export interface HomeCard {
  type: HomeCardType;
  priority: number;
  data: HomeCardData;
}

export interface HomeResponse {
  cards: HomeCard[];
}

export interface GrowthScore {
  score: number;
  date: string;
  components?: {
    skill_component: number;
    task_component: number;
    habit_component: number;
    milestone_component: number;
  };
}
