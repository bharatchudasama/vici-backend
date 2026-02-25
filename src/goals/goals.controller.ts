import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseUUIDPipe,
  UseGuards,
  HttpCode,
  HttpStatus,
  Res,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { GoalsService } from './goals.service.js';
import { CreateGoalDto } from './dto/create-goal.dto.js';
import { UpdateGoalDto } from './dto/update-goal.dto.js';
import { SkillTrackerService } from '../personalization/skill-tracker.service.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';

@Controller('goals')
@UseGuards(SupabaseAuthGuard)
export class GoalsController {
  private readonly logger = new Logger(GoalsController.name);

  constructor(
    private readonly goalsService: GoalsService,
    private readonly skillTracker: SkillTrackerService,
  ) {}

  /**
   * POST /api/v1/goals  (Server-Sent Events)
   *
   * Unified create + breakdown in one SSE connection.
   * The client sends the goal payload; the server:
   *   1. Validates + infers domain (Tier 1, fast)
   *   2a. Emits {type:'validation_error', code, ...} and closes on failure
   *   2b. On success: saves goal, emits {type:'goal_created', goal:{...}},
   *       then immediately streams the AI breakdown tokens,
   *       finally emits {type:'done', goalId, phases:[...]}
   *
   * Client must read this as an SSE stream (via fetch + ReadableStream reader),
   * NOT as a plain JSON response.
   */
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateGoalDto,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache,no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const send = (payload: Record<string, unknown>): void => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      for await (const event of this.goalsService.createAndStream(user, dto)) {
        send(event);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      send({ type: 'error', message });
    }

    res.end();
  }

  /** GET /api/v1/goals */
  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.goalsService.findAll(user.id);
  }

  /**
   * GET /api/v1/goals/dashboard
   *
   * Returns all active goals with current-week and next-week milestones
   * plus phase progress — used by the multi-goal weekly dashboard.
   *
   * IMPORTANT: Declared before `:id` routes to avoid routing collision.
   */
  @Get('dashboard')
  getDashboard(@CurrentUser() user: AuthUser) {
    return this.goalsService.getDashboard(user.id);
  }

  /**
   * GET /api/v1/goals/:id/breakdown  (Server-Sent Events)
   *
   * Retry endpoint — re-streams breakdown for an already-created goal.
   * Declared BEFORE :id route so "breakdown" is not treated as a UUID.
   */
  @Get(':id/breakdown')
  async breakdown(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache,no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const send = (payload: Record<string, unknown>): void => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      for await (const payload of this.goalsService.streamBreakdown(user.id, id)) {
        send(payload);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      send({ type: 'error', message });
    }

    res.end();
  }

  /** GET /api/v1/goals/:id */
  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.goalsService.findOneWithPhases(user.id, id);
  }

  /** PATCH /api/v1/goals/:id */
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGoalDto,
  ) {
    return this.goalsService.update(user.id, id, dto);
  }

  /** DELETE /api/v1/goals/:id — soft-delete (sets status = 'abandoned'). */
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  archive(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.goalsService.archive(user.id, id);
  }

  /**
   * PATCH /api/v1/goals/:goalId/milestones/:milestoneId/complete
   *
   * Marks a milestone as completed. Side effects (fire-and-forget):
   *   - SkillTrackerService updates user skill_level (via activity_level_cache + LLM)
   *   - MemoryService extracts and stores the completion as a memory fact
   */
  @Patch(':goalId/milestones/:milestoneId/complete')
  @HttpCode(HttpStatus.OK)
  async completeMilestone(
    @CurrentUser() user: AuthUser,
    @Param('goalId', ParseUUIDPipe) goalId: string,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
  ) {
    const { milestone, domain, subdomain } = await this.goalsService.completeMilestone(
      user.id,
      goalId,
      milestoneId,
    );

    // Fire-and-forget: update domain/subdomain skill level (cache-first, LLM fallback)
    void this.skillTracker
      .onMilestoneCompleted(user.id, milestone.title, domain, subdomain)
      .catch((err: unknown) => {
        this.logger.error(`Skill tracking failed for milestone "${milestone.title}": ${String(err)}`);
      });

    return milestone;
  }
}
