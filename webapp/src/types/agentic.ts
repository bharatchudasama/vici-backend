export type AgentSessionStatus =
  | 'pending'
  | 'running'
  | 'needs_approval'
  | 'completed'
  | 'failed'
  | 'rejected'
  | 'cancelled';

export interface AgentArtifact {
  id: string;
  type: 'document' | 'email_draft' | 'code' | 'data' | 'file';
  title: string;
  content: string;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface AgentFile {
  filename: string;
  download_url: string | null;
  storage_path: string | null;
  size?: number;
  mime_type?: string;
  source: 'file_write' | 'sandbox';
}

export interface PendingApproval {
  tool_name: string;
  tool_call_id: string;
  params: Record<string, unknown>;
  preview: string;
  session_id: string;
}

export interface AgentSession {
  id: string;
  user_id: string;
  trigger_type: string;
  trigger_data: { task?: string; [key: string]: unknown };
  status: AgentSessionStatus;
  artifacts: AgentArtifact[];
  pending_approval?: PendingApproval;
  error_message?: string;
  /** Constitution-style outcome report — ✅ result, 📊 finding, 📄 artifact, 👉 next steps */
  completion_report?: string;
  reply_count?: number;
  is_interactive?: boolean;
  created_at: string;
  updated_at: string;
}

export interface AgentTask {
  id: string;
  user_id: string;
  title: string;
  status: 'pending' | 'approved' | 'rejected' | 'completed';
  created_at: string;
}
