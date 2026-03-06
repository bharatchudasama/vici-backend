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
 * BriefWebSocketGateway — real-time agent progress events.
 *
 * Namespace: /briefs
 *
 * Rooms:
 *   - brief:{userId}   — daily brief progress (legacy)
 *   - agent:{userId}   — agent loop events (new)
 *
 * New events:
 *   'agent_started'            { sessionId, task }
 *   'agent_tool_call'          { sessionId, toolName, paramsSummary }
 *   'agent_tool_result'        { sessionId, toolName, success }
 *   'agent_approval_required'  { sessionId, pendingApproval }
 *   'agent_artifact_created'   { sessionId, artifact }
 *   'agent_completed'          { sessionId, artifacts, totalTokensUsed, turnsUsed }
 *   'agent_failed'             { sessionId, error }
 */
@WebSocketGateway({ namespace: 'briefs', cors: { origin: '*' } })
export class BriefWebSocketGateway {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(BriefWebSocketGateway.name);

  // ── Legacy: daily brief progress ───────────────────────────────────────────

  emitToBrief(userId: string, event: Partial<TaskExecutionProgress>): void {
    this.server.to(`brief:${userId}`).emit('update', event);
  }

  // ── New: agent loop events ─────────────────────────────────────────────────

  emitToAgent(userId: string, event: Partial<TaskExecutionProgress>): void {
    this.server.to(`agent:${userId}`).emit('agent_event', event);
  }

  @SubscribeMessage('subscribe')
  handleSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { userId: string },
  ): { status: string } {
    const briefRoom = `brief:${data.userId}`;
    const agentRoom = `agent:${data.userId}`;
    void client.join(briefRoom);
    void client.join(agentRoom);
    this.logger.log(
      `Client ${client.id} subscribed to ${briefRoom} and ${agentRoom}`,
    );
    return { status: 'subscribed' };
  }

  @SubscribeMessage('subscribe_agent')
  handleSubscribeAgent(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { userId: string },
  ): { status: string } {
    const room = `agent:${data.userId}`;
    void client.join(room);
    this.logger.log(`Client ${client.id} subscribed to agent room ${room}`);
    return { status: 'subscribed' };
  }

  @SubscribeMessage('unsubscribe')
  handleUnsubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { userId: string },
  ): { status: string } {
    void client.leave(`brief:${data.userId}`);
    void client.leave(`agent:${data.userId}`);
    return { status: 'unsubscribed' };
  }
}
