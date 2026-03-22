import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  listIntegrations,
  getConnectUrl,
  revokeIntegration,
  type IntegrationStatus,
  type IntegrationProvider,
} from '../api/integrations';

const PROVIDER_META: Record<
  IntegrationProvider,
  { label: string; description: string; icon: string }
> = {
  github: {
    label: 'GitHub',
    description: 'Track commits & pull requests toward code goals.',
    icon: '🐙',
  },
  strava: {
    label: 'Strava',
    description: 'Auto-log workouts against fitness milestones.',
    icon: '🏃',
  },
  google_calendar: {
    label: 'Google Calendar',
    description: 'See your available focus hours when planning tasks.',
    icon: '📅',
  },
  notion: {
    label: 'Notion',
    description: 'Pull tasks from your Notion databases.',
    icon: '📝',
  },
  linear: {
    label: 'Linear',
    description: 'Sync issue progress with your career goals.',
    icon: '📐',
  },
};

function formatDate(iso?: string): string {
  if (!iso) return 'Never';
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function IntegrationCard({ integration }: { integration: IntegrationStatus }) {
  const meta = PROVIDER_META[integration.provider];
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);

  const revoke = useMutation({
    mutationFn: () => revokeIntegration(integration.provider),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['integrations'] });
      setConfirming(false);
    },
  });

  const handleConnect = () => {
    // Navigate to the backend connect URL — it will redirect to OAuth provider
    window.location.href = getConnectUrl(integration.provider);
  };

  return (
    <div
      style={{
        background: 'var(--card-bg)',
        border: '1px solid var(--border)',
        borderRadius: 12,
        padding: '16px 18px',
        display: 'flex',
        alignItems: 'center',
        gap: 14,
      }}
    >
      <div style={{ fontSize: 28, flexShrink: 0 }}>{meta.icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontWeight: 600, fontSize: 15 }}>{meta.label}</span>
          {integration.connected && (
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: '1px 7px',
                borderRadius: 20,
                background: '#16a34a22',
                color: '#16a34a',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
              }}
            >
              Connected
            </span>
          )}
        </div>
        <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '2px 0 0' }}>
          {meta.description}
        </p>
        {integration.connected && (
          <p style={{ fontSize: 12, color: 'var(--text-tertiary)', margin: '4px 0 0' }}>
            Last synced: {formatDate(integration.last_synced_at)}
          </p>
        )}
      </div>
      <div style={{ flexShrink: 0 }}>
        {!integration.connected ? (
          <button
            onClick={handleConnect}
            style={{
              padding: '7px 16px',
              borderRadius: 8,
              background: 'var(--accent)',
              color: '#fff',
              border: 'none',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Connect
          </button>
        ) : confirming ? (
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              onClick={() => revoke.mutate()}
              disabled={revoke.isPending}
              style={{
                padding: '5px 12px',
                borderRadius: 7,
                background: '#ef4444',
                color: '#fff',
                border: 'none',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {revoke.isPending ? '…' : 'Disconnect'}
            </button>
            <button
              onClick={() => setConfirming(false)}
              style={{
                padding: '5px 10px',
                borderRadius: 7,
                background: 'transparent',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border)',
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            onClick={() => setConfirming(true)}
            style={{
              padding: '7px 14px',
              borderRadius: 8,
              background: 'transparent',
              color: 'var(--text-secondary)',
              border: '1px solid var(--border)',
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            Disconnect
          </button>
        )}
      </div>
    </div>
  );
}

export default function Settings() {
  const { data: integrations, isLoading, error } = useQuery({
    queryKey: ['integrations'],
    queryFn: listIntegrations,
  });

  return (
    <div style={{ padding: '20px 16px', maxWidth: 600, margin: '0 auto' }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px' }}>Settings</h1>
      <p style={{ fontSize: 14, color: 'var(--text-secondary)', margin: '0 0 24px' }}>
        Connect external tools so VICI can track your progress automatically.
      </p>

      <h2 style={{ fontSize: 15, fontWeight: 600, margin: '0 0 12px', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-secondary)' }}>
        Integrations
      </h2>

      {isLoading && (
        <p style={{ color: 'var(--text-secondary)', fontSize: 14 }}>Loading…</p>
      )}
      {error && (
        <p style={{ color: '#ef4444', fontSize: 14 }}>{(error as Error).message}</p>
      )}
      {integrations && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {integrations.map((integration) => (
            <IntegrationCard key={integration.provider} integration={integration} />
          ))}
        </div>
      )}
    </div>
  );
}
