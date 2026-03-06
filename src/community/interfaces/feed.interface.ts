export interface PostRow {
  post_id: string;
  user_id: string;
  goal_id: string | null;
  post_type:
    | 'update'
    | 'milestone_share'
    | 'question'
    | 'insight'
    | 'goal_announcement';
  content: string;
  domain: string | null;
  visibility: 'public' | 'cohort' | 'circle';
  media_urls: string[];
  created_at: string;
  updated_at: string;
  // Day 16 additions (populated by DB triggers)
  reaction_count: number | null;
  comment_count: number | null;
  top_reactions: Record<string, number> | null;
}

export interface FeedItem {
  post_id: string;
  post_type: string;
  content: string;
  domain: string | null;
  media_urls: string[];
  created_at: string;
  score: number;
  author: {
    user_id: string;
    display_name: string;
  };
  // Day 16 additions
  reaction_count: number;
  comment_count: number;
  top_reactions: Record<string, number>;
  my_reaction: string | null;
}

export interface CreatePostDto {
  content: string;
  post_type?:
    | 'update'
    | 'milestone_share'
    | 'question'
    | 'insight'
    | 'goal_announcement';
  goal_id?: string;
  visibility?: 'public' | 'cohort' | 'circle';
  media_urls?: string[];
}

export interface UploadUrlRequest {
  file_name: string;
  content_type: string;
}

export interface UploadUrlResponse {
  upload_url: string;
  public_url: string;
  path: string;
  expires_in: number;
}
