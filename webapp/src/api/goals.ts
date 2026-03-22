import { apiFetch } from './client';
import type { Goal } from '../types/goal';

export async function getGoals(): Promise<Goal[]> {
  return apiFetch('/goals');
}

export async function getGoal(id: string): Promise<Goal> {
  return apiFetch(`/goals/${id}`);
}

export async function confirmGoal(id: string): Promise<Goal> {
  return apiFetch(`/goals/${id}/confirm`, { method: 'POST' });
}

export async function completeMilestone(
  goalId: string,
  milestoneId: string,
): Promise<void> {
  return apiFetch(`/goals/${goalId}/milestones/${milestoneId}/complete`, {
    method: 'PATCH',
  });
}

export interface GenerateWeekResult {
  generated: Array<{ id: string; title: string; task_type: string }>;
  freshly_generated: boolean;
  week_start: string;
  week_end: string;
  goal_title: string;
}

export async function generateWeekTasks(goalId: string, weekStart?: string, force = false): Promise<GenerateWeekResult> {
  const qs = force ? '?force=true' : '';
  return apiFetch(`/goals/${goalId}/tasks/generate-week${qs}`, {
    method: 'POST',
    body: weekStart ? JSON.stringify({ week_start: weekStart }) : undefined,
  });
}

export async function deleteGoal(id: string): Promise<void> {
  return apiFetch(`/goals/${id}`, { method: 'DELETE' });
}

export interface GoalStats {
  week_start: string;
  week_end: string;
  week_tasks: Array<{ task_id: string; title: string; status: string; task_type: string; due_at: string | null }>;
  week_tasks_total: number;
  week_tasks_done: number;
  week_completion_pct: number | null;
  milestones_total: number;
  milestones_done: number;
  milestones_pct: number;
  overdue_milestones: number;
  current_week_milestones: number;
  streak_days: number;
  agent_tasks_this_week: number;
  agent_sessions: Array<{ id: string; status: string; created_at: string; title: string | null }>;
}

export async function getGoalStats(id: string): Promise<GoalStats> {
  return apiFetch(`/goals/${id}/stats`);
}
