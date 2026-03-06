import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import type {
  NotificationRow,
  NotificationType,
} from './interfaces/notification.interface.js';

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /**
   * Insert a new notification row.
   * Fire-and-forget safe — never throws; logs on failure.
   */
  async create(
    userId: string,
    type: NotificationType,
    title: string,
    body: string,
    data: Record<string, unknown> = {},
  ): Promise<void> {
    const { error } = await this.supabase.admin
      .from('notifications')
      .insert({ user_id: userId, type, title, body, data });

    if (error) {
      this.logger.error(
        `Failed to create notification for ${userId}: ${error.message}`,
      );
    }
  }

  async listForUser(
    userId: string,
    unreadOnly: boolean = false,
    limit: number = 20,
  ): Promise<NotificationRow[]> {
    let query = this.supabase.admin
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (unreadOnly) {
      query = query.eq('read', false);
    }

    const { data, error } = await query;

    if (error) {
      this.logger.error(`listForUser failed for ${userId}: ${error.message}`);
      return [];
    }

    return (data ?? []) as NotificationRow[];
  }

  async markRead(userId: string, notificationId: string): Promise<void> {
    const { error } = await this.supabase.admin
      .from('notifications')
      .update({ read: true })
      .eq('notification_id', notificationId)
      .eq('user_id', userId);

    if (error) {
      throw new NotFoundException(
        `Notification not found or not owned by user`,
      );
    }
  }

  async markAllRead(userId: string): Promise<void> {
    const { error } = await this.supabase.admin
      .from('notifications')
      .update({ read: true })
      .eq('user_id', userId)
      .eq('read', false);

    if (error) {
      this.logger.error(`markAllRead failed for ${userId}: ${error.message}`);
    }
  }

  async getUnreadCount(userId: string): Promise<number> {
    const { count, error } = await this.supabase.admin
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('read', false);

    if (error) {
      this.logger.error(
        `getUnreadCount failed for ${userId}: ${error.message}`,
      );
      return 0;
    }

    return count ?? 0;
  }
}
