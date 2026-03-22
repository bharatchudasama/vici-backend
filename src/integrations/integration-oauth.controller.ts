/**
 * IntegrationOAuthController
 *
 * Handles OAuth connect/callback/revoke for all external integrations.
 * Callback endpoints are public (no JWT required) — state param encodes userId.
 */
import {
  Controller,
  Get,
  Delete,
  Param,
  Query,
  Redirect,
  UseGuards,
  HttpCode,
  HttpStatus,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import { OAuthService, IntegrationProvider } from './oauth.service.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';

const VALID_PROVIDERS: IntegrationProvider[] = ['github', 'strava', 'google_calendar', 'notion', 'linear'];

function assertProvider(p: string): IntegrationProvider {
  if (!VALID_PROVIDERS.includes(p as IntegrationProvider)) {
    throw new BadRequestException(`Unknown provider: ${p}`);
  }
  return p as IntegrationProvider;
}

@Controller('integrations')
export class IntegrationOAuthController {
  private readonly logger = new Logger(IntegrationOAuthController.name);

  constructor(private readonly oauth: OAuthService) {}

  /** GET /integrations — list all providers with connection status */
  @Get()
  @UseGuards(SupabaseAuthGuard)
  async listIntegrations(@CurrentUser() user: { id: string }) {
    return this.oauth.listConnected(user.id);
  }

  /** GET /integrations/:provider/connect — redirect user to provider OAuth page */
  @Get(':provider/connect')
  @UseGuards(SupabaseAuthGuard)
  @Redirect()
  connectIntegration(
    @Param('provider') providerRaw: string,
    @CurrentUser() user: { id: string },
  ) {
    const provider = assertProvider(providerRaw);
    const url = this.oauth.getAuthUrl(provider, user.id);
    this.logger.log(`[OAuth] Initiating ${provider} connect for user=${user.id}`);
    return { url, statusCode: HttpStatus.FOUND };
  }

  /** GET /integrations/:provider/callback — public, called by provider after user grants access */
  @Get(':provider/callback')
  async handleCallback(
    @Param('provider') providerRaw: string,
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error?: string,
  ) {
    const provider = assertProvider(providerRaw);

    if (error) {
      this.logger.warn(`[OAuth] ${provider} callback error: ${error}`);
      return { ok: false, error };
    }

    if (!code || !state) {
      throw new BadRequestException('Missing code or state parameter');
    }

    const { userId } = await this.oauth.handleCallback(provider, code, state);
    this.logger.log(`[OAuth] ${provider} connected for user=${userId}`);

    // Return simple success page — in production this would redirect to the webapp
    return {
      ok: true,
      provider,
      message: `${provider} connected successfully. You may close this window.`,
    };
  }

  /** DELETE /integrations/:provider/revoke — disconnect a provider */
  @Delete(':provider/revoke')
  @UseGuards(SupabaseAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeIntegration(
    @Param('provider') providerRaw: string,
    @CurrentUser() user: { id: string },
  ) {
    const provider = assertProvider(providerRaw);
    await this.oauth.revokeToken(user.id, provider);
    this.logger.log(`[OAuth] Revoked ${provider} for user=${user.id}`);
  }
}
