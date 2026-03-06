import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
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
  CreateChannelDto,
  UpdateChannelDto,
  PostChannelMessageDto,
} from './dto/create-cohort.dto.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';

@Controller('cohorts')
@UseGuards(SupabaseAuthGuard)
export class CohortController {
  constructor(private readonly cohortService: CohortService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCohortDto) {
    return this.cohortService.create(user.id, dto);
  }

  @Get('suggestions')
  suggestions(@Query('domain') domain: string) {
    if (!domain) return [];
    return this.cohortService.suggestForGoal(domain);
  }

  @Get('search')
  search(@Query('q') query: string) {
    if (!query?.trim()) return [];
    return this.cohortService.search(query.trim());
  }

  @Get('mine')
  getMine(@CurrentUser() user: AuthUser) {
    return this.cohortService.getMine(user.id);
  }

  @Post('join-by-code')
  joinByCode(@CurrentUser() user: AuthUser, @Body() dto: JoinByCodeDto) {
    return this.cohortService.joinByInviteCode(user.id, dto.invite_code);
  }

  @Get(':id')
  getById(@Param('id', ParseUUIDPipe) cohortId: string) {
    return this.cohortService.getById(cohortId);
  }

  @Post(':id/join')
  @HttpCode(HttpStatus.OK)
  join(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
    @Body() dto: JoinRequestDto,
  ) {
    return this.cohortService.join(user.id, cohortId, dto.message);
  }

  @Post(':id/leave')
  @HttpCode(HttpStatus.NO_CONTENT)
  async leave(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
  ): Promise<void> {
    await this.cohortService.leave(user.id, cohortId);
  }

  @Get(':id/members')
  getMembers(@Param('id', ParseUUIDPipe) cohortId: string) {
    return this.cohortService.getMembers(cohortId);
  }

  // ── Legacy messages (cohort-level, routes to default channel) ─────────────

  @Get(':id/messages')
  getMessages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const cursorDate = cursor ? new Date(cursor) : undefined;
    const pageLimit = Math.min(
      Math.max(parseInt(limit ?? '20', 10) || 20, 1),
      100,
    );
    return this.cohortService.getMessages(
      user.id,
      cohortId,
      cursorDate,
      pageLimit,
    );
  }

  @Post(':id/messages')
  postMessage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
    @Body() dto: PostMessageDto,
  ) {
    return this.cohortService.postMessage(user.id, cohortId, dto.content);
  }

  // ── Channels ───────────────────────────────────────────────────────────────

  @Post(':id/channels')
  createChannel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
    @Body() dto: CreateChannelDto,
  ) {
    return this.cohortService.createChannel(user.id, cohortId, dto);
  }

  @Get(':id/channels')
  getChannels(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
  ) {
    return this.cohortService.getChannels(user.id, cohortId);
  }

  @Patch(':id/channels/:channelId')
  updateChannel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
    @Param('channelId', ParseUUIDPipe) channelId: string,
    @Body() dto: UpdateChannelDto,
  ) {
    return this.cohortService.updateChannel(user.id, cohortId, channelId, dto);
  }

  @Delete(':id/channels/:channelId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteChannel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
    @Param('channelId', ParseUUIDPipe) channelId: string,
  ): Promise<void> {
    await this.cohortService.deleteChannel(user.id, cohortId, channelId);
  }

  @Get(':id/channels/:channelId/messages')
  getChannelMessages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
    @Param('channelId', ParseUUIDPipe) channelId: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const cursorDate = cursor ? new Date(cursor) : undefined;
    const pageLimit = Math.min(
      Math.max(parseInt(limit ?? '20', 10) || 20, 1),
      100,
    );
    return this.cohortService.getChannelMessages(
      user.id,
      cohortId,
      channelId,
      cursorDate,
      pageLimit,
    );
  }

  @Post(':id/channels/:channelId/messages')
  postChannelMessage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
    @Param('channelId', ParseUUIDPipe) channelId: string,
    @Body() dto: PostChannelMessageDto,
  ) {
    return this.cohortService.postChannelMessage(
      user.id,
      cohortId,
      channelId,
      dto.content,
      dto.parent_id,
    );
  }

  @Get(':id/channels/:channelId/messages/:msgId/replies')
  getThreadReplies(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
    @Param('channelId', ParseUUIDPipe) channelId: string,
    @Param('msgId', ParseUUIDPipe) msgId: string,
    @Query('limit') limit?: string,
  ) {
    const pageLimit = Math.min(
      Math.max(parseInt(limit ?? '50', 10) || 50, 1),
      100,
    );
    return this.cohortService.getThreadReplies(
      user.id,
      cohortId,
      channelId,
      msgId,
      pageLimit,
    );
  }

  // ── Requests ───────────────────────────────────────────────────────────────

  @Get(':id/requests')
  getPendingRequests(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) cohortId: string,
  ) {
    return this.cohortService.getPendingRequests(user.id, cohortId);
  }

  @Post(':id/requests/:requestId/approve')
  @HttpCode(HttpStatus.NO_CONTENT)
  async approveRequest(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) _cohortId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
  ): Promise<void> {
    await this.cohortService.approveRequest(user.id, requestId);
  }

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
