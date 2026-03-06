import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import type { CohortMessageRow } from '../community/interfaces/cohort.interface.js';
import type { CircleMessageRow } from '../community/interfaces/circle.interface.js';
import type {
  SendChannelMessagePayload,
  SendCircleMessagePayload,
} from './interfaces/messaging.interface.js';

@Injectable()
export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async persistChannelMessage(
    userId: string,
    payload: SendChannelMessagePayload,
  ): Promise<CohortMessageRow | null> {
    // Verify channel belongs to a cohort and user is a member
    const { data: channel } = await this.supabase.admin
      .from('cohort_channels')
      .select('cohort_id, type')
      .eq('channel_id', payload.channel_id)
      .maybeSingle();

    if (!channel) return null;
    const { cohort_id, type } = channel as { cohort_id: string; type: string };

    // Check membership
    const { data: member } = await this.supabase.admin
      .from('cohort_members')
      .select('role')
      .eq('cohort_id', cohort_id)
      .eq('user_id', userId)
      .eq('status', 'active')
      .maybeSingle();

    if (!member) return null;

    // Announcement channels: only admin/mod
    if (type === 'announcement') {
      const { role } = member as { role: string };
      if (role !== 'admin' && role !== 'moderator') return null;
    }

    const isViciRequest = payload.content.toLowerCase().includes('@vici');

    const { data, error } = await this.supabase.admin
      .from('cohort_messages')
      .insert({
        cohort_id,
        channel_id: payload.channel_id,
        user_id: userId,
        content: payload.content,
        parent_id: payload.parent_id ?? null,
        is_vici_request: isViciRequest,
      })
      .select()
      .single();

    if (error) {
      this.logger.error(`persistChannelMessage failed: ${error.message}`);
      return null;
    }

    return data as CohortMessageRow;
  }

  async persistCircleMessage(
    userId: string,
    payload: SendCircleMessagePayload,
  ): Promise<CircleMessageRow | null> {
    // Verify membership
    const { data: member } = await this.supabase.admin
      .from('circle_members')
      .select('user_id')
      .eq('circle_id', payload.circle_id)
      .eq('user_id', userId)
      .maybeSingle();

    if (!member) return null;

    const isE2ee = payload.e2ee === true;
    const isViciRequest =
      !isE2ee && payload.content.toLowerCase().includes('@vici');

    const { data, error } = await this.supabase.admin
      .from('circle_messages')
      .insert({
        circle_id: payload.circle_id,
        user_id: userId,
        content: isE2ee ? '[encrypted]' : payload.content,
        encrypted_content: payload.encrypted_content ?? null,
        ephemeral_pubkey: payload.ephemeral_pubkey ?? null,
        nonce: payload.nonce ?? null,
        e2ee: isE2ee,
        is_vici_request: isViciRequest,
        vici_query: isViciRequest
          ? payload.content.replace(/@vici/gi, '').trim()
          : null,
      })
      .select()
      .single();

    if (error) {
      this.logger.error(`persistCircleMessage failed: ${error.message}`);
      return null;
    }

    return data as CircleMessageRow;
  }

  async getUserDisplayName(userId: string): Promise<string> {
    const { data } = await this.supabase.admin
      .from('public_profiles')
      .select('profile_document')
      .eq('user_id', userId)
      .maybeSingle();

    if (!data) return 'Anonymous';
    const doc =
      (data as { profile_document: Record<string, unknown> })
        .profile_document ?? {};
    return (doc['display_name'] as string) ?? 'Anonymous';
  }

  async upsertMessageReaction(
    userId: string,
    messageId: string,
    targetType: 'cohort' | 'circle',
    emoji: string,
  ): Promise<Record<string, number>> {
    const allowedEmojis = ['like', 'fire', 'insightful', 'mindblown', 'done'];
    if (!allowedEmojis.includes(emoji)) return {};

    await this.supabase.admin.from('message_reactions').upsert(
      {
        message_id: messageId,
        target_type: targetType,
        user_id: userId,
        emoji,
      },
      { onConflict: 'message_id,user_id' },
    );

    const { data } = await this.supabase.admin
      .from('message_reactions')
      .select('emoji')
      .eq('message_id', messageId);

    const counts: Record<string, number> = {};
    for (const r of (data ?? []) as Array<{ emoji: string }>) {
      counts[r.emoji] = (counts[r.emoji] ?? 0) + 1;
    }

    return counts;
  }
}
