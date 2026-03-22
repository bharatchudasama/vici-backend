export enum GoalDomain {
  ENGINEERING = 'ENGINEERING',
  ENTREPRENEURSHIP = 'ENTREPRENEURSHIP',
  CAREER = 'CAREER',
  LEARNING = 'LEARNING',
  EXAM_PREP = 'EXAM_PREP',
  ACADEMIA = 'ACADEMIA',
  FITNESS = 'FITNESS',
  CREATIVE = 'CREATIVE',
  FINANCE = 'FINANCE',
  PRODUCTIVITY = 'PRODUCTIVITY',
  OTHER = 'OTHER',
}

export type GoalStatus = 'draft' | 'active' | 'completed' | 'paused' | 'abandoned';

export interface Milestone {
  id: string;
  goal_id: string;
  phase_number: number;
  title: string;
  effort_score: number;
  status: 'pending' | 'completed';
  completed_at?: string;
  week_start?: string;
  week_end?: string;
}

export interface GoalPhase {
  phase_number: number;
  title: string;
  status: 'pending' | 'in_progress' | 'completed';
  milestones: Milestone[];
}

export interface Goal {
  id: string;
  user_id: string;
  title: string;
  description?: string;
  domain: GoalDomain;
  status: GoalStatus;
  target_date?: string;
  created_at: string;
  updated_at: string;
  phase_progress?: { completed: number; total: number };
  phases?: GoalPhase[];
}
