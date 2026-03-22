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
import { CircleService } from './circle.service.js';
import {
  CreateCircleDto,
  SendMessageDto,
  AddMemberDto,
} from './dto/create-circle.dto.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';

@Controller('circles')
@UseGuards(SupabaseAuthGuard)
export class CircleController {
  constructor(private readonly circleService: CircleService) {}

  /** GET /api/v1/circles */
  @Get()
  getMyCircles(@CurrentUser() user: AuthUser) {
    return this.circleService.getMyCircles(user.id);
  }

  /** POST /api/v1/circles */
  @Post()
  createGroup(@CurrentUser() user: AuthUser, @Body() dto: CreateCircleDto) {
    return this.circleService.createGroup(user.id, dto);
  }

  /**
   * POST /api/v1/circles/dm
   * Create or retrieve a direct 1:1 DM circle with another user (no match required).
   * Body: { user_id: string }
   */
  @Post('dm')
  @HttpCode(HttpStatus.OK)
  createDirectDm(
    @CurrentUser() user: AuthUser,
    @Body('user_id') targetUserId: string,
  ) {
    return this.circleService.createDirectDm(user.id, targetUserId);
  }

  /** GET /api/v1/circles/:id */
  @Get(':id')
  getById(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) circleId: string,
  ) {
    return this.circleService.getById(user.id, circleId);
  }

  /**
   * GET /api/v1/circles/:id/messages?cursor=ISO&limit=20
   * Cursor-based, newest first. Frontend reverses for display.
   */
  @Get(':id/messages')
  getMessages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) circleId: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const cursorDate = cursor ? new Date(cursor) : undefined;
    const pageLimit = Math.min(
      Math.max(parseInt(limit ?? '20', 10) || 20, 1),
      100,
    );
    return this.circleService.getMessages(
      user.id,
      circleId,
      cursorDate,
      pageLimit,
    );
  }

  /** POST /api/v1/circles/:id/messages */
  @Post(':id/messages')
  sendMessage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) circleId: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.circleService.sendMessage(user.id, circleId, dto.content);
  }

  /** POST /api/v1/circles/:id/members */
  @Post(':id/members')
  @HttpCode(HttpStatus.NO_CONTENT)
  async addMember(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) circleId: string,
    @Body() dto: AddMemberDto,
  ): Promise<void> {
    await this.circleService.addMember(user.id, circleId, dto.user_id);
  }
}
