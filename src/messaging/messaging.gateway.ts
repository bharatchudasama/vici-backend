import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { SupabaseService } from '../supabase/supabase.service.js';
import { MessagingService } from './messaging.service.js';
import type {
  SendChannelMessagePayload,
  SendCircleMessagePayload,
  TypingPayload,
  ReactMessagePayload,
} from './interfaces/messaging.interface.js';
import type { NotificationRow } from '../community/interfaces/notification.interface.js';

@WebSocketGateway({
  namespace: '/ws',
  cors: { origin: '*' },
  transports: ['websocket'],
})
export class MessagingGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(MessagingGateway.name);

  // Setter injection to avoid circular dependency
  private _viciChatService: ViciChatServiceInterface | null = null;

  constructor(
    private readonly supabase: SupabaseService,
    private readonly messagingService: MessagingService,
  ) {}

  async handleConnection(socket: Socket): Promise<void> {
    const token = socket.handshake.auth?.['token'] as string | undefined;
    if (!token) {
      socket.disconnect();
      return;
    }

    // Validate JWT via Supabase
    const {
      data: { user },
      error,
    } = await this.supabase.admin.auth.getUser(token);
    if (error || !user) {
      socket.disconnect();
      return;
    }

    const userId = user.id;
    socket.data['userId'] = userId;

    // Auto-join channel rooms
    const { data: channelIds } = await this.supabase.admin
      .from('cohort_members')
      .select('cohort_id')
      .eq('user_id', userId)
      .eq('status', 'active');

    if (channelIds && channelIds.length > 0) {
      const cohortIdList = (channelIds as Array<{ cohort_id: string }>).map(
        (r) => r.cohort_id,
      );
      const { data: channels } = await this.supabase.admin
        .from('cohort_channels')
        .select('channel_id')
        .in('cohort_id', cohortIdList);

      for (const ch of (channels ?? []) as Array<{ channel_id: string }>) {
        await socket.join(`ch:${ch.channel_id}`);
      }
    }

    // Auto-join circle rooms
    const { data: circleIds } = await this.supabase.admin
      .from('circle_members')
      .select('circle_id')
      .eq('user_id', userId);

    for (const c of (circleIds ?? []) as Array<{ circle_id: string }>) {
      await socket.join(`circle:${c.circle_id}`);
    }

    // Personal notification room
    await socket.join(`user:${userId}`);

    this.logger.log(`Socket connected: ${socket.id} userId=${userId}`);
    socket.emit('connected', { userId });
  }

  handleDisconnect(socket: Socket): void {
    const userId = socket.data['userId'] as string | undefined;
    this.logger.log(
      `Socket disconnected: ${socket.id} userId=${userId ?? 'unknown'}`,
    );
  }

  @SubscribeMessage('channel:send')
  async handleChannelMessage(
    @ConnectedSocket() socket: Socket,
    @MessageBody() payload: SendChannelMessagePayload,
  ): Promise<void> {
    const userId = socket.data['userId'] as string | undefined;
    if (!userId) return;

    const message = await this.messagingService.persistChannelMessage(
      userId,
      payload,
    );
    if (!message) return;

    const displayName = await this.messagingService.getUserDisplayName(userId);

    const wsMsg = {
      message_id: message.message_id,
      channel_id: message.channel_id,
      cohort_id: message.cohort_id,
      user_id: userId,
      display_name: displayName,
      content: message.content,
      parent_id: message.parent_id ?? null,
      is_vici_request: message.is_vici_request ?? false,
      created_at: message.created_at,
    };

    this.server.to(`ch:${payload.channel_id}`).emit('channel:message', wsMsg);

    if (message.parent_id) {
      this.server.to(`ch:${payload.channel_id}`).emit('channel:thread_update', {
        message_id: message.parent_id,
        reply_count: message.reply_count ?? 0,
      });
    }

    // Fire @vici handler if needed
    if (message.is_vici_request) {
      void this.handleViciMentionAsync(
        userId,
        message,
        payload.channel_id,
        undefined,
      );
    }
  }

  @SubscribeMessage('circle:send')
  async handleCircleMessage(
    @ConnectedSocket() socket: Socket,
    @MessageBody() payload: SendCircleMessagePayload,
  ): Promise<void> {
    const userId = socket.data['userId'] as string | undefined;
    if (!userId) return;

    const message = await this.messagingService.persistCircleMessage(
      userId,
      payload,
    );
    if (!message) return;

    const displayName = await this.messagingService.getUserDisplayName(userId);

    const wsMsg = {
      message_id: message.message_id,
      circle_id: payload.circle_id,
      user_id: userId,
      display_name: displayName,
      content: message.e2ee ? '[encrypted]' : message.content,
      e2ee: message.e2ee ?? false,
      is_vici_request: message.is_vici_request ?? false,
      created_at: message.created_at,
    };

    this.server.to(`circle:${payload.circle_id}`).emit('circle:message', wsMsg);

    if (message.is_vici_request) {
      void this.handleViciMentionAsync(
        userId,
        message,
        undefined,
        payload.circle_id,
      );
    }
  }

  @SubscribeMessage('typing:start')
  handleTypingStart(
    @ConnectedSocket() socket: Socket,
    @MessageBody() payload: TypingPayload,
  ): void {
    const userId = socket.data['userId'] as string | undefined;
    if (!userId) return;

    const room = payload.channel_id
      ? `ch:${payload.channel_id}`
      : payload.circle_id
        ? `circle:${payload.circle_id}`
        : null;

    if (!room) return;

    socket.to(room).emit('typing:start', {
      user_id: userId,
      channel_id: payload.channel_id,
      circle_id: payload.circle_id,
    });
  }

  @SubscribeMessage('typing:stop')
  handleTypingStop(
    @ConnectedSocket() socket: Socket,
    @MessageBody() payload: TypingPayload,
  ): void {
    const userId = socket.data['userId'] as string | undefined;
    if (!userId) return;

    const room = payload.channel_id
      ? `ch:${payload.channel_id}`
      : payload.circle_id
        ? `circle:${payload.circle_id}`
        : null;

    if (!room) return;

    socket.to(room).emit('typing:stop', {
      user_id: userId,
      channel_id: payload.channel_id,
      circle_id: payload.circle_id,
    });
  }

  @SubscribeMessage('msg:react')
  async handleReaction(
    @ConnectedSocket() socket: Socket,
    @MessageBody() payload: ReactMessagePayload,
  ): Promise<void> {
    const userId = socket.data['userId'] as string | undefined;
    if (!userId) return;

    const reactions = await this.messagingService.upsertMessageReaction(
      userId,
      payload.message_id,
      payload.target_type,
      payload.emoji,
    );

    const room = payload.channel_id
      ? `ch:${payload.channel_id}`
      : payload.circle_id
        ? `circle:${payload.circle_id}`
        : null;

    if (room) {
      this.server.to(room).emit('msg:reaction', {
        message_id: payload.message_id,
        reactions,
      });
    }
  }

  /** Called by NotificationService to push to online users */
  pushNotification(userId: string, notification: NotificationRow): void {
    this.server.to(`user:${userId}`).emit('notification:push', {
      notification_id: notification.notification_id,
      type: notification.type,
      title: notification.title,
      body: notification.body,
      data: notification.data,
    });
  }

  /** Called by CohortService/CircleService when rooms change */
  async joinRoom(userId: string, room: string): Promise<void> {
    const sockets = await this.server.in(`user:${userId}`).fetchSockets();
    for (const s of sockets) {
      await s.join(room);
    }
  }

  async leaveRoom(userId: string, room: string): Promise<void> {
    const sockets = await this.server.in(`user:${userId}`).fetchSockets();
    for (const s of sockets) {
      s.leave(room);
    }
  }

  /** Broadcast a VICI streaming response token */
  broadcastViciToken(
    room: string,
    messageId: string,
    content: string,
    isComplete: boolean,
  ): void {
    this.server.to(room).emit('vici:response', {
      message_id: messageId,
      content,
      is_complete: isComplete,
    });
  }

  private async handleViciMentionAsync(
    userId: string,
    message: {
      message_id: string;
      content: string;
      vici_query?: string | null;
    },
    channelId: string | undefined,
    circleId: string | undefined,
  ): Promise<void> {
    if (!this._viciChatService) return;

    const room = channelId
      ? `ch:${channelId}`
      : circleId
        ? `circle:${circleId}`
        : null;
    if (!room) return;

    try {
      await this._viciChatService.handleViciMention(
        userId,
        message.content,
        { channelId, circleId, messageId: message.message_id },
        (event: string, payload: unknown) =>
          this.server.to(room).emit(event, payload),
      );
    } catch (err) {
      this.logger.error(`VICI mention handling failed: ${String(err)}`);
    }
  }

  setViciChatService(svc: ViciChatServiceInterface): void {
    this._viciChatService = svc;
  }
}

/** Interface to avoid circular dependency via dynamic import */
interface ViciChatServiceInterface {
  handleViciMention: (
    userId: string,
    content: string,
    ctx: { channelId?: string; circleId?: string; messageId: string },
    broadcast: (event: string, payload: unknown) => void,
  ) => Promise<void>;
}
