import {
  Controller,
  Post,
  Get,
  Patch,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { ReshufflingService } from './reshuffling.service.js';
import { ReshuffleGoalDto, PlanWeekDto } from './dto/reshuffle.dto.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';

@Controller('api/v1')
@UseGuards(SupabaseAuthGuard)
export class ReshufflingController {
  constructor(private readonly reshuffling: ReshufflingService) {}

  /**
   * POST /api/v1/goals/:id/reshuffle
   * Trigger strategic reshuffle — returns a proposal (does NOT apply it).
   */
  @Post('goals/:id/reshuffle')
  @HttpCode(HttpStatus.CREATED)
  async triggerReshuffle(
    @Param('id') goalId: string,
    @Body() dto: ReshuffleGoalDto,
    @CurrentUser() user: AuthUser,
  ) {
    const proposal = await this.reshuffling.strategicReshuffle(
      goalId,
      user.id,
      dto.reason,
    );
    return { proposal };
  }

  /**
   * GET /api/v1/goals/:id/reshuffle/diff
   * Get the current pending reshuffle diff (side-by-side old_plan vs new_plan).
   */
  @Get('goals/:id/reshuffle/diff')
  async getDiff(
    @Param('id') goalId: string,
    @CurrentUser() user: AuthUser,
  ) {
    const diff = await this.reshuffling.getDiff(goalId, user.id);
    return { diff };
  }

  /**
   * POST /api/v1/goals/:id/reshuffle/confirm
   * Apply the pending proposal + auto-chain plan-week for current week.
   */
  @Post('goals/:id/reshuffle/confirm')
  @HttpCode(HttpStatus.OK)
  async confirmReshuffle(
    @Param('id') goalId: string,
    @CurrentUser() user: AuthUser,
  ) {
    const result = await this.reshuffling.confirmReshuffle(goalId, user.id);
    return result;
  }

  /**
   * POST /api/v1/goals/:id/reshuffle/reject
   * Reject the pending proposal — no changes applied.
   */
  @Post('goals/:id/reshuffle/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  async rejectReshuffle(
    @Param('id') goalId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.reshuffling.rejectReshuffle(goalId, user.id);
  }

  /**
   * POST /api/v1/goals/:id/plan-week
   * Plan the current active week: generate scheduled_blocks via DAILY_SCHEDULE LLM.
   * Body: optional { week_start: 'YYYY-MM-DD' } for testing override.
   */
  @Post('goals/:id/plan-week')
  @HttpCode(HttpStatus.CREATED)
  async planWeek(
    @Param('id') goalId: string,
    @Body() dto: PlanWeekDto,
    @CurrentUser() user: AuthUser,
  ) {
    const schedule = await this.reshuffling.planWeek(
      goalId,
      user.id,
      dto.week_start,
    );
    return { scheduled_blocks: schedule };
  }

  /**
   * PATCH /api/v1/scheduled-blocks/:blockId/complete
   * Mark a scheduled_block as completed + fire energy pattern learning.
   */
  @Patch('scheduled-blocks/:blockId/complete')
  @HttpCode(HttpStatus.OK)
  async completeBlock(
    @Param('blockId') blockId: string,
    @CurrentUser() user: AuthUser,
  ) {
    const result = await this.reshuffling.completeBlock(blockId, user.id);
    return result;
  }
}
