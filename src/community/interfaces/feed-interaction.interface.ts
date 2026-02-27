export interface PostReactionRow {
  post_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
}

export interface PostCommentRow {
  comment_id: string;
  post_id: string;
  user_id: string;
  parent_id: string | null;
  content: string;
  created_at: string;
}

export interface MessageReactionRow {
  message_id: string;
  target_type: 'cohort' | 'circle';
  user_id: string;
  emoji: string;
  created_at: string;
}
