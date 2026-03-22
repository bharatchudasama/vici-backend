export type CaptureType = 'task' | 'goal' | 'habit' | 'agent';

/** Shape returned by POST /capture (classify) */
export interface CaptureProposal {
  type: CaptureType;
  confidence: number;
  proposal: {
    title: string;
    energy_level?: 'low' | 'medium' | 'high';
    priority?: number;
    suggested_goal?: string | null;
    suggested_deadline?: string | null;
    suggested_subtasks?: string[];
    domain?: string;
    suggested_phases?: string[];
    recurrence?: 'daily' | 'weekly';
    recurrence_days?: string[];
    action_type?: string;
  };
  clarification_needed: boolean;
  clarification_question?: string | null;
}

/** Shape returned by POST /capture/confirm */
export interface ConfirmResult {
  status: 'queued' | 'created' | 'skipped';
  session_id?: string;
  agentic_task_id?: string;
  job_id?: string;
  message?: string;
}
