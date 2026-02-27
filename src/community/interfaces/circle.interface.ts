export interface CircleRow {
  circle_id: string;
  name: string | null;
  is_dm: boolean;
  match_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface CircleMemberRow {
  circle_id: string;
  user_id: string;
  joined_at: string;
}

export interface CircleMessageRow {
  message_id: string;
  circle_id: string;
  user_id: string | null;
  content: string;
  is_system: boolean;
  created_at: string;
}

export interface CircleWithLastMessage {
  circle_id: string;
  name: string | null;
  is_dm: boolean;
  match_id: string | null;
  created_at: string;
  /** For DMs: the other person's display name */
  display_name: string | null;
  /** For DMs: the other person's user_id */
  other_user_id: string | null;
  last_message: string | null;
  last_message_at: string | null;
  member_count: number;
}
