export interface WsChannelMessage {
  message_id: string;
  channel_id: string;
  cohort_id: string;
  user_id: string;
  display_name: string;
  content: string;
  parent_id: string | null;
  is_vici_request: boolean;
  created_at: string;
}

export interface WsCircleMessage {
  message_id: string;
  circle_id: string;
  user_id: string;
  display_name: string;
  content: string;
  e2ee: boolean;
  is_vici_request: boolean;
  created_at: string;
}

export interface WsTypingPayload {
  user_id: string;
  display_name: string;
  channel_id?: string;
  circle_id?: string;
}

export interface WsReactionPayload {
  message_id: string;
  reactions: Record<string, number>;
}

export interface WsViciResponse {
  message_id: string;
  content: string;
  is_complete: boolean;
}

export interface SendChannelMessagePayload {
  channel_id: string;
  content: string;
  parent_id?: string;
}

export interface SendCircleMessagePayload {
  circle_id: string;
  content: string;
  encrypted_content?: string;
  ephemeral_pubkey?: string;
  nonce?: string;
  e2ee?: boolean;
}

export interface TypingPayload {
  channel_id?: string;
  circle_id?: string;
}

export interface ReactMessagePayload {
  message_id: string;
  target_type: 'cohort' | 'circle';
  channel_id?: string;
  circle_id?: string;
  emoji: string;
}
