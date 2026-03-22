import { apiFetch } from './client';
import type { HomeResponse, GrowthScore } from '../types/home';

export async function getHome(): Promise<HomeResponse> {
  return apiFetch('/home');
}

export async function getGrowthScore(): Promise<GrowthScore> {
  return apiFetch('/analytics/growth');
}

export async function getGrowthHistory(days = 7): Promise<GrowthScore[]> {
  return apiFetch(`/analytics/growth/history?days=${days}`);
}
