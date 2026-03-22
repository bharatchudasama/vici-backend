import { apiFetch } from './client';
import type { AgentSession, AgentTask, AgentFile } from '../types/agentic';

export async function getSessions(opts?: { goalId?: string; date?: string; limit?: number }): Promise<AgentSession[]> {
  const params = new URLSearchParams();
  if (opts?.goalId) params.set('goal_id', opts.goalId);
  if (opts?.date) params.set('date', opts.date);
  if (opts?.limit) params.set('limit', String(opts.limit));
  const qs = params.toString();
  return apiFetch(`/agentic/sessions${qs ? `?${qs}` : ''}`);
}

export async function runAgent(task: string, goalId?: string): Promise<{ sessionId: string; status: string }> {
  return apiFetch('/agentic/run', {
    method: 'POST',
    body: JSON.stringify({ task, goal_id: goalId }),
  });
}

export async function approveSession(
  id: string,
  notes?: string,
): Promise<AgentSession> {
  return apiFetch(`/agentic/sessions/${id}/approve`, {
    method: 'POST',
    body: JSON.stringify({ user_notes: notes }),
  });
}

export async function rejectSession(id: string, reason?: string): Promise<AgentSession> {
  return apiFetch(`/agentic/sessions/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function getAgentTasks(): Promise<AgentTask[]> {
  return apiFetch('/agentic/tasks');
}

export async function approveTask(id: string): Promise<AgentTask> {
  return apiFetch(`/agentic/tasks/${id}/approve`, { method: 'PATCH' });
}

export async function getSessionFiles(sessionId: string): Promise<{ files: AgentFile[] }> {
  return apiFetch(`/agentic/sessions/${sessionId}/files`);
}

export async function cancelSession(id: string): Promise<void> {
  return apiFetch(`/agentic/sessions/${id}/cancel`, { method: 'POST' });
}

export async function cancelAllSessions(): Promise<{ cancelled: number }> {
  return apiFetch('/agentic/sessions/cancel-all', { method: 'POST' });
}

/** Simulate an integration event (calls the authenticated endpoint) */
export async function triggerIntegrationEvent(
  integration: string,
  event: string,
  data: Record<string, unknown>,
  goalId?: string,
): Promise<{ status: string; sessionId?: string }> {
  return apiFetch('/agentic/integrations/event', {
    method: 'POST',
    body: JSON.stringify({ integration, event, data, goal_id: goalId }),
  });
}

/** Trigger daily brief generation */
export async function triggerDailyBrief(): Promise<{ status: string; job_id: string }> {
  return apiFetch('/agentic/briefs/generate', { method: 'POST' });
}

/** Get today's brief */
export async function getTodayBrief(): Promise<Record<string, unknown>> {
  return apiFetch('/agentic/briefs/today');
}

/** Reply to a completed session — re-activates the agent with your message */
export async function replyToSession(id: string, message: string): Promise<{ status: string }> {
  return apiFetch(`/agentic/sessions/${id}/reply`, {
    method: 'POST',
    body: JSON.stringify({ message }),
  });
}

export interface AgentDocument {
  artifact_id: string;
  session_id: string;
  title: string;
  content: string;
  doc_type: string;
  created_at: string;
}

/** List all document artifacts from recent sessions */
export async function getDocuments(limit = 50): Promise<{ documents: AgentDocument[]; total: number }> {
  return apiFetch(`/agentic/documents?limit=${limit}`);
}

/** Get document artifacts from a single session */
export async function getSessionDocuments(sessionId: string): Promise<{ documents: Omit<AgentDocument, 'session_id'>[]; session_id: string }> {
  return apiFetch(`/agentic/sessions/${sessionId}/documents`);
}
