import { apiFetch } from './client';

export interface GoalVelocity {
  goalId: string;
  goalTitle: string;
  scheduledMilestonesPerWeek: number;
  actualMilestonesPerWeek: number;
  paceDeltaPercent: number;
  milestonesRemaining: number;
  weeksRemaining: number;
  weeksNeededAtCurrentPace: number;
  isOnTrack: boolean;
  daysAheadOrBehind: number; // positive = ahead
  deadlineViable: boolean;
  confidencePercent: number;
}

export async function getGoalVelocity(goalId: string): Promise<GoalVelocity | null> {
  try {
    return await apiFetch(`/velocity/${goalId}`);
  } catch {
    return null;
  }
}
