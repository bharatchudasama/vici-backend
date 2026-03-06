import {
  Controller,
  Get,
  Patch,
  Post,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { NotificationService } from './notification.service.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';

@Controller('notifications')
@UseGuards(SupabaseAuthGuard)
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  /** GET /api/v1/notifications?unread_only=true&limit=20 */
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('unread_only') unreadOnly?: string,
    @Query('limit') limit?: string,
  ) {
    const onlyUnread = unreadOnly === 'true';
    const pageLimit = Math.min(
      Math.max(parseInt(limit ?? '20', 10) || 20, 1),
      100,
    );
    return this.notificationService.listForUser(user.id, onlyUnread, pageLimit);
  }

  /** GET /api/v1/notifications/unread-count */
  @Get('unread-count')
  async unreadCount(@CurrentUser() user: AuthUser) {
    const count = await this.notificationService.getUnreadCount(user.id);
    return { count };
  }

  /** PATCH /api/v1/notifications/:id/read */
  @Patch(':id/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  async markRead(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) notificationId: string,
  ): Promise<void> {
    await this.notificationService.markRead(user.id, notificationId);
  }

  /** POST /api/v1/notifications/mark-all-read */
  @Post('mark-all-read')
  @HttpCode(HttpStatus.NO_CONTENT)
  async markAllRead(@CurrentUser() user: AuthUser): Promise<void> {
    await this.notificationService.markAllRead(user.id);
  }
}
