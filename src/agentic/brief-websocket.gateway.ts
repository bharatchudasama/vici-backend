import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import type { TaskExecutionProgress } from './interfaces/agentic.interface.js';

/**
 * BriefWebSocketGateway — provides real-time daily brief progress updates.
 *
 * Clients subscribe with { userId } and receive progress events as
 * VICI works through their task list in the background queue.
 *
 * Namespace: /briefs (separate from the main /ws messaging namespace)
 */
@WebSocketGateway({ namespace: 'briefs', cors: { origin: '*' } })
export class BriefWebSocketGateway {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(BriefWebSocketGateway.name);

  /**
   * Emit a progress event to all connections subscribed to a user's brief room.
   * Called by AgenticQueueProcessor during job execution.
   */
  emitToBrief(userId: string, event: TaskExecutionProgress): void {
    this.server.to(`brief:${userId}`).emit('update', event);
  }

  /** Subscribe to real-time brief updates for a user. */
  @SubscribeMessage('subscribe')
  handleSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { userId: string },
  ): { status: string } {
    const room = `brief:${data.userId}`;
    void client.join(room);
    this.logger.log(`Client ${client.id} subscribed to ${room}`);
    return { status: 'subscribed' };
  }

  /** Unsubscribe from brief updates. */
  @SubscribeMessage('unsubscribe')
  handleUnsubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { userId: string },
  ): { status: string } {
    const room = `brief:${data.userId}`;
    void client.leave(room);
    return { status: 'unsubscribed' };
  }
}
