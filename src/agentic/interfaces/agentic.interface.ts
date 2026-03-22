// ── Meta-prompt architecture (Stage 1-3) ─────────────────────────────────────

/** Stage 1: task category used to select the right domain planner prompt */
export type TaskCategory =
  // Specific domains — each has a focused planner prompt
  | 'RESEARCH_SYNTHESIS'       // find/synthesize knowledge from multiple sources
  | 'DOCUMENT_CREATION'        // write documents, reports, plans, essays
  | 'EMAIL_COMMUNICATION'      // draft/send emails and messages
  | 'CODE_AND_DATA'            // write/run code, scripts, data pipelines
  | 'GOAL_AND_TASK_MGMT'       // update tasks, log progress, track milestones
  | 'MEDIA_AND_CONTENT'        // analyze images/charts, create social/media content
  | 'FILE_AND_SEARCH'          // read/extract from files, targeted web search
  | 'INTEGRATION_ACTION'       // sync with GitHub, Strava, Calendar, Notion, Linear
  | 'SCHEDULING_PLANNING'      // calendar blocking, daily/weekly planning, prioritization
  | 'LEARNING_EDUCATION'       // study plans, exam prep, courses, language learning
  | 'HEALTH_FITNESS'           // training plans, workout logging, recovery, nutrition
  | 'DATA_ANALYSIS_REPORT'     // analytics, business metrics, KPIs, dashboards
  // Catch-all — used when no specific domain matches
  | 'GENERAL';                 // first-principles generalist planner

/** Agentic value — how much tool-based work the agent can do beyond chatbot-level output */
export type AgenticValue = 'high' | 'medium' | 'low';

/** Stage 2: structured execution brief produced by the domain planner (o4-mini).
 *  Injected as the executor's dynamic system prompt — replaces the static buildAgenticSystemPrompt. */
export interface ExecutionBrief {
  category: TaskCategory;
  strategy: string;         // 2-3 sentences: approach to take
  primary_tools: string[];  // tool names to prioritize
  avoid_tools: string[];    // tool names to skip
  output_spec: {
    format: 'document' | 'email' | 'code' | 'data' | 'answer' | 'action' | 'recommended_tasks';
    quality_bar: string;     // what "done" looks like
    success_criteria: string; // measurable success signal
  };
  tone: string;             // execution tone (terse / thorough / conversational)
  constraints: string[];    // hard guardrails
  domain_context: string;   // relevant domain knowledge in 1-2 sentences
  estimated_turns: number;  // expected LLM turns
}

/**
 * Integration capability map — defines what the agent CAN DO with each integration.
 * This is the source of truth for dynamic capability awareness.
 * When new integrations are added, add their capabilities here.
 */
export const INTEGRATION_CAPABILITIES: Record<string, {
  label: string;
  capabilities: string[];
  agentic_boost: string; // what this integration upgrades from 'low' to 'high' agentic value
}> = {
  gmail: {
    label: 'Gmail',
    capabilities: [
      'Read user emails to find action items and deadlines',
      'Draft emails for user review (send requires approval)',
      'Parse email threads for context',
    ],
    agentic_boost: 'Email-related tasks: draft replies, extract action items, follow up on threads',
  },
  github: {
    label: 'GitHub',
    capabilities: [
      'Track commits, PRs, and issues',
      'Infer milestone completion from commit messages',
      'Monitor code velocity and detect stalls',
    ],
    agentic_boost: 'Code progress tracking: auto-detect task completion from commits/PRs',
  },
  strava: {
    label: 'Strava',
    capabilities: [
      'Read actual workout data (distance, pace, heart rate)',
      'Auto-mark training milestones from logged activities',
      'Detect pace drops, overtraining signals, missed workouts',
    ],
    agentic_boost: 'Fitness tasks: pull real workout data instead of generic advice',
  },
  garmin: {
    label: 'Garmin',
    capabilities: [
      'Read training load, VO2 max, recovery time',
      'Adjust training plans based on physiological data',
      'Detect overtraining risk from device metrics',
    ],
    agentic_boost: 'Fitness tasks: use real physiological data for plan adjustments',
  },
  google_calendar: {
    label: 'Google Calendar',
    capabilities: [
      'Read existing events to find free time',
      'Block focus time around meetings',
      'Detect scheduling conflicts and overloaded days',
    ],
    agentic_boost: 'Scheduling tasks: use real calendar data instead of generic time advice',
  },
  notion: {
    label: 'Notion',
    capabilities: [
      'Import goals and tasks from Notion databases',
      'Bi-directional sync (VICI ↔ Notion)',
      'Parse Notion pages for action items',
    ],
    agentic_boost: 'Task management: sync real Notion data instead of creating from scratch',
  },
  linear: {
    label: 'Linear',
    capabilities: [
      'Sync VICI goals with Linear issues',
      'Track sprint progress and velocity',
      'Auto-update task status from issue changes',
    ],
    agentic_boost: 'Engineering tasks: sync real sprint/issue data from Linear',
  },
  overleaf: {
    label: 'Overleaf',
    capabilities: [
      'Track word count and section completion',
      'Auto-commit drafts at milestones',
      'Detect writing stalls and suggest focus areas',
    ],
    agentic_boost: 'Academic writing: track real writing progress instead of generic advice',
  },
  slack: {
    label: 'Slack',
    capabilities: [
      'Post goal progress updates to channels',
      'Create tasks from Slack messages',
      'Send daily standup summaries',
    ],
    agentic_boost: 'Team coordination: post real updates, extract tasks from conversations',
  },
  spotify: {
    label: 'Spotify',
    capabilities: [
      'Detect music practice sessions from listening history',
      'Track music production goal progress',
    ],
    agentic_boost: 'Music goals: auto-detect practice from listening data',
  },
  apple_health: {
    label: 'Apple Health',
    capabilities: [
      'Read steps, weight, workouts, sleep data',
      'Auto-track fitness milestones from health data',
      'Detect recovery needs from sleep/HR patterns',
    ],
    agentic_boost: 'Fitness/health tasks: use real biometric data for plan adjustments',
  },
  stripe: {
    label: 'Stripe',
    capabilities: [
      'Track MRR and revenue milestones',
      'Detect churn spikes and revenue drops',
      'Auto-complete financial goal milestones',
    ],
    agentic_boost: 'Business tasks: use real revenue data instead of projections',
  },
};

// ── Intent + Planning types (Phase A-C) ──────────────────────────────────────

export type UserRole = 'student' | 'professional' | 'researcher' | 'founder' | 'athlete' | 'creator' | 'general';

export type DeliverableFormat =
  | 'document'
  | 'email'
  | 'code'
  | 'data'
  | 'action'
  | 'answer';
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
  user_role?: UserRole;
}

/** A single node in the task execution graph */
export interface TaskGraphNode {
  node_id: string;
  label: string;
  depends_on: string[]; // node_ids that must complete first
  capability: string; // required capability name
  tool_hint?: string; // preferred tool name
  risk_tier: 0 | 1 | 2 | 3;
  is_deliverable: boolean; // true = critic checks this output
  estimated_tokens?: number;
}

/** Full task execution plan */
export interface TaskGraph {
  goal: string;
  nodes: TaskGraphNode[];
  parallel_groups?: string[][]; // groups that can run concurrently (Phase C)
}

/** Critic verification result */
export interface CriticResult {
  passed: boolean;
  score: number; // 0–1
  issues: string[];
  patch_plan: string; // instruction for next attempt
  attempt: number; // which retry this is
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
  install_cmd?: string; // e.g. "pip install pdfplumber"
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

export type AgentArtifactType =
  | 'document'
  | 'email_draft'
  | 'code'
  | 'data'
  | 'file';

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
  enabled_integrations: string[];   // e.g. ['gmail', 'github', 'strava', 'linear']
  integration_configs: Record<string, unknown>; // per-integration config (webhook URLs, etc.)
  user_role: UserRole;              // inferred or user-set role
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
  /** Constitution-style outcome summary — shown to user on session completion. */
  completion_report?: string;
  /** Number of user follow-up replies sent to this session. */
  reply_count: number;
  /** Timestamp of the most recent reply. */
  last_reply_at?: string;
  /** True if user has replied at least once (interactive session). */
  is_interactive: boolean;
  /** Metadata captured at session completion: start_hour, tool_sequence. */
  session_metadata?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ToolCallHistoryEntry {
  hash: string; // SHA256 of tool_name+JSON(params)
  tool_name: string;
  timestamp: string;
}

export interface PendingApprovalRequest {
  tool_name: string;
  tool_call_id: string;
  params: Record<string, unknown>;
  preview: string; // human-readable summary of what will happen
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

export interface ChainedTask {
  title: string;
  description?: string | null;
  task_type: string;
  agentPrompt: string; // pre-built prompt for this task
  isFinal?: boolean;   // true → synthesis report task; false → silent pipeline step
}

export interface AgentRunJobData {
  sessionId?: string; // optional — processor creates one if absent (e.g. triggered from GoalsController)
  userId: string;
  task: string;
  triggeredAt: string;
  goalId?: string; // passed when triggered from goal creation
  chainedTasks?: ChainedTask[]; // remaining tasks to queue after this one completes
  goalTitle?: string; // used when queuing next chained task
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
  report?: string; // consolidated execution report (markdown)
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
  agentEmailHandle?: string; // e.g. "rudra" → sends from rudra@assistant.vici.to
  enabledIntegrations?: string[]; // e.g. ['gmail', 'github', 'strava']
  userRole?: UserRole;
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
