// ── Intent + Planning types (Phase A-C) ──────────────────────────────────────

export type DeliverableFormat = 'document' | 'email' | 'code' | 'data' | 'action' | 'answer';
export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type TaskComplexity = 1 | 2 | 3;

/** Structured representation of what the user wants */
export interface TaskIntent {
  desired_outcome: string;
  constraints: string[];
  deadline?: string;
  risk_level: RiskLevel;
  deliverable_format: DeliverableFormat;
  required_capabilities: string[];
  estimated_complexity: TaskComplexity;
  domain?: string;
}

/** A single node in the task execution graph */
export interface TaskGraphNode {
  node_id: string;
  label: string;
  depends_on: string[];            // node_ids that must complete first
  capability: string;              // required capability name
  tool_hint?: string;              // preferred tool name
  risk_tier: 0 | 1 | 2 | 3;
  is_deliverable: boolean;         // true = critic checks this output
  estimated_tokens?: number;
}

/** Full task execution plan */
export interface TaskGraph {
  goal: string;
  nodes: TaskGraphNode[];
  parallel_groups?: string[][];    // groups that can run concurrently (Phase C)
}

/** Critic verification result */
export interface CriticResult {
  passed: boolean;
  score: number;                   // 0–1
  issues: string[];
  patch_plan: string;              // instruction for next attempt
  attempt: number;                 // which retry this is
}

/** Capability route decision */
export type RouteDecision =
  | { type: 'builtin'; tool_name: string; confidence: number }
  | { type: 'registry'; tool_name: string; confidence: number }
  | { type: 'discovery'; query: string }
  | { type: 'fallback_llm'; reason: string };

/** A discovered capability candidate */
export interface DiscoveryCandidate {
  name: string;
  description: string;
  install_cmd?: string;            // e.g. "pip install pdfplumber"
  language: 'python' | 'node';
  source: 'npm' | 'pypi' | 'skills_sh' | 'internal' | 'llm';
  relevance_score: number;
  maintenance_score: number;
  trust_score: number;
  historical_wins?: number;
  final_score: number;
}

/** Playbook — reusable tool sequence for a task pattern */
export interface Playbook {
  id: string;
  domain: string;
  task_pattern: string;
  tool_sequence: string[];
  steps_json: Record<string, unknown>[];
  success_rate: number;
  uses: number;
  similarity?: number;
}

// ── Core agent types ─────────────────────────────────────────────────────────

export type AgenticTaskStatus =
  | 'pending'
  | 'executing'
  | 'awaiting_approval'
  | 'approved'
  | 'sent'
  | 'completed'
  | 'failed'
  | 'cancelled';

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

export type TaskClassification =
  | 'FULL_EXECUTE'
  | 'PARTIAL'
  | 'PREPARE_ONLY'
  | 'BLOCKED';

export type FrictionCategory =
  | 'missing_auth'
  | 'insufficient_permissions'
  | 'ambiguous_task'
  | 'missing_data'
  | 'technical_limitation';

// ── Structured output types ──────────────────────────────────────────────────

export interface AgenticEmailOutput {
  output_type: 'email';
  to: string;
  subject: string;
  body_text: string;
  body_html?: string;
}

export interface AgenticDocumentOutput {
  output_type: 'document';
  content: string;
  title?: string;
}

export interface AgenticFileOutput {
  output_type: 'file';
  files: Array<{ name: string; storage_path: string; size?: number }>;
}

export type AgenticStructuredOutput =
  | AgenticEmailOutput
  | AgenticDocumentOutput
  | AgenticFileOutput;

// ── Artifact (reversible output produced during agent loop) ──────────────────

export type AgentArtifactType = 'document' | 'email_draft' | 'code' | 'data' | 'file';

export interface AgentArtifact {
  id: string;
  type: AgentArtifactType;
  title: string;
  content: string;
  metadata?: Record<string, unknown>;
  created_at: string;
}

// ── Permissions ──────────────────────────────────────────────────────────────

export interface AgenticPermissions {
  user_id: string;
  email_enabled: boolean;
  document_enabled: boolean;
  research_enabled: boolean;
  scheduling_enabled: boolean;
  code_execution_enabled: boolean;
  auto_approve: boolean;
  web_search_enabled: boolean;
  file_access_enabled: boolean;
  task_write_enabled: boolean;
  calendar_enabled: boolean;
  sender_email?: string;
  sender_name?: string;
  daily_token_budget: number;
  updated_at: string;
}

// ── Agent session (persisted loop state) ─────────────────────────────────────

export type AgentSessionStatus =
  | 'running'
  | 'suspended'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type AgentTriggerType = 'manual' | 'scheduled' | 'brief' | 'task';

export interface AgentSessionRow {
  id: string;
  user_id: string;
  agentic_task_id?: string;
  trigger_type: AgentTriggerType;
  trigger_data: Record<string, unknown>;
  messages: unknown[];
  tool_call_history: ToolCallHistoryEntry[];
  status: AgentSessionStatus;
  pending_approval?: PendingApprovalRequest;
  artifacts: AgentArtifact[];
  total_tokens_used: number;
  turns_used: number;
  error_message?: string;
  created_at: string;
  updated_at: string;
}

export interface ToolCallHistoryEntry {
  hash: string;       // SHA256 of tool_name+JSON(params)
  tool_name: string;
  timestamp: string;
}

export interface PendingApprovalRequest {
  tool_name: string;
  tool_call_id: string;
  params: Record<string, unknown>;
  preview: string;  // human-readable summary of what will happen
  session_id: string;
}

// ── DB rows ───────────────────────────────────────────────────────────────────

export interface AgenticTaskRow {
  agentic_task_id: string;
  user_id: string;
  goal_id?: string;
  task_id?: string;
  session_id?: string;
  task_type: AgenticTaskType;
  classification: TaskClassification;
  status: AgenticTaskStatus;
  input_data: Record<string, unknown>;
  draft_output?: Record<string, unknown>;
  final_output?: Record<string, unknown>;
  skills_used: string[];
  tools_used?: string[];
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

export interface FrictionReport {
  task_id: string;
  blocked_reason: string;
  category: FrictionCategory;
  suggested_action: string;
  estimated_resolution_time_minutes?: number;
}

// ── Brief types ───────────────────────────────────────────────────────────────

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

// ── Sandbox types ─────────────────────────────────────────────────────────────

export interface SandboxExecutionOptions {
  language: 'python' | 'node';
  code: string;
  input_file_urls?: Array<{ name: string; url: string }>;
  output_upload_url?: string;
}

export interface SandboxOutputFile {
  name: string;
  size: number;
  storage_path?: string;
  download_url?: string;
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

// ── BullMQ job payloads ───────────────────────────────────────────────────────

export interface DailyExecutionJobData {
  userId: string;
  triggeredAt: string;
}

export interface AgentRunJobData {
  sessionId: string;
  userId: string;
  task: string;
  triggeredAt: string;
}

// ── WebSocket events ──────────────────────────────────────────────────────────

export interface TaskExecutionProgress {
  type:
    | 'execution_started'
    | 'task_completed'
    | 'execution_completed'
    | 'execution_failed'
    | 'agent_started'
    | 'agent_tool_call'
    | 'agent_tool_result'
    | 'agent_approval_required'
    | 'agent_artifact_created'
    | 'agent_completed'
    | 'agent_failed';
  task_id?: string;
  task_title?: string;
  status?: AgenticTaskStatus;
  completed?: number;
  total?: number;
  brief?: DailyBrief;
  error?: string;
  message?: string;
  // agent-specific fields
  sessionId?: string;
  toolName?: string;
  paramsSummary?: string;
  success?: boolean;
  pendingApproval?: PendingApprovalRequest;
  artifact?: AgentArtifact;
  artifacts?: AgentArtifact[];
  totalTokensUsed?: number;
  turnsUsed?: number;
}

// ── CRUD payloads ─────────────────────────────────────────────────────────────

export interface CreateAgenticTaskPayload {
  user_id: string;
  goal_id?: string;
  task_id?: string;
  session_id?: string;
  task_type: AgenticTaskType;
  classification: TaskClassification;
  status: AgenticTaskStatus;
  input_data: Record<string, unknown>;
  skills_used?: string[];
  tools_used?: string[];
}

export interface UpdateAgenticTaskPayload {
  status?: AgenticTaskStatus;
  draft_output?: Record<string, unknown>;
  final_output?: Record<string, unknown>;
  skills_used?: string[];
  tools_used?: string[];
  tokens_used?: number;
  tool_calls_count?: number;
  execution_time_ms?: number;
  error_message?: string;
  friction_report?: FrictionReport;
  output_file_paths?: string[];
  approved_at?: Date;
  completed_at?: Date;
}

// ── Agent context (passed to all tool.execute() calls) ───────────────────────

export interface AgentContext {
  userId: string;
  sessionId: string;
  goalId?: string;
  taskId?: string;
  permissions: AgenticPermissions;
}

// ── Tool registry row ─────────────────────────────────────────────────────────

export interface ToolRegistryRow {
  id: string;
  tool_name: string;
  description: string;
  input_schema: Record<string, unknown>;
  execution_type: 'builtin' | 'lambda_python' | 'lambda_js' | 'http_api';
  execution_config: Record<string, unknown>;
  is_reversible: boolean;
  requires_permission?: string;
  category: string;
  tags: string[];
  quality_score: number;
  times_used: number;
  times_succeeded: number;
  is_active: boolean;
  meta_data: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ToolRegistrySearchResult extends ToolRegistryRow {
  similarity: number;
  final_score: number;
}
