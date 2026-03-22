import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { NotificationService } from './notification.service.js';
import type {
  CircleRow,
  CircleMessageRow,
  CircleWithLastMessage,
} from './interfaces/circle.interface.js';
import type { CreateCircleDto } from './dto/create-circle.dto.js';

@Injectable()
export class CircleService {
  private readonly logger = new Logger(CircleService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly notifications: NotificationService,
  ) {}

  // ── Direct DM (no match required) ─────────────────────────────────────────

  /**
   * Create or retrieve a 1:1 DM circle between two users without requiring a match.
   * Idempotent: returns the existing circle if one already exists between these two users.
   */
  async createDirectDm(
    initiatorId: string,
    targetId: string,
  ): Promise<{ circle_id: string }> {
    // Idempotency: look for an existing DM circle that contains both users
    const { data: existing } = await this.supabase.admin.rpc(
      'find_dm_circle',
      { user_a: initiatorId, user_b: targetId },
    );

    if (existing) {
      return { circle_id: existing as string };
    }

    // Create a new DM circle
    const { data: circle, error } = await this.supabase.admin
      .from('circles')
      .insert({ is_dm: true, created_by: initiatorId })
      .select('circle_id')
      .single();

    if (error || !circle) {
      throw new BadRequestException(
        `Failed to create DM: ${error?.message ?? 'unknown'}`,
      );
    }

    const circleId = (circle as { circle_id: string }).circle_id;

    // Add both users as members
    await this.supabase.admin.from('circle_members').insert([
      { circle_id: circleId, user_id: initiatorId },
      { circle_id: circleId, user_id: targetId },
    ]);

    return { circle_id: circleId };
  }

  // ── Match → DM Auto-Creation ───────────────────────────────────────────────

  /**
   * Called by MatchingService.respondToRequest() when the matched user accepts.
   * Idempotent: if a circle already exists for this match, returns it.
   */
  async createDmFromMatch(
    matchId: string,
    seekerId: string,
    matchedId: string,
  ): Promise<CircleRow> {
    // 1. Idempotency check: does a circle for this match already exist?
    const { data: existing } = await this.supabase.admin
      .from('circles')
      .select('*')
      .eq('match_id', matchId)
      .maybeSingle();

    if (existing) {
      this.logger.log(
        `Circle for match ${matchId} already exists — skipping creation`,
      );
      return existing as CircleRow;
    }

    // 2. Create the circle
    const { data: circle, error: circleErr } = await this.supabase.admin
      .from('circles')
      .insert({ is_dm: true, match_id: matchId, created_by: matchedId })
      .select()
      .single();

    if (circleErr || !circle) {
      throw new BadRequestException(
        `Failed to create circle: ${circleErr?.message ?? 'unknown'}`,
      );
    }

    const newCircle = circle as CircleRow;

    // 3. Add both users as members
    await this.supabase.admin.from('circle_members').insert([
      { circle_id: newCircle.circle_id, user_id: seekerId },
      { circle_id: newCircle.circle_id, user_id: matchedId },
    ]);

    // 4. Fetch context for the intro message (best-effort, parallel)
    const [seekerGoalResult, matchedProfileResult, matchedMilestoneResult] =
      await Promise.allSettled([
        this.supabase.admin
          .from('user_goals')
          .select('title')
          .eq('user_id', seekerId)
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        this.supabase.admin
          .from('public_profiles')
          .select('profile_document')
          .eq('user_id', matchedId)
          .maybeSingle(),
        this.supabase.admin
          .from('milestones')
          .select('title')
          .eq('user_id', matchedId)
          .eq('is_completed', true)
          .order('completed_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

    const seekerGoalTitle =
      seekerGoalResult.status === 'fulfilled'
        ? ((seekerGoalResult.value.data as { title?: string } | null)?.title ??
          'their goal')
        : 'their goal';

    const matchedDoc =
      matchedProfileResult.status === 'fulfilled'
        ? ((
            matchedProfileResult.value.data as {
              profile_document?: Record<string, unknown>;
            } | null
          )?.profile_document ?? {})
        : {};
    const matchedDisplayName =
      (matchedDoc['display_name'] as string) ??
      (matchedDoc['name'] as string) ??
      'your connection';

    const completedMilestone =
      matchedMilestoneResult.status === 'fulfilled'
        ? ((matchedMilestoneResult.value.data as { title?: string } | null)
            ?.title ?? null)
        : null;

    // Also fetch seeker display name
    const { data: seekerProfileData } = await this.supabase.admin
      .from('public_profiles')
      .select('profile_document')
      .eq('user_id', seekerId)
      .maybeSingle();

    const seekerDoc =
      (
        seekerProfileData as {
          profile_document?: Record<string, unknown>;
        } | null
      )?.profile_document ?? {};
    const seekerDisplayName =
      (seekerDoc['display_name'] as string) ??
      (seekerDoc['name'] as string) ??
      'Your connection';

    // 5. Insert system intro message
    const introMessage = completedMilestone
      ? `👋 You've been connected! ${seekerDisplayName} is working on "${seekerGoalTitle}" and ${matchedDisplayName} has experience with "${completedMilestone}". Start the conversation!`
      : `👋 You've been connected! ${seekerDisplayName} is working on "${seekerGoalTitle}" and ${matchedDisplayName} is here to help. Start the conversation!`;

    await this.supabase.admin.from('circle_messages').insert({
      circle_id: newCircle.circle_id,
      user_id: null,
      content: introMessage,
      is_system: true,
    });

    // 6. Notify both users
    setImmediate(() => {
      void Promise.allSettled([
        this.notifications.create(
          seekerId,
          'match_accepted',
          `${matchedDisplayName} accepted your connection request!`,
          introMessage,
          { circle_id: newCircle.circle_id, match_id: matchId },
        ),
        this.notifications.create(
          matchedId,
          'match_accepted',
          `You're now connected with ${seekerDisplayName}`,
          introMessage,
          { circle_id: newCircle.circle_id, match_id: matchId },
        ),
      ]);
    });

    this.logger.log(
      `DM circle created: ${newCircle.circle_id} for match ${matchId}`,
    );
    return newCircle;
  }

  // ── Group Circle ───────────────────────────────────────────────────────────

  async createGroup(userId: string, dto: CreateCircleDto): Promise<CircleRow> {
    const { data: circle, error } = await this.supabase.admin
      .from('circles')
      .insert({ name: dto.name ?? null, is_dm: false, created_by: userId })
      .select()
      .single();

    if (error || !circle) {
      throw new BadRequestException(
        `Failed to create circle: ${error?.message ?? 'unknown'}`,
      );
    }

    const newCircle = circle as CircleRow;
    const memberIds = [...new Set([userId, ...dto.member_ids])];

    await this.supabase.admin.from('circle_members').insert(
      memberIds.map((uid) => ({
        circle_id: newCircle.circle_id,
        user_id: uid,
      })),
    );

    // Notify invited members (not the creator)
    const invitedIds = dto.member_ids.filter((id) => id !== userId);
    setImmediate(() => {
      void Promise.allSettled(
        invitedIds.map((uid) =>
          this.notifications.create(
            uid,
            'circle_message',
            `You've been added to a group circle`,
            dto.name
              ? `Circle: "${dto.name}"`
              : 'You were added to a new group conversation.',
            { circle_id: newCircle.circle_id },
          ),
        ),
      );
    });

    return newCircle;
  }

  async addMember(
    requestingUserId: string,
    circleId: string,
    newMemberId: string,
  ): Promise<void> {
    const circle = await this.getCircleOrThrow(circleId);

    if (circle.is_dm) {
      throw new BadRequestException('Cannot add members to a 1-on-1 DM circle');
    }

    await this.verifyMembership(requestingUserId, circleId);

    const { error } = await this.supabase.admin
      .from('circle_members')
      .insert({ circle_id: circleId, user_id: newMemberId });

    if (error) {
      throw new BadRequestException(`Failed to add member: ${error.message}`);
    }

    setImmediate(() => {
      void this.notifications.create(
        newMemberId,
        'circle_message',
        `You've been added to a circle`,
        circle.name
          ? `Circle: "${circle.name}"`
          : 'You were added to a conversation.',
        { circle_id: circleId },
      );
    });
  }

  // ── List circles ───────────────────────────────────────────────────────────

  async getMyCircles(userId: string): Promise<CircleWithLastMessage[]> {
    // Get all circle IDs for user
    const { data: memberRows, error: memberErr } = await this.supabase.admin
      .from('circle_members')
      .select('circle_id')
      .eq('user_id', userId);

    if (memberErr || !memberRows || memberRows.length === 0) return [];

    const circleIds = (memberRows as Array<{ circle_id: string }>).map(
      (r) => r.circle_id,
    );

    // Fetch circle details
    const { data: circles } = await this.supabase.admin
      .from('circles')
      .select('*')
      .in('circle_id', circleIds);

    if (!circles || circles.length === 0) return [];

    // Fetch last message per circle
    const lastMessageMap = new Map<
      string,
      { content: string; created_at: string }
    >();
    for (const cid of circleIds) {
      const { data: msgs } = await this.supabase.admin
        .from('circle_messages')
        .select('content, created_at')
        .eq('circle_id', cid)
        .order('created_at', { ascending: false })
        .limit(1);

      if (msgs && msgs.length > 0) {
        const msg = msgs[0] as { content: string; created_at: string };
        lastMessageMap.set(cid, msg);
      }
    }

    // Fetch member counts and other-user info for DMs
    const results: CircleWithLastMessage[] = [];

    for (const circle of circles as CircleRow[]) {
      const { data: membersData } = await this.supabase.admin
        .from('circle_members')
        .select('user_id')
        .eq('circle_id', circle.circle_id);

      const memberIds = (membersData ?? []).map(
        (m: { user_id: string }) => m.user_id,
      );
      const memberCount = memberIds.length;

      let displayName: string | null = null;
      let otherUserId: string | null = null;

      if (circle.is_dm) {
        otherUserId = memberIds.find((id) => id !== userId) ?? null;
        if (otherUserId) {
          const { data: prof } = await this.supabase.admin
            .from('public_profiles')
            .select('profile_document')
            .eq('user_id', otherUserId)
            .maybeSingle();
          const doc =
            (prof as { profile_document?: Record<string, unknown> } | null)
              ?.profile_document ?? {};
          displayName =
            (doc['display_name'] as string) ??
            (doc['name'] as string) ??
            'Anonymous';
        }
      }

      const lastMsg = lastMessageMap.get(circle.circle_id);

      results.push({
        circle_id: circle.circle_id,
        name: circle.name,
        is_dm: circle.is_dm,
        match_id: circle.match_id,
        created_at: circle.created_at,
        display_name: displayName ?? circle.name,
        other_user_id: otherUserId,
        last_message: lastMsg?.content ?? null,
        last_message_at: lastMsg?.created_at ?? null,
        member_count: memberCount,
      });
    }

    // Sort by most recent message
    results.sort((a, b) => {
      const aTime = a.last_message_at ?? a.created_at;
      const bTime = b.last_message_at ?? b.created_at;
      return new Date(bTime).getTime() - new Date(aTime).getTime();
    });

    return results;
  }

  async getById(userId: string, circleId: string): Promise<CircleRow> {
    await this.verifyMembership(userId, circleId);
    return this.getCircleOrThrow(circleId);
  }

  // ── Messages ───────────────────────────────────────────────────────────────

  async getMessages(
    userId: string,
    circleId: string,
    cursor?: Date,
    limit: number = 20,
  ): Promise<CircleMessageRow[]> {
    await this.verifyMembership(userId, circleId);

    let query = this.supabase.admin
      .from('circle_messages')
      .select('*')
      .eq('circle_id', circleId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (cursor) {
      query = query.lt('created_at', cursor.toISOString());
    }

    const { data, error } = await query;

    if (error) {
      this.logger.error(`circle getMessages failed: ${error.message}`);
      return [];
    }

    return (data ?? []) as CircleMessageRow[];
  }

  async sendMessage(
    userId: string,
    circleId: string,
    content: string,
  ): Promise<CircleMessageRow> {
    await this.verifyMembership(userId, circleId);

    const { data, error } = await this.supabase.admin
      .from('circle_messages')
      .insert({ circle_id: circleId, user_id: userId, content })
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(
        `Failed to send message: ${error?.message ?? 'unknown'}`,
      );
    }

    const message = data as CircleMessageRow;

    // Notify other members — debounced: 1 notification per circle per user per 5 min
    setImmediate(() => {
      void this.notifyCircleMembers(userId, circleId, content);
    });

    return message;
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private async getCircleOrThrow(circleId: string): Promise<CircleRow> {
    const { data, error } = await this.supabase.admin
      .from('circles')
      .select('*')
      .eq('circle_id', circleId)
      .maybeSingle();

    if (error || !data) {
      throw new NotFoundException(`Circle ${circleId} not found`);
    }

    return data as CircleRow;
  }

  private async verifyMembership(
    userId: string,
    circleId: string,
  ): Promise<void> {
    const { data } = await this.supabase.admin
      .from('circle_members')
      .select('user_id')
      .eq('circle_id', circleId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!data) {
      throw new ForbiddenException('You are not a member of this circle');
    }
  }

  /**
   * Notify all other circle members about a new message.
   * Debounce: skip if we already sent a 'circle_message' notification in the last 5 minutes.
   */
  private async notifyCircleMembers(
    senderId: string,
    circleId: string,
    content: string,
  ): Promise<void> {
    try {
      const { data: members } = await this.supabase.admin
        .from('circle_members')
        .select('user_id')
        .eq('circle_id', circleId)
        .neq('user_id', senderId);

      if (!members || members.length === 0) return;

      const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();

      for (const member of members as Array<{ user_id: string }>) {
        // Check debounce
        const { count } = await this.supabase.admin
          .from('notifications')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', member.user_id)
          .eq('type', 'circle_message')
          .eq('data->>circle_id', circleId)
          .gt('created_at', fiveMinutesAgo);

        if ((count ?? 0) > 0) continue; // Already notified recently

        await this.notifications.create(
          member.user_id,
          'circle_message',
          'New message in your circle',
          content.slice(0, 100),
          { circle_id: circleId },
        );
      }
    } catch (err) {
      this.logger.error(`notifyCircleMembers failed: ${String(err)}`);
    }
  }
}
