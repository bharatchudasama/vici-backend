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
  Sse,
  HttpCode,
  HttpStatus,
  type MessageEvent,
} from '@nestjs/common';
import { Observable } from 'rxjs';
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

  /** POST /api/v1/goals
   *  Validates clarity + feasibility, infers domain, enforces quota, saves goal.
   *  Returns 400 with clarification options if goal is vague or infeasible.
   *  Returns 403 if user exceeds active goal quota.
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateGoalDto) {
    return this.goalsService.create(user, dto);
  }

  /** GET /api/v1/goals — list all goals for authenticated user. */
  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.goalsService.findAll(user.id);
  }

  /** GET /api/v1/goals/:id — get goal detail with phases + milestones. */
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
   * GET /api/v1/goals/:id/breakdown  (Server-Sent Events)
   *
   * Streams two event types:
   *   { type: 'token', text: '...' }  — live LLM tokens (conversational summary)
   *   { type: 'done',  phases: [...] } — final saved phases + milestones JSON
   *
   * Client usage:
   *   const es = new EventSource('/api/v1/goals/<id>/breakdown');
   *   es.onmessage = e => { const d = JSON.parse(e.data); ... };
   */
  @Sse(':id/breakdown')
  streamBreakdown(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      void (async () => {
        try {
          for await (const event of this.goalsService.streamBreakdown(user.id, id)) {
            subscriber.next(event);
          }
          subscriber.complete();
        } catch (err) {
          subscriber.error(err);
        }
      })();
    });
  }
}
