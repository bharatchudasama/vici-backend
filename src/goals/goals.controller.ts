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
} from '@nestjs/common';
import type { Response } from 'express';
import { GoalsService } from './goals.service.js';
import { CreateGoalDto } from './dto/create-goal.dto.js';
import { UpdateGoalDto } from './dto/update-goal.dto.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';

@Controller('goals')
@UseGuards(SupabaseAuthGuard)
export class GoalsController {
  constructor(private readonly goalsService: GoalsService) {}

  /** POST /api/v1/goals */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateGoalDto) {
    return this.goalsService.create(user, dto);
  }

  /** GET /api/v1/goals */
  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.goalsService.findAll(user.id);
  }

  /**
   * GET /api/v1/goals/:id/breakdown  (Server-Sent Events)
   *
   * Must be declared BEFORE the generic :id route so NestJS
   * doesn't treat "breakdown" as a UUID.
   *
   * Streams two event types:
   *   data: {"type":"token","text":"..."}   — live LLM tokens
   *   data: {"type":"done","phases":[...]}  — final persisted plan
   *   data: {"type":"error","message":"..."} — on failure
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
}
