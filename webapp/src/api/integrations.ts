import { apiFetch } from './client';

export type IntegrationProvider = 'github' | 'strava' | 'google_calendar' | 'notion' | 'linear';

export interface IntegrationStatus {
  provider: IntegrationProvider;
  connected: boolean;
  connected_at?: string;
  last_synced_at?: string;
  scopes: string[];
}

export async function listIntegrations(): Promise<IntegrationStatus[]> {
  return apiFetch<IntegrationStatus[]>('/integrations');
}

/** Returns the URL to navigate to for connecting a provider.
 *  The browser navigates to it directly — the backend redirects to the OAuth provider. */
export function getConnectUrl(provider: IntegrationProvider): string {
  return `/api/v1/integrations/${provider}/connect`;
}

export async function revokeIntegration(provider: IntegrationProvider): Promise<void> {
  return apiFetch<void>(`/integrations/${provider}/revoke`, { method: 'DELETE' });
}
