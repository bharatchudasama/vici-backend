import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { SupabaseService } from '../supabase/supabase.service.js';
import { NotificationService } from './notification.service.js';
import type {
  CohortRow,
  CohortMemberRow,
  CohortMemberWithProfile,
  CohortMessageRow,
  CohortChannelRow,
  JoinRequestRow,
  CohortMemberRole,
} from './interfaces/cohort.interface.js';
import type {
  CreateCohortDto,
  CreateChannelDto,
  UpdateChannelDto,
} from './dto/create-cohort.dto.js';

@Injectable()
export class CohortService {
  private readonly logger = new Logger(CohortService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly notifications: NotificationService,
  ) {}

  // ── Create ─────────────────────────────────────────────────────────────────

  async create(
    userId: string,
    dto: CreateCohortDto,
  ): Promise<CohortRow & { channels: CohortChannelRow[] }> {
    const joinMode = dto.join_mode ?? 'open';
    const inviteCode =
      joinMode === 'invite'
        ? randomBytes(8).toString('base64url').slice(0, 10)
        : undefined;

    const { data: cohort, error: cohortErr } = await this.supabase.admin
      .from('cohorts')
      .insert({
        name: dto.name,
        purpose: dto.purpose ?? null,
        domain: dto.domain ?? null,
        join_mode: joinMode,
        is_private: dto.is_private ?? false,
        invite_code: inviteCode ?? null,
        max_members: dto.max_members ?? null,
        created_by: userId,
      })
      .select()
      .single();

    if (cohortErr || !cohort) {
      throw new BadRequestException(
        `Failed to create cohort: ${cohortErr?.message ?? 'unknown'}`,
      );
    }

    const newCohort = cohort as CohortRow;

    // Auto-add creator as admin member
    await this.supabase.admin.from('cohort_members').insert({
      cohort_id: newCohort.cohort_id,
      user_id: userId,
      role: 'admin',
      status: 'active',
    });

    // Auto-create 3 default channels
    const defaultChannels = [
      {
        cohort_id: newCohort.cohort_id,
        name: 'general',
        type: 'text',
        position: 0,
        is_default: true,
      },
      {
        cohort_id: newCohort.cohort_id,
        name: 'wins',
        type: 'text',
        position: 1,
        is_default: false,
      },
      {
        cohort_id: newCohort.cohort_id,
        name: 'resources',
        type: 'announcement',
        position: 2,
        is_default: false,
      },
    ];

    const { data: channels } = await this.supabase.admin
      .from('cohort_channels')
      .insert(defaultChannels)
      .select();

    this.logger.log(
      `Cohort created: ${newCohort.cohort_id} by ${userId} with ${(channels ?? []).length} channels`,
    );
    return { ...newCohort, channels: (channels ?? []) as CohortChannelRow[] };
  }

  // ── Channel CRUD ───────────────────────────────────────────────────────────

  async createChannel(
    userId: string,
    cohortId: string,
    dto: CreateChannelDto,
  ): Promise<CohortChannelRow> {
    await this.verifyAdminRole(userId, cohortId);

    const { data, error } = await this.supabase.admin
      .from('cohort_channels')
      .insert({
        cohort_id: cohortId,
        name: dto.name.toLowerCase().replace(/\s+/g, '-'),
        description: dto.description ?? null,
        type: dto.type ?? 'text',
        position: dto.position ?? 99,
        is_default: false,
      })
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(
        `Failed to create channel: ${error?.message ?? 'unknown'}`,
      );
    }

    return data as CohortChannelRow;
  }

  async getChannels(
    userId: string,
    cohortId: string,
  ): Promise<CohortChannelRow[]> {
    await this.verifyMembership(userId, cohortId);

    const { data, error } = await this.supabase.admin
      .from('cohort_channels')
      .select('*')
      .eq('cohort_id', cohortId)
      .order('position', { ascending: true });

    if (error) {
      this.logger.error(`getChannels failed: ${error.message}`);
      return [];
    }

    return (data ?? []) as CohortChannelRow[];
  }

  async updateChannel(
    userId: string,
    cohortId: string,
    channelId: string,
    dto: UpdateChannelDto,
  ): Promise<CohortChannelRow> {
    await this.verifyAdminRole(userId, cohortId);

    const updates: Record<string, unknown> = {};
    if (dto.name !== undefined)
      updates['name'] = dto.name.toLowerCase().replace(/\s+/g, '-');
    if (dto.description !== undefined) updates['description'] = dto.description;
    if (dto.type !== undefined) updates['type'] = dto.type;
    if (dto.position !== undefined) updates['position'] = dto.position;

    const { data, error } = await this.supabase.admin
      .from('cohort_channels')
      .update(updates)
      .eq('channel_id', channelId)
      .eq('cohort_id', cohortId)
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(
        `Failed to update channel: ${error?.message ?? 'unknown'}`,
      );
    }

    return data as CohortChannelRow;
  }

  async deleteChannel(
    userId: string,
    cohortId: string,
    channelId: string,
  ): Promise<void> {
    await this.verifyAdminRole(userId, cohortId);

    const { data: channel } = await this.supabase.admin
      .from('cohort_channels')
      .select('is_default')
      .eq('channel_id', channelId)
      .eq('cohort_id', cohortId)
      .maybeSingle();

    if (!channel) throw new NotFoundException('Channel not found');
    if ((channel as { is_default: boolean }).is_default) {
      throw new BadRequestException('Cannot delete the default channel');
    }

    await this.supabase.admin
      .from('cohort_channels')
      .delete()
      .eq('channel_id', channelId)
      .eq('cohort_id', cohortId);
  }

  /** Returns the default (#general) channel for a cohort */
  async getDefaultChannel(cohortId: string): Promise<CohortChannelRow | null> {
    const { data } = await this.supabase.admin
      .from('cohort_channels')
      .select('*')
      .eq('cohort_id', cohortId)
      .eq('is_default', true)
      .maybeSingle();

    return (data as CohortChannelRow | null) ?? null;
  }

  // ── Channel messages ───────────────────────────────────────────────────────

  async getChannelMessages(
    userId: string,
    cohortId: string,
    channelId: string,
    cursor?: Date,
    limit: number = 20,
  ): Promise<CohortMessageRow[]> {
    await this.verifyMembership(userId, cohortId);
    await this.verifyChannelBelongsToCohort(channelId, cohortId);

    let query = this.supabase.admin
      .from('cohort_messages')
      .select('*')
      .eq('channel_id', channelId)
      .is('parent_id', null) // top-level messages only (not replies)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (cursor) {
      query = query.lt('created_at', cursor.toISOString());
    }

    const { data, error } = await query;
    if (error) {
      this.logger.error(`getChannelMessages failed: ${error.message}`);
      return [];
    }

    return (data ?? []) as CohortMessageRow[];
  }

  async postChannelMessage(
    userId: string,
    cohortId: string,
    channelId: string,
    content: string,
    parentId?: string,
  ): Promise<CohortMessageRow> {
    await this.verifyMembership(userId, cohortId);
    await this.verifyChannelBelongsToCohort(channelId, cohortId);

    // Announcement channels: only admin/mod can post
    const { data: channel } = await this.supabase.admin
      .from('cohort_channels')
      .select('type')
      .eq('channel_id', channelId)
      .maybeSingle();

    if (channel && (channel as { type: string }).type === 'announcement') {
      await this.verifyAdminRole(userId, cohortId);
    }

    const { data, error } = await this.supabase.admin
      .from('cohort_messages')
      .insert({
        cohort_id: cohortId,
        channel_id: channelId,
        user_id: userId,
        content,
        parent_id: parentId ?? null,
      })
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(
        `Failed to post message: ${error?.message ?? 'unknown'}`,
      );
    }

    return data as CohortMessageRow;
  }

  async getThreadReplies(
    userId: string,
    cohortId: string,
    channelId: string,
    parentMessageId: string,
    limit: number = 50,
  ): Promise<CohortMessageRow[]> {
    await this.verifyMembership(userId, cohortId);

    const { data, error } = await this.supabase.admin
      .from('cohort_messages')
      .select('*')
      .eq('parent_id', parentMessageId)
      .order('created_at', { ascending: true })
      .limit(limit);

    if (error) return [];
    return (data ?? []) as CohortMessageRow[];
  }

  // ── Legacy message methods (keep for backward compat, delegate to default channel) ──

  async getMessages(
    userId: string,
    cohortId: string,
    cursor?: Date,
    limit: number = 20,
  ): Promise<CohortMessageRow[]> {
    await this.verifyMembership(userId, cohortId);

    let query = this.supabase.admin
      .from('cohort_messages')
      .select('*')
      .eq('cohort_id', cohortId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (cursor) {
      query = query.lt('created_at', cursor.toISOString());
    }

    const { data, error } = await query;
    if (error) {
      this.logger.error(`getMessages failed: ${error.message}`);
      return [];
    }

    return (data ?? []) as CohortMessageRow[];
  }

  async postMessage(
    userId: string,
    cohortId: string,
    content: string,
  ): Promise<CohortMessageRow> {
    await this.verifyMembership(userId, cohortId);

    // Find default channel
    const defaultChannel = await this.getDefaultChannel(cohortId);

    const { data, error } = await this.supabase.admin
      .from('cohort_messages')
      .insert({
        cohort_id: cohortId,
        channel_id: defaultChannel?.channel_id ?? null,
        user_id: userId,
        content,
      })
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(
        `Failed to post message: ${error?.message ?? 'unknown'}`,
      );
    }

    return data as CohortMessageRow;
  }

  // ── Join ───────────────────────────────────────────────────────────────────

  async join(
    userId: string,
    cohortId: string,
    message?: string,
  ): Promise<{ status: string }> {
    const cohort = await this.getCohortOrThrow(cohortId);

    if (
      cohort.max_members !== null &&
      cohort.member_count >= cohort.max_members
    ) {
      throw new ConflictException('This cohort is at maximum capacity');
    }

    const { data: existing } = await this.supabase.admin
      .from('cohort_members')
      .select('status')
      .eq('cohort_id', cohortId)
      .eq('user_id', userId)
      .maybeSingle();

    if (existing) {
      const { status } = existing as { status: string };
      if (status === 'active')
        throw new ConflictException('Already a member of this cohort');
      if (status === 'pending')
        throw new ConflictException('Join request already pending');
      if (status === 'banned')
        throw new ForbiddenException('You have been banned from this cohort');
    }

    if (cohort.join_mode === 'invite') {
      throw new ForbiddenException(
        'This cohort is invite-only. Use an invite code to join.',
      );
    }

    if (cohort.join_mode === 'open') {
      await this.supabase.admin.from('cohort_members').insert({
        cohort_id: cohortId,
        user_id: userId,
        role: 'member',
        status: 'active',
      });
      return { status: 'active' };
    }

    await this.supabase.admin.from('cohort_members').upsert(
      {
        cohort_id: cohortId,
        user_id: userId,
        role: 'member',
        status: 'pending',
      },
      { onConflict: 'cohort_id,user_id' },
    );

    await this.supabase.admin.from('cohort_join_requests').insert({
      cohort_id: cohortId,
      user_id: userId,
      message: message ?? null,
    });

    const { data: admins } = await this.supabase.admin
      .from('cohort_members')
      .select('user_id')
      .eq('cohort_id', cohortId)
      .in('role', ['admin', 'moderator'])
      .eq('status', 'active');

    for (const admin of (admins ?? []) as Array<{ user_id: string }>) {
      setImmediate(() => {
        void this.notifications.create(
          admin.user_id,
          'cohort_join_request',
          `New join request for "${cohort.name}"`,
          `A user wants to join your cohort.`,
          { cohort_id: cohortId },
        );
      });
    }

    return { status: 'pending' };
  }

  async joinByInviteCode(
    userId: string,
    inviteCode: string,
  ): Promise<CohortRow> {
    const { data: cohort, error } = await this.supabase.admin
      .from('cohorts')
      .select('*')
      .eq('invite_code', inviteCode)
      .maybeSingle();

    if (error || !cohort) throw new NotFoundException('Invalid invite code');

    const c = cohort as CohortRow;

    if (c.max_members !== null && c.member_count >= c.max_members) {
      throw new ConflictException('This cohort is at maximum capacity');
    }

    const { data: existing } = await this.supabase.admin
      .from('cohort_members')
      .select('status')
      .eq('cohort_id', c.cohort_id)
      .eq('user_id', userId)
      .maybeSingle();

    if (existing) {
      const { status } = existing as { status: string };
      if (status === 'active')
        throw new ConflictException('Already a member of this cohort');
      if (status === 'banned')
        throw new ForbiddenException('You have been banned from this cohort');
    }

    await this.supabase.admin.from('cohort_members').upsert(
      {
        cohort_id: c.cohort_id,
        user_id: userId,
        role: 'member',
        status: 'active',
      },
      { onConflict: 'cohort_id,user_id' },
    );

    return c;
  }

  // ── Leave ──────────────────────────────────────────────────────────────────

  async leave(userId: string, cohortId: string): Promise<void> {
    const { data: membership } = await this.supabase.admin
      .from('cohort_members')
      .select('role, status')
      .eq('cohort_id', cohortId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!membership || (membership as { status: string }).status !== 'active') {
      throw new NotFoundException('You are not a member of this cohort');
    }

    const role = (membership as { role: CohortMemberRole }).role;
    if (role === 'admin') {
      await this.handleAdminSuccession(cohortId, userId);
    }

    await this.supabase.admin
      .from('cohort_members')
      .delete()
      .eq('cohort_id', cohortId)
      .eq('user_id', userId);
  }

  // ── Admin request management ───────────────────────────────────────────────

  async approveRequest(adminUserId: string, requestId: string): Promise<void> {
    const request = await this.getRequestOrThrow(requestId);
    await this.verifyAdminRole(adminUserId, request.cohort_id);

    const cohort = await this.getCohortOrThrow(request.cohort_id);
    if (
      cohort.max_members !== null &&
      cohort.member_count >= cohort.max_members
    ) {
      throw new ConflictException('Cohort is at maximum capacity');
    }

    await this.supabase.admin
      .from('cohort_join_requests')
      .update({
        status: 'approved',
        reviewed_by: adminUserId,
        reviewed_at: new Date().toISOString(),
      })
      .eq('request_id', requestId);

    await this.supabase.admin
      .from('cohort_members')
      .update({ status: 'active' })
      .eq('cohort_id', request.cohort_id)
      .eq('user_id', request.user_id);

    setImmediate(() => {
      void this.notifications.create(
        request.user_id,
        'cohort_accepted',
        `Your request to join "${cohort.name}" was approved!`,
        `You are now a member of ${cohort.name}.`,
        { cohort_id: request.cohort_id },
      );
    });
  }

  async rejectRequest(adminUserId: string, requestId: string): Promise<void> {
    const request = await this.getRequestOrThrow(requestId);
    await this.verifyAdminRole(adminUserId, request.cohort_id);

    const cohort = await this.getCohortOrThrow(request.cohort_id);

    await this.supabase.admin
      .from('cohort_join_requests')
      .update({
        status: 'rejected',
        reviewed_by: adminUserId,
        reviewed_at: new Date().toISOString(),
      })
      .eq('request_id', requestId);

    await this.supabase.admin
      .from('cohort_members')
      .delete()
      .eq('cohort_id', request.cohort_id)
      .eq('user_id', request.user_id);

    setImmediate(() => {
      void this.notifications.create(
        request.user_id,
        'cohort_rejected',
        `Your request to join "${cohort.name}" was declined`,
        ``,
        { cohort_id: request.cohort_id },
      );
    });
  }

  // ── Discovery ──────────────────────────────────────────────────────────────

  async suggestForGoal(domain: string): Promise<CohortRow[]> {
    const { data, error } = await this.supabase.admin
      .from('cohorts')
      .select('*')
      .eq('domain', domain)
      .eq('is_private', false)
      .in('join_mode', ['open', 'request'])
      .order('member_count', { ascending: false })
      .limit(3);

    if (error) {
      this.logger.warn(
        `suggestForGoal failed for domain ${domain}: ${error.message}`,
      );
      return [];
    }

    return (data ?? []) as CohortRow[];
  }

  async search(query: string): Promise<CohortRow[]> {
    const { data, error } = await this.supabase.admin
      .from('cohorts')
      .select('*')
      .eq('is_private', false)
      .or(`name.ilike.%${query}%,purpose.ilike.%${query}%`)
      .order('member_count', { ascending: false })
      .limit(20);

    if (error) {
      this.logger.warn(`search failed: ${error.message}`);
      return [];
    }

    return (data ?? []) as CohortRow[];
  }

  async getMine(userId: string): Promise<CohortRow[]> {
    const { data, error } = await this.supabase.admin
      .from('cohort_members')
      .select('cohort_id')
      .eq('user_id', userId)
      .eq('status', 'active');

    if (error || !data || data.length === 0) return [];

    const ids = (data as Array<{ cohort_id: string }>).map((r) => r.cohort_id);

    const { data: cohorts } = await this.supabase.admin
      .from('cohorts')
      .select('*')
      .in('cohort_id', ids)
      .order('member_count', { ascending: false });

    return (cohorts ?? []) as CohortRow[];
  }

  async getById(cohortId: string): Promise<CohortRow> {
    return this.getCohortOrThrow(cohortId);
  }

  // ── Members ────────────────────────────────────────────────────────────────

  async getMembers(cohortId: string): Promise<CohortMemberWithProfile[]> {
    const { data: members, error } = await this.supabase.admin
      .from('cohort_members')
      .select('cohort_id, user_id, role, status, joined_at')
      .eq('cohort_id', cohortId)
      .eq('status', 'active')
      .order('joined_at', { ascending: true });

    if (error || !members || members.length === 0) return [];

    const userIds = (members as CohortMemberRow[]).map((m) => m.user_id);
    const { data: profiles } = await this.supabase.admin
      .from('public_profiles')
      .select('user_id, profile_document')
      .in('user_id', userIds);

    const profileMap = new Map<string, Record<string, unknown>>();
    for (const p of (profiles ?? []) as Array<{
      user_id: string;
      profile_document: Record<string, unknown>;
    }>) {
      profileMap.set(p.user_id, p.profile_document);
    }

    return (members as CohortMemberRow[]).map((m) => {
      const doc = profileMap.get(m.user_id) ?? {};
      return {
        ...m,
        display_name: (doc['display_name'] as string) ?? 'Anonymous',
        bio: (doc['bio'] as string) ?? '',
      };
    });
  }

  async getPendingRequests(
    adminUserId: string,
    cohortId: string,
  ): Promise<JoinRequestRow[]> {
    await this.verifyAdminRole(adminUserId, cohortId);

    const { data, error } = await this.supabase.admin
      .from('cohort_join_requests')
      .select('*')
      .eq('cohort_id', cohortId)
      .eq('status', 'pending')
      .order('created_at', { ascending: true });

    if (error) {
      this.logger.error(`getPendingRequests failed: ${error.message}`);
      return [];
    }

    return (data ?? []) as JoinRequestRow[];
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private async getCohortOrThrow(cohortId: string): Promise<CohortRow> {
    const { data, error } = await this.supabase.admin
      .from('cohorts')
      .select('*')
      .eq('cohort_id', cohortId)
      .maybeSingle();

    if (error || !data)
      throw new NotFoundException(`Cohort ${cohortId} not found`);
    return data as CohortRow;
  }

  private async getRequestOrThrow(requestId: string): Promise<JoinRequestRow> {
    const { data, error } = await this.supabase.admin
      .from('cohort_join_requests')
      .select('*')
      .eq('request_id', requestId)
      .maybeSingle();

    if (error || !data)
      throw new NotFoundException(`Join request ${requestId} not found`);
    return data as JoinRequestRow;
  }

  private async verifyAdminRole(
    userId: string,
    cohortId: string,
  ): Promise<void> {
    const { data } = await this.supabase.admin
      .from('cohort_members')
      .select('role')
      .eq('cohort_id', cohortId)
      .eq('user_id', userId)
      .eq('status', 'active')
      .maybeSingle();

    if (!data) throw new ForbiddenException('Not a member of this cohort');
    const { role } = data as { role: CohortMemberRole };
    if (role !== 'admin' && role !== 'moderator') {
      throw new ForbiddenException('Admin or moderator role required');
    }
  }

  private async verifyMembership(
    userId: string,
    cohortId: string,
  ): Promise<void> {
    const { data } = await this.supabase.admin
      .from('cohort_members')
      .select('status')
      .eq('cohort_id', cohortId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!data || (data as { status: string }).status !== 'active') {
      throw new ForbiddenException(
        'You must be an active member to access this cohort',
      );
    }
  }

  private async verifyChannelBelongsToCohort(
    channelId: string,
    cohortId: string,
  ): Promise<void> {
    const { data } = await this.supabase.admin
      .from('cohort_channels')
      .select('channel_id')
      .eq('channel_id', channelId)
      .eq('cohort_id', cohortId)
      .maybeSingle();

    if (!data) throw new NotFoundException('Channel not found in this cohort');
  }

  private async handleAdminSuccession(
    cohortId: string,
    leavingUserId: string,
  ): Promise<void> {
    const { count } = await this.supabase.admin
      .from('cohort_members')
      .select('*', { count: 'exact', head: true })
      .eq('cohort_id', cohortId)
      .eq('role', 'admin')
      .eq('status', 'active');

    if ((count ?? 0) > 1) return;

    const { data: mods } = await this.supabase.admin
      .from('cohort_members')
      .select('user_id')
      .eq('cohort_id', cohortId)
      .eq('role', 'moderator')
      .eq('status', 'active')
      .neq('user_id', leavingUserId)
      .order('joined_at', { ascending: true })
      .limit(1);

    let successorId: string | null = null;

    if (mods && mods.length > 0) {
      successorId = (mods[0] as { user_id: string }).user_id;
    } else {
      const { data: members } = await this.supabase.admin
        .from('cohort_members')
        .select('user_id')
        .eq('cohort_id', cohortId)
        .eq('status', 'active')
        .neq('user_id', leavingUserId)
        .order('joined_at', { ascending: true })
        .limit(1);

      if (members && members.length > 0) {
        successorId = (members[0] as { user_id: string }).user_id;
      }
    }

    if (successorId) {
      await this.supabase.admin
        .from('cohort_members')
        .update({ role: 'admin' })
        .eq('cohort_id', cohortId)
        .eq('user_id', successorId);

      this.logger.log(
        `Admin succession: promoted ${successorId} to admin in cohort ${cohortId}`,
      );
    }
  }
}
