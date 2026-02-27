export interface PostRow {
  post_id: string;
  user_id: string;
  goal_id: string | null;
  post_type: 'update' | 'milestone_share' | 'question' | 'insight' | 'goal_announcement';
  content: string;
  domain: string | null;
  visibility: 'public' | 'cohort' | 'circle';
  created_at: string;
  updated_at: string;
}

export interface FeedItem {
  post_id: string;
  post_type: string;
  content: string;
  domain: string | null;
  created_at: string;
  score: number;
  author: {
    user_id: string;
    display_name: string;
  };
}

export interface CreatePostDto {
  content: string;
  post_type?: 'update' | 'milestone_share' | 'question' | 'insight' | 'goal_announcement';
  goal_id?: string;
  visibility?: 'public' | 'cohort' | 'circle';
}
