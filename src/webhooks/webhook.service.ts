import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import * as Bull from 'bull';
import * as crypto from 'crypto';
import { AgentStateService } from '../agentic/agent-state.service.js';
import { AgenticService } from '../agentic/agentic.service.js';
import { SupabaseService } from '../supabase/supabase.service.js';
import { buildIntegrationEventPrompt } from '../agentic/utils/integration-event-prompt.util.js';
import type { AgentRunJobData } from '../agentic/interfaces/agentic.interface.js';

export interface WebhookResult {
  status: 'queued' | 'ignored';
  session_id?: string;
  reason?: string;
}

/** Supported platforms and their HMAC secret env var names */
const PLATFORM_SECRET_ENV: Record<string, string> = {
  github: 'WEBHOOK_SECRET_GITHUB',
  strava: 'WEBHOOK_SECRET_STRAVA',
  linear: 'WEBHOOK_SECRET_LINEAR',
  stripe: 'WEBHOOK_SECRET_STRIPE',
  slack: 'WEBHOOK_SECRET_SLACK',
};

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly agentState: AgentStateService,
    private readonly agenticService: AgenticService,
    @InjectQueue('proactive') private readonly proactiveQueue: Bull.Queue,
  ) {}

  /**
   * Verify the HMAC signature of the incoming webhook.
   * Returns true if signature is valid or if no secret is configured (dev mode).
   */
  verifySignature(
    platform: string,
    rawBody: Buffer,
    signatureHeader: string | undefined,
  ): boolean {
    const envKey = PLATFORM_SECRET_ENV[platform];
    if (!envKey) return true; // unknown platform — allow through (will 404 at route level)

    const secret = process.env[envKey];
    if (!secret) {
      // No secret configured — warn but allow (dev/test mode)
      this.logger.warn(`[Webhook] No secret configured for ${platform} (${envKey}). Skipping HMAC.`);
      return true;
    }

    if (!signatureHeader) {
      this.logger.warn(`[Webhook] Missing signature header for ${platform}`);
      return false;
    }

    // Platform-specific signature formats
    let expected: string;
    switch (platform) {
      case 'github': {
        // X-Hub-Signature-256: sha256=<hex>
        const hmac = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
        expected = `sha256=${hmac}`;
        break;
      }
      case 'stripe': {
        // Stripe-Signature: t=<ts>,v1=<hex>
        const parts = signatureHeader.split(',');
        const tPart = parts.find((p) => p.startsWith('t='));
        const v1Part = parts.find((p) => p.startsWith('v1='));
        if (!tPart || !v1Part) return false;
        const ts = tPart.slice(2);
        const signedPayload = `${ts}.${rawBody.toString('utf-8')}`;
        const hmac = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
        expected = `v1=${hmac}`;
        return v1Part === expected;
      }
      case 'linear': {
        // Linear-Signature: <hex>
        const hmac = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
        expected = hmac;
        break;
      }
      default: {
        // Generic: sha256=<hex>
        const hmac = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
        expected = `sha256=${hmac}`;
        break;
      }
    }

    return crypto.timingSafeEqual(
      Buffer.from(signatureHeader),
      Buffer.from(expected),
    );
  }

  /**
   * Route an incoming webhook event to the correct VICI user and queue an agent run.
   * Looks up the user by their webhook token (stored in agentic_permissions.integration_configs).
   */
  async handle(
    platform: string,
    event: string,
    data: Record<string, unknown>,
    webhookToken: string | undefined,
  ): Promise<WebhookResult> {
    // Resolve user from webhook token
    const userId = await this.resolveUser(platform, webhookToken);
    if (!userId) {
      this.logger.warn(`[Webhook] Could not resolve user for platform=${platform}`);
      return { status: 'ignored', reason: 'user_not_found' };
    }

    // Check if user has this integration enabled
    const { data: perms } = await this.supabase.admin
      .from('agentic_permissions')
      .select('enabled_integrations')
      .eq('user_id', userId)
      .single();

    const enabled = ((perms as { enabled_integrations?: string[] } | null)?.enabled_integrations ?? []);
    if (!enabled.includes(platform)) {
      return { status: 'ignored', reason: 'integration_not_enabled' };
    }

    const taskPrompt = buildIntegrationEventPrompt(platform, event, data);

    const agenticTask = await this.agenticService.create({
      user_id: userId,
      task_type: 'generic',
      classification: 'FULL_EXECUTE',
      status: 'pending',
      input_data: { integration: platform, event, data, task: taskPrompt },
    });

    const session = await this.agentState.createSession({
      userId,
      triggerType: 'scheduled',
      triggerData: {
        integration: platform,
        event,
        triggeredAt: new Date().toISOString(),
      },
      agenticTaskId: agenticTask.agentic_task_id,
    });

    await this.agenticService.update(agenticTask.agentic_task_id, { status: 'executing' });

    const jobData: AgentRunJobData = {
      sessionId: session.id,
      userId,
      task: taskPrompt,
      triggeredAt: new Date().toISOString(),
    };

    const job = await this.proactiveQueue.add('agent-run', jobData, {
      attempts: 2,
      backoff: { type: 'fixed', delay: 5000 },
      removeOnComplete: 50,
      removeOnFail: 200,
    });

    this.logger.log(
      `[Webhook] queued agent run: platform=${platform} event=${event} session=${session.id} job=${String(job.id)}`,
    );

    return { status: 'queued', session_id: session.id };
  }

  /**
   * Resolve userId from the webhook token.
   * Webhook tokens are stored in agentic_permissions.integration_configs as:
   * { github: { webhook_token: '<uuid>' }, strava: { webhook_token: '<uuid>' } }
   */
  private async resolveUser(platform: string, token: string | undefined): Promise<string | null> {
    if (!token) return null;

    // Query by integration_configs->platform->webhook_token
    const { data } = await this.supabase.admin
      .from('agentic_permissions')
      .select('user_id')
      .eq(`integration_configs->>${platform}->webhook_token` as never, token)
      .limit(1)
      .single();

    return (data as { user_id: string } | null)?.user_id ?? null;
  }
}
