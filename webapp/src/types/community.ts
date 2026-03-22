// Matches the backend FeedItem shape from feed.service.ts
export interface Post {
  post_id: string;
  post_type: string;
  content: string;
  domain?: string;
  media_urls: string[];
  created_at: string;
  score?: number;
  author: { user_id: string; display_name: string };
  reaction_count: number;
  comment_count: number;
  top_reactions: Record<string, number>;
  my_reaction?: string | null;
}

export interface Comment {
  id: string;
  user_id: string;
  author_name: string;
  content: string;
  created_at: string;
}

export interface Cohort {
  id: string;
  name: string;
  purpose?: string;
  member_count: number;
  join_mode: 'open' | 'request' | 'invite';
  created_at: string;
  is_member?: boolean;
}

export interface CohortChannel {
  id: string;
  cohort_id: string;
  name: string;
  description?: string;
}

export interface Message {
  id: string;
  user_id: string;
  author_name: string;
  content: string;
  created_at: string;
}

export interface Circle {
  id: string;
  name?: string;
  other_user?: { id: string; name: string; domain?: string };
  last_message?: string;
  updated_at: string;
}

export interface Match {
  id: string;
  seeker_id: string;
  candidate_id: string;
  candidate_name?: string;
  candidate_domain?: string;
  score: number;
  status: 'suggested' | 'pending' | 'accepted' | 'rejected';
  created_at: string;
}

export interface Notification {
  id: string;
  user_id: string;
  type: string;
  content: string;
  read: boolean;
  created_at: string;
}
