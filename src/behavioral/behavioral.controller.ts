import {
  Controller,
  Get,
  Post,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { BehavioralSignalService } from './behavioral-signal.service.js';
import type { UserBehaviorProfile } from './behavioral-signal.service.js';

@Controller('behavioral')
@UseGuards(SupabaseAuthGuard)
export class BehavioralController {
  constructor(private readonly behavioral: BehavioralSignalService) {}

  /** Return the user's most recent persisted behavioral profile. */
  @Get('profile')
  async getProfile(
    @CurrentUser() user: AuthUser,
  ): Promise<{ profile: UserBehaviorProfile | null }> {
    const profile = await this.behavioral.loadProfile(user.id);
    return { profile };
  }

  /**
   * Trigger an on-demand recompute and persist of the user's behavioral profile.
   * Useful for testing and for the Settings page "Refresh" button.
   */
  @Post('profile/compute')
  @HttpCode(HttpStatus.OK)
  async computeProfile(
    @CurrentUser() user: AuthUser,
  ): Promise<{ profile: UserBehaviorProfile | null; updated: boolean }> {
    const updated = await this.behavioral.computeAndPersist(user.id);
    const profile = updated ? await this.behavioral.loadProfile(user.id) : null;
    return { profile, updated };
  }
}
