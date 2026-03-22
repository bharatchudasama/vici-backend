import {
  Controller,
  Get,
  Post,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { VelocityService } from './velocity.service.js';
import type { GoalVelocity } from './velocity.service.js';

@Controller('velocity')
@UseGuards(SupabaseAuthGuard)
export class VelocityController {
  constructor(private readonly velocity: VelocityService) {}

  /** Latest snapshot for a specific goal */
  @Get(':goalId')
  async getGoalVelocity(
    @CurrentUser() user: AuthUser,
    @Param('goalId') goalId: string,
  ): Promise<{ velocity: GoalVelocity | null }> {
    const velocity = await this.velocity.loadSnapshot(user.id, goalId);
    return { velocity };
  }

  /** All latest snapshots for the authenticated user */
  @Get()
  async getAllVelocities(
    @CurrentUser() user: AuthUser,
  ): Promise<{ velocities: GoalVelocity[] }> {
    const velocities = await this.velocity.loadAllSnapshots(user.id);
    return { velocities };
  }

  /** On-demand recompute + persist for a specific goal */
  @Post(':goalId/compute')
  @HttpCode(HttpStatus.OK)
  async computeVelocity(
    @CurrentUser() user: AuthUser,
    @Param('goalId') goalId: string,
  ): Promise<{ velocity: GoalVelocity | null }> {
    const velocity = await this.velocity.computeAndPersist(user.id, goalId);
    return { velocity };
  }
}
