import { apiFetch } from './client';
import type { CaptureProposal, ConfirmResult } from '../types/capture';

export async function classify(text: string): Promise<CaptureProposal> {
  return apiFetch('/capture', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

/** Confirm a classified proposal and act on it. */
export async function confirmCapture(
  proposal: CaptureProposal,
  goalId?: string,
): Promise<ConfirmResult> {
  return apiFetch('/capture/confirm', {
    method: 'POST',
    body: JSON.stringify({ proposal, goal_id: goalId }),
  });
}
