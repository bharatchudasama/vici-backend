import { apiFetch } from './client';
import type { Task, FocusTasksResponse, TodayTasksResponse } from '../types/task';

export async function getFocusTasks(): Promise<FocusTasksResponse> {
  return apiFetch('/tasks/focus');
}

export async function getTodayTasks(): Promise<TodayTasksResponse> {
  const tasks = await apiFetch<Task[]>('/tasks/today');
  const arr = Array.isArray(tasks) ? tasks : [];
  const today = new Date().toISOString().split('T')[0];
  return {
    today: arr.filter((t) => t.due_at && t.due_at.startsWith(today)),
    week_unscheduled: arr.filter((t) => !t.due_at),
  };
}

export async function getUpcomingTasks(days = 14): Promise<Task[]> {
  return apiFetch(`/tasks/upcoming?days=${days}`);
}

export async function getWeekTasks(weekStart: string): Promise<Task[]> {
  return apiFetch(`/tasks/week?week_start=${weekStart}`);
}

export async function completeTask(taskId: string): Promise<Task> {
  return apiFetch(`/tasks/${taskId}/complete`, { method: 'PATCH' });
}

export async function createTask(data: {
  title: string;
  goal_id?: string;
  due_at?: string;
  energy_level_required?: string;
  task_type?: string;
}): Promise<Task> {
  return apiFetch('/tasks', { method: 'POST', body: JSON.stringify(data) });
}

export async function updateTaskStatus(id: string, status: string): Promise<Task> {
  return apiFetch(`/tasks/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function logHabit(id: string, value?: number, unit?: string): Promise<void> {
  return apiFetch(`/habits/${id}/log`, {
    method: 'POST',
    body: JSON.stringify({ value, unit }),
  });
}

export async function deleteTask(id: string): Promise<void> {
  return apiFetch(`/tasks/${id}`, { method: 'DELETE' });
}

export async function getRecommendations(): Promise<Task[]> {
  return apiFetch('/tasks/recommendations');
}

export async function getRecommendationCount(): Promise<{ count: number }> {
  return apiFetch('/tasks/recommendations/count');
}

export async function acceptRecommendation(id: string): Promise<Task> {
  return apiFetch(`/tasks/${id}/accept`, { method: 'POST' });
}

export async function rejectRecommendation(id: string): Promise<void> {
  return apiFetch(`/tasks/${id}/reject`, { method: 'POST' });
}
