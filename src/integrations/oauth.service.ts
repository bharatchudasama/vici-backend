/**
 * OAuthService
 *
 * Manages OAuth 2.0 flows for all external integrations.
 *
 * Token encryption: AES-256-GCM. Key from INTEGRATION_ENCRYPTION_KEY env var (32-byte hex).
 * Each token gets a unique 12-byte random IV prepended to the ciphertext.
 * Stored format: hex(iv + authTag + ciphertext)
 *
 * Supported providers: github | strava | google_calendar | notion | linear
 */
import { Injectable, Logger, BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from '../supabase/supabase.service.js';
import * as crypto from 'crypto';

export type IntegrationProvider = 'github' | 'strava' | 'google_calendar' | 'notion' | 'linear';

export interface IntegrationStatus {
  provider: IntegrationProvider;
  connected: boolean;
  connected_at?: string;
  last_synced_at?: string;
  scopes: string[];
}

interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  authUrl: string;
  tokenUrl: string;
  scopes: string[];
  redirectPath: string; // path segment only — base URL added at runtime
}

const PROVIDER_CONFIGS: Record<IntegrationProvider, Omit<OAuthConfig, 'clientId' | 'clientSecret'>> = {
  github: {
    authUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scopes: ['read:user', 'repo'],
    redirectPath: '/api/v1/integrations/github/callback',
  },
  strava: {
    authUrl: 'https://www.strava.com/oauth/authorize',
    tokenUrl: 'https://www.strava.com/oauth/token',
    scopes: ['read', 'activity:read_all'],
    redirectPath: '/api/v1/integrations/strava/callback',
  },
  google_calendar: {
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scopes: ['https://www.googleapis.com/auth/calendar.readonly'],
    redirectPath: '/api/v1/integrations/google_calendar/callback',
  },
  notion: {
    authUrl: 'https://api.notion.com/v1/oauth/authorize',
    tokenUrl: 'https://api.notion.com/v1/oauth/token',
    scopes: ['read_content'],
    redirectPath: '/api/v1/integrations/notion/callback',
  },
  linear: {
    authUrl: 'https://linear.app/oauth/authorize',
    tokenUrl: 'https://api.linear.app/oauth/token',
    scopes: ['read'],
    redirectPath: '/api/v1/integrations/linear/callback',
  },
};

// GitHub doesn't expire tokens
const PROVIDERS_WITHOUT_EXPIRY = new Set<IntegrationProvider>(['github', 'notion']);

@Injectable()
export class OAuthService {
  private readonly logger = new Logger(OAuthService.name);
  private readonly encryptionKey: Buffer;
  private readonly appBaseUrl: string;

  constructor(
    private readonly config: ConfigService,
    private readonly supabase: SupabaseService,
  ) {
    const keyHex = this.config.get<string>('INTEGRATION_ENCRYPTION_KEY') ?? '';
    if (keyHex.length === 64) {
      this.encryptionKey = Buffer.from(keyHex, 'hex');
    } else {
      // Dev fallback — 32 zero bytes. Logs a warning.
      this.encryptionKey = Buffer.alloc(32);
      this.logger.warn('[OAuth] INTEGRATION_ENCRYPTION_KEY not set — using insecure dev key');
    }
    this.appBaseUrl = this.config.get<string>('APP_BASE_URL') ?? 'http://localhost:3000';
  }

  // ── Encryption helpers ────────────────────────────────────────────────────

  private encrypt(plaintext: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    // Format: hex(iv[12] + authTag[16] + ciphertext)
    return Buffer.concat([iv, authTag, encrypted]).toString('hex');
  }

  private decrypt(hex: string): string {
    const buf = Buffer.from(hex, 'hex');
    const iv = buf.subarray(0, 12);
    const authTag = buf.subarray(12, 28);
    const ciphertext = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.encryptionKey, iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }

  // ── State encoding ────────────────────────────────────────────────────────

  encodeState(userId: string, provider: IntegrationProvider): string {
    return Buffer.from(`${userId}:${provider}:${Date.now()}`).toString('base64url');
  }

  decodeState(state: string): { userId: string; provider: IntegrationProvider } {
    try {
      const decoded = Buffer.from(state, 'base64url').toString('utf8');
      const [userId, provider] = decoded.split(':');
      if (!userId || !provider) throw new Error('Invalid state');
      return { userId, provider: provider as IntegrationProvider };
    } catch {
      throw new BadRequestException('Invalid OAuth state parameter');
    }
  }

  // ── Auth URL generation ───────────────────────────────────────────────────

  getAuthUrl(provider: IntegrationProvider, userId: string): string {
    const base = PROVIDER_CONFIGS[provider];
    const clientId = this.getClientId(provider);
    const redirectUri = `${this.appBaseUrl}${base.redirectPath}`;
    const state = this.encodeState(userId, provider);

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: base.scopes.join(' '),
      state,
      response_type: 'code',
    });

    // Provider-specific extras
    if (provider === 'google_calendar') {
      params.set('access_type', 'offline');
      params.set('prompt', 'consent');
    }
    if (provider === 'strava') {
      params.set('approval_prompt', 'force');
    }

    return `${base.authUrl}?${params.toString()}`;
  }

  // ── Token exchange (callback handler) ────────────────────────────────────

  async handleCallback(
    provider: IntegrationProvider,
    code: string,
    state: string,
  ): Promise<{ userId: string }> {
    const { userId } = this.decodeState(state);

    const base = PROVIDER_CONFIGS[provider];
    const clientId = this.getClientId(provider);
    const clientSecret = this.getClientSecret(provider);
    const redirectUri = `${this.appBaseUrl}${base.redirectPath}`;

    // Exchange code for token
    const tokenResponse = await this.fetchToken(provider, base.tokenUrl, {
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });

    const accessToken: string = tokenResponse.access_token as string;
    const refreshToken: string | undefined = tokenResponse.refresh_token as string | undefined;
    const expiresIn: number | undefined = tokenResponse.expires_in as number | undefined;
    const scopes: string[] = this.parseScopes(provider, tokenResponse);
    const providerUserId = await this.fetchProviderUserId(provider, accessToken);

    const tokenExpiry =
      expiresIn && !PROVIDERS_WITHOUT_EXPIRY.has(provider)
        ? new Date(Date.now() + expiresIn * 1000).toISOString()
        : undefined;

    await this.supabase.admin
      .from('integration_tokens')
      .upsert(
        {
          user_id: userId,
          provider,
          access_token: this.encrypt(accessToken),
          refresh_token: refreshToken ? this.encrypt(refreshToken) : null,
          token_expiry: tokenExpiry ?? null,
          scopes,
          provider_user_id: providerUserId ?? null,
          connected_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,provider' },
      );

    this.logger.log(`[OAuth] Connected ${provider} for user=${userId}`);
    return { userId };
  }

  // ── Token retrieval (with auto-refresh) ──────────────────────────────────

  async getValidToken(userId: string, provider: IntegrationProvider): Promise<string | null> {
    const { data } = await this.supabase.admin
      .from('integration_tokens')
      .select('access_token, refresh_token, token_expiry')
      .eq('user_id', userId)
      .eq('provider', provider)
      .maybeSingle();

    if (!data) return null;

    const row = data as {
      access_token: string;
      refresh_token: string | null;
      token_expiry: string | null;
    };

    // Check if token needs refresh (within 5 minutes of expiry)
    if (
      row.token_expiry &&
      !PROVIDERS_WITHOUT_EXPIRY.has(provider) &&
      row.refresh_token &&
      new Date(row.token_expiry).getTime() - Date.now() < 5 * 60 * 1000
    ) {
      return this.refreshToken(userId, provider, row.refresh_token);
    }

    try {
      return this.decrypt(row.access_token);
    } catch {
      this.logger.warn(`[OAuth] Failed to decrypt token for user=${userId} provider=${provider}`);
      return null;
    }
  }

  // ── Revocation ────────────────────────────────────────────────────────────

  async revokeToken(userId: string, provider: IntegrationProvider): Promise<void> {
    await this.supabase.admin
      .from('integration_tokens')
      .delete()
      .eq('user_id', userId)
      .eq('provider', provider);
    this.logger.log(`[OAuth] Revoked ${provider} for user=${userId}`);
  }

  // ── List connected integrations ───────────────────────────────────────────

  async listConnected(userId: string): Promise<IntegrationStatus[]> {
    const { data } = await this.supabase.admin
      .from('integration_tokens')
      .select('provider, connected_at, last_synced_at, scopes')
      .eq('user_id', userId);

    const connected = new Map<string, IntegrationStatus>();
    for (const row of (data ?? []) as Array<{
      provider: string;
      connected_at: string;
      last_synced_at: string | null;
      scopes: string[];
    }>) {
      connected.set(row.provider, {
        provider: row.provider as IntegrationProvider,
        connected: true,
        connected_at: row.connected_at,
        last_synced_at: row.last_synced_at ?? undefined,
        scopes: row.scopes,
      });
    }

    // Return all providers with connection status
    const allProviders: IntegrationProvider[] = ['github', 'strava', 'google_calendar', 'notion', 'linear'];
    return allProviders.map((p) => connected.get(p) ?? { provider: p, connected: false, scopes: [] });
  }

  /** Returns list of provider names the user has connected. */
  async getConnectedProviders(userId: string): Promise<IntegrationProvider[]> {
    const { data } = await this.supabase.admin
      .from('integration_tokens')
      .select('provider')
      .eq('user_id', userId);
    return (data ?? []).map((r: { provider: string }) => r.provider as IntegrationProvider);
  }

  /** Mark a provider as synced. */
  async markSynced(userId: string, provider: IntegrationProvider): Promise<void> {
    await this.supabase.admin
      .from('integration_tokens')
      .update({ last_synced_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('provider', provider);
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  private async refreshToken(
    userId: string,
    provider: IntegrationProvider,
    encryptedRefreshToken: string,
  ): Promise<string | null> {
    try {
      const refreshToken = this.decrypt(encryptedRefreshToken);
      const base = PROVIDER_CONFIGS[provider];
      const tokenResponse = await this.fetchToken(provider, base.tokenUrl, {
        client_id: this.getClientId(provider),
        client_secret: this.getClientSecret(provider),
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      });

      const newAccess: string = tokenResponse.access_token as string;
      const newRefresh: string | undefined = (tokenResponse.refresh_token as string | undefined) ?? undefined;
      const expiresIn: number | undefined = tokenResponse.expires_in as number | undefined;

      await this.supabase.admin
        .from('integration_tokens')
        .update({
          access_token: this.encrypt(newAccess),
          refresh_token: newRefresh ? this.encrypt(newRefresh) : undefined,
          token_expiry: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : undefined,
        })
        .eq('user_id', userId)
        .eq('provider', provider);

      this.logger.log(`[OAuth] Refreshed token for provider=${provider} user=${userId}`);
      return newAccess;
    } catch (err) {
      this.logger.warn(`[OAuth] Token refresh failed for ${provider}: ${(err as Error).message}`);
      return null;
    }
  }

  private async fetchToken(
    provider: IntegrationProvider,
    url: string,
    body: Record<string, string>,
  ): Promise<Record<string, unknown>> {
    const headers: Record<string, string> = {
      'Accept': 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    };

    // Notion uses Basic auth
    if (provider === 'notion') {
      const credentials = Buffer.from(`${body.client_id}:${body.client_secret}`).toString('base64');
      headers['Authorization'] = `Basic ${credentials}`;
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: new URLSearchParams(body).toString(),
    });

    if (!res.ok) {
      throw new UnauthorizedException(
        `OAuth token exchange failed for ${provider}: ${res.status} ${await res.text()}`,
      );
    }

    return res.json() as Promise<Record<string, unknown>>;
  }

  private parseScopes(provider: IntegrationProvider, tokenResponse: Record<string, unknown>): string[] {
    const raw = tokenResponse.scope ?? tokenResponse.scopes ?? '';
    if (Array.isArray(raw)) return raw as string[];
    if (typeof raw === 'string') return raw.split(/[, ]+/).filter(Boolean);
    return PROVIDER_CONFIGS[provider].scopes;
  }

  private async fetchProviderUserId(
    provider: IntegrationProvider,
    accessToken: string,
  ): Promise<string | null> {
    try {
      if (provider === 'github') {
        const res = await fetch('https://api.github.com/user', {
          headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json' },
        });
        const data = await res.json() as Record<string, unknown>;
        return String(data.id ?? data.login ?? '');
      }
      if (provider === 'strava') {
        const res = await fetch('https://www.strava.com/api/v3/athlete', {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const data = await res.json() as Record<string, unknown>;
        return String(data.id ?? '');
      }
    } catch { /* non-fatal */ }
    return null;
  }

  private getClientId(provider: IntegrationProvider): string {
    const envMap: Record<IntegrationProvider, string> = {
      github: 'GITHUB_CLIENT_ID',
      strava: 'STRAVA_CLIENT_ID',
      google_calendar: 'GOOGLE_CLIENT_ID',
      notion: 'NOTION_CLIENT_ID',
      linear: 'LINEAR_CLIENT_ID',
    };
    return this.config.get<string>(envMap[provider]) ?? '';
  }

  private getClientSecret(provider: IntegrationProvider): string {
    const envMap: Record<IntegrationProvider, string> = {
      github: 'GITHUB_CLIENT_SECRET',
      strava: 'STRAVA_CLIENT_SECRET',
      google_calendar: 'GOOGLE_CLIENT_SECRET',
      notion: 'NOTION_CLIENT_SECRET',
      linear: 'LINEAR_CLIENT_SECRET',
    };
    return this.config.get<string>(envMap[provider]) ?? '';
  }
}
