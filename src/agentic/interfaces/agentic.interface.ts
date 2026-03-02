export type TaskClassification = 'FULL_EXECUTE' | 'PARTIAL' | 'PREPARE_ONLY' | 'BLOCKED';

export type AgenticTaskType =
  | 'research'
  | 'email_draft'
  | 'email_send'
  | 'document_create'
  | 'schedule_suggest'
  | 'checklist_create'
  | 'data_analysis'
  | 'travel_plan'
  | 'appointment_book'
  | 'code_execution'
  | 'generic';

export type AgenticTaskStatus =
  | 'pending'
  | 'executing'
  | 'awaiting_approval'
  | 'approved'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type FrictionCategory =
  | 'missing_auth'
  | 'insufficient_permissions'
  | 'ambiguous_task'
  | 'missing_data'
  | 'technical_limitation';

export interface FrictionReport {
  task_id: string;
  blocked_reason: string;
  category: FrictionCategory;
  suggested_action: string;
  estimated_resolution_time_minutes?: number;
}

export interface AgenticTaskRow {
  agentic_task_id: string;
  user_id: string;
  goal_id?: string;
  task_id?: string;
  task_type: AgenticTaskType;
  classification: TaskClassification;
  status: AgenticTaskStatus;
  input_data: Record<string, unknown>;
  draft_output?: Record<string, unknown>;
  final_output?: Record<string, unknown>;
  skills_used: string[];
  tokens_used: number;
  tool_calls_count: number;
  execution_time_ms?: number;
  error_message?: string;
  friction_report?: FrictionReport;
  input_file_paths?: string[];
  output_file_paths?: string[];
  approved_at?: string;
  started_at?: string;
  completed_at?: string;
  created_at: string;
}

export interface DailyBriefCompleted {
  task: Record<string, unknown>;
  what_vici_did: string;
  output_urls: string[];
  agentic_task_id: string;
}

export interface DailyBriefNeedsApproval {
  task: Record<string, unknown>;
  draft_type: AgenticTaskType;
  preview: string;
  agentic_task_id: string;
}

export interface DailyBriefNeedsAction {
  task: Record<string, unknown>;
  what_vici_prepared: string;
  checklist: string[];
}

export interface DailyBrief {
  date: string;
  summary: string;
  completed: DailyBriefCompleted[];
  needs_approval: DailyBriefNeedsApproval[];
  needs_your_action: DailyBriefNeedsAction[];
  friction_reports: FrictionReport[];
  upcoming_tomorrow: unknown[];
}

export interface SkillMatch {
  id: string;
  skill_name: string;
  description: string;
  content: string;
  quality_score: number;
  similarity: number;
  final_score: number;
  meta_data: SkillMetaData;
}

export interface SkillMetaData {
  requires_libraries?: string[];
  requires_network?: boolean;
  estimated_execution_time_seconds?: number;
  min_lambda_memory_mb?: number;
}

export interface AgenticPermissions {
  user_id: string;
  email_enabled: boolean;
  document_enabled: boolean;
  research_enabled: boolean;
  scheduling_enabled: boolean;
  code_execution_enabled: boolean;
  auto_approve: boolean;
  sender_email?: string;
  sender_name?: string;
  daily_token_budget: number;
  updated_at: string;
}

/** Supabase Storage paths for code execution I/O. */
export interface SandboxExecutionOptions {
  language: 'python' | 'node';
  code: string;
  input_file_urls?: Array<{ name: string; url: string }>;
  output_upload_url?: string;
}

export interface SandboxOutputFile {
  name: string;
  size: number;
  url?: string;
}

export interface SandboxExecutionResult {
  stdout: string;
  stderr: string;
  exit_code: number;
  output_files: SandboxOutputFile[];
  execution_time_ms: number;
}

export interface SkillDiscoveryRequest {
  action: 'find_skills' | 'fetch_skill';
  query?: string;
  repo?: string;
  skillPath?: string;
}

export interface SkillDiscoveryResult {
  results?: Array<{ skill: string; description: string; repo: string }>;
  skill_content?: string;
}

/** BullMQ job payload */
export interface DailyExecutionJobData {
  userId: string;
  triggeredAt: string;
}

/** WebSocket progress events */
export interface TaskExecutionProgress {
  type:
    | 'execution_started'
    | 'task_completed'
    | 'execution_completed'
    | 'execution_failed';
  task_id?: string;
  task_title?: string;
  status?: AgenticTaskStatus;
  completed?: number;
  total?: number;
  brief?: DailyBrief;
  error?: string;
  message?: string;
}

/** Payload for creating a new agentic task record */
export interface CreateAgenticTaskPayload {
  user_id: string;
  goal_id?: string;
  task_id?: string;
  task_type: AgenticTaskType;
  classification: TaskClassification;
  status: AgenticTaskStatus;
  input_data: Record<string, unknown>;
  skills_used?: string[];
}

/** Partial update for an agentic task */
export interface UpdateAgenticTaskPayload {
  status?: AgenticTaskStatus;
  draft_output?: Record<string, unknown>;
  final_output?: Record<string, unknown>;
  skills_used?: string[];
  tokens_used?: number;
  tool_calls_count?: number;
  execution_time_ms?: number;
  error_message?: string;
  friction_report?: FrictionReport;
  output_file_paths?: string[];
  approved_at?: Date;
  completed_at?: Date;
}

/** Tool call request from the LLM */
export interface ToolCallRequest {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

/** Tool call result to feed back to LLM */
export interface ToolCallResult {
  tool_use_id: string;
  content: string;
}

/** Result of a multi-turn agentic LLM call */
export interface AgenticCompletionResult {
  output: string;
  tokens_used: number;
  tool_calls_count: number;
}
