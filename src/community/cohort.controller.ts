import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { CohortService } from './cohort.service.js';
import {
  CreateCohortDto,
  JoinByCodeDto,
  PostMessageDto,
  JoinRequestDto,
} from './dto/create-cohort.dto.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';

@Controller('cohorts')
@UseGuards(SupabaseAuthGuard)
export class CohortController {
  constructor(private readonly cohortService: CohortService) {}

  /** POST /api/v1/cohorts */
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCohortDto) {
    return this.cohortService.create(user.id, dto);
  }

  /**
   * GET /api/v1/cohorts/suggestions
   * Returns up to 3 public cohorts matching the user's active goal domain.
   * Accepts ?domain= query param (used by GoalsController SSE stream to suggest cohorts).
   */
  @Get('suggestions')
  suggestions(@Query('domain') domain: string) {
    if (!domain) return [];
    return this.cohortService.suggestForGoal(domain);
  }

  /** GET /api/v1/cohorts/search?q=jee */
  @Get('search')
  search(@Query('q') query: string) {
    if (!query?.trim()) return [];
    return this.cohortService.search(query.trim());
  }

  /** GET /api/v1/cohorts/mine */
  @Get('mine')
  getMine(@CurrentUser() user: AuthUser) {
    return this.cohortService.getMine(user.id);
  }

  /** GET /api/v1/cohorts/:id */
  @Get(':id')
  getById(@Param('id', ParseUUIDPipe) cohortId: string) {
    return this.cohortService.getById(cohortId);
  }

  /** POST /api/v1/cohorts/:id/join */
  @Post(':id/join')
  @HttpCode(HttpStatus.OK)
  join(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
    @Body() dto: JoinRequestDto,
  ) {
    return this.cohortService.join(user.id, cohortId, dto.message);
  }

  /** POST /api/v1/cohorts/join-by-code */
  @Post('join-by-code')
  joinByCode(@CurrentUser() user: AuthUser, @Body() dto: JoinByCodeDto) {
    return this.cohortService.joinByInviteCode(user.id, dto.invite_code);
  }

  /** POST /api/v1/cohorts/:id/leave */
  @Post(':id/leave')
  @HttpCode(HttpStatus.NO_CONTENT)
  async leave(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
  ): Promise<void> {
    await this.cohortService.leave(user.id, cohortId);
  }

  /** GET /api/v1/cohorts/:id/members */
  @Get(':id/members')
  getMembers(@Param('id', ParseUUIDPipe) cohortId: string) {
    return this.cohortService.getMembers(cohortId);
  }

  /**
   * GET /api/v1/cohorts/:id/messages?cursor=ISO&limit=20
   * cursor-based pagination, newest first
   */
  @Get(':id/messages')
  getMessages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const cursorDate = cursor ? new Date(cursor) : undefined;
    const pageLimit = Math.min(Math.max(parseInt(limit ?? '20', 10) || 20, 1), 100);
    return this.cohortService.getMessages(user.id, cohortId, cursorDate, pageLimit);
  }

  /** POST /api/v1/cohorts/:id/messages */
  @Post(':id/messages')
  postMessage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
    @Body() dto: PostMessageDto,
  ) {
    return this.cohortService.postMessage(user.id, cohortId, dto.content);
  }

  /** GET /api/v1/cohorts/:id/requests */
  @Get(':id/requests')
  getPendingRequests(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
  ) {
    return this.cohortService.getPendingRequests(user.id, cohortId);
  }

  /** POST /api/v1/cohorts/:id/requests/:requestId/approve */
  @Post(':id/requests/:requestId/approve')
  @HttpCode(HttpStatus.NO_CONTENT)
  async approveRequest(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) _cohortId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
  ): Promise<void> {
    await this.cohortService.approveRequest(user.id, requestId);
  }

  /** POST /api/v1/cohorts/:id/requests/:requestId/reject */
  @Post(':id/requests/:requestId/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  async rejectRequest(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) _cohortId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
  ): Promise<void> {
    await this.cohortService.rejectRequest(user.id, requestId);
  }
}
