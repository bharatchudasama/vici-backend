import {
  Controller,
  Post,
  Param,
  Headers,
  Body,
  Req,
  HttpCode,
  HttpStatus,
  BadRequestException,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { WebhookService } from './webhook.service.js';

const SUPPORTED_PLATFORMS = new Set([
  'github', 'strava', 'linear', 'stripe', 'slack', 'notion', 'todoist', 'apple_health',
]);

@Controller('webhooks')
export class WebhookController {
  private readonly logger = new Logger(WebhookController.name);

  constructor(private readonly webhookService: WebhookService) {}

  /**
   * POST /api/v1/webhooks/:platform
   *
   * Public endpoint — no JWT guard.
   * Each platform must either:
   *   (a) pass ?token=<webhook_token> as query param to identify the VICI user, OR
   *   (b) be matched to a user via payload fields (platform-specific logic in service)
   *
   * HMAC signature verification is done per platform using env vars:
   *   WEBHOOK_SECRET_GITHUB, WEBHOOK_SECRET_STRIPE, etc.
   *
   * Supported platforms: github, strava, linear, stripe, slack, notion, todoist, apple_health
   */
  @Post(':platform')
  @HttpCode(HttpStatus.OK)
  async receiveWebhook(
    @Param('platform') platform: string,
    @Req() req: Record<string, unknown> & { rawBody?: Buffer; query: Record<string, unknown>; headers: Record<string, string | string[] | undefined> },
    @Headers('x-hub-signature-256') githubSig?: string,
    @Headers('stripe-signature') stripeSig?: string,
    @Headers('linear-signature') linearSig?: string,
    @Headers('x-slack-signature') slackSig?: string,
    @Body() body?: Record<string, unknown>,
  ) {
    if (!SUPPORTED_PLATFORMS.has(platform)) {
      throw new BadRequestException(`Unsupported platform: ${platform}`);
    }

    // Select the right signature header per platform
    const signatureHeader = githubSig ?? stripeSig ?? linearSig ?? slackSig;

    // Verify HMAC signature
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(body ?? {}));
    const valid = this.webhookService.verifySignature(platform, rawBody, signatureHeader);
    if (!valid) {
      this.logger.warn(`[Webhook] Invalid signature for platform=${platform}`);
      throw new UnauthorizedException('Invalid webhook signature');
    }

    // Extract event type (platform-specific)
    const event = this.extractEventType(platform, body ?? {}, req.headers);

    // Extract webhook token from query params or payload
    const token = (req.query['token'] as string | undefined) ?? this.extractToken(platform, body ?? {});

    const result = await this.webhookService.handle(platform, event, body ?? {}, token);

    return result;
  }

  private extractEventType(
    platform: string,
    body: Record<string, unknown>,
    headers: Record<string, string | string[] | undefined>,
  ): string {
    switch (platform) {
      case 'github': {
        const headerVal = headers['x-github-event'];
        return typeof headerVal === 'string' ? headerVal : 'push';
      }
      case 'strava':
        return (body['aspect_type'] as string | undefined) ?? 'activity_created';
      case 'linear':
        return (body['action'] as string | undefined) ?? 'issue_status_changed';
      case 'stripe': {
        const evType = (body['type'] as string | undefined) ?? '';
        // stripe.charge.succeeded → charge_succeeded
        const parts = evType.split('.');
        return parts.length >= 2 ? `${parts[parts.length - 2]}_${parts[parts.length - 1]}` : evType;
      }
      case 'slack':
        return (body['event'] as Record<string, unknown> | undefined)?.['type'] as string ?? 'message_created';
      default:
        return (body['event'] as string | undefined) ?? 'default';
    }
  }

  private extractToken(platform: string, body: Record<string, unknown>): string | undefined {
    // Some platforms embed the user token in the payload (e.g. strava verify_token)
    if (platform === 'strava') {
      return body['hub.verify_token'] as string | undefined ?? body['verify_token'] as string | undefined;
    }
    return undefined;
  }
}
