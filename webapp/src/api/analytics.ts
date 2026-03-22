import { apiFetch } from './client';
import type { GrowthScore } from '../types/home';

export async function getGrowthScore(): Promise<GrowthScore> {
  return apiFetch('/analytics/growth');
}

export async function getGrowthHistory(days = 7): Promise<GrowthScore[]> {
  return apiFetch(`/analytics/growth/history?days=${days}`);
}

export async function computeGrowth(): Promise<GrowthScore> {
  return apiFetch('/analytics/growth/compute', { method: 'POST' });
}
