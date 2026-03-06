export interface MatchRow {
  match_id: string;
  seeker_id: string;
  matched_id: string;
  similarity_score: number;
  skill_bonus: number;
  tag_bonus: number;
  final_score: number;
  match_reason: string | null;
  overlapping_tags: string[];
  status: 'suggested' | 'pending' | 'accepted' | 'rejected' | 'expired';
  suggested_at: string;
  responded_at: string | null;
  matched_responded_at: string | null;
  expires_at: string;
  created_at: string;
}

export interface MatchSuggestion {
  match_id: string;
  similarity_score: number;
  skill_bonus: number;
  tag_bonus: number;
  final_score: number;
  match_reason: string;
  overlapping_tags: string[];
  status: string;
  matched_user: {
    user_id: string;
    display_name: string;
    bio: string;
    experience_tags: string[];
    top_skill_domains: Array<{
      domain: string;
      subdomain: string;
      level: number;
    }>;
    completed_goal_domains: string[];
    completed_milestone_count: number;
    active_goal_domain: string | null;
  };
}

export interface MatchConnection {
  match_id: string;
  other_user: {
    user_id: string;
    display_name: string;
    bio: string;
  };
  role: 'seeker' | 'mentor';
  final_score: number;
  accepted_at: string | null;
}

export interface FeedConfig {
  sigmoid_k: number;
  sigmoid_midpoint: number;
  max_relevance_cap: number;
  lookback_days: number;
  min_match_similarity: number;
  skill_bonus_weight: number;
  tag_overlap_weight: number;
  signal_decay_lambda: number;
}
