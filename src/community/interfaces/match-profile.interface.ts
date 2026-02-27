export interface MatchProfileRow {
  user_id: string;
  domains: string[];
  completed_goal_domains: string[];
  completed_milestone_count: number;
  active_goal_domain: string | null;
  current_phase_title: string | null;
  expertise_text: string | null;
  needs_text: string | null;
  expertise_embedding: number[] | null;
  needs_embedding: number[] | null;
  top_skill_domains: TopSkillDomain[];
  target_tags: string[];
  experience_tags: string[];
  last_active_at: string;
  updated_at: string;
}

export interface TopSkillDomain {
  domain: string;
  subdomain: string;
  level: number;
}

export interface MatchProfileUpsert {
  user_id: string;
  domains: string[];
  completed_goal_domains: string[];
  completed_milestone_count: number;
  active_goal_domain: string | null;
  current_phase_title: string | null;
  expertise_text: string | null;
  needs_text: string | null;
  expertise_embedding: string | null; // pgvector format: '[dim0,dim1,...]'
  needs_embedding: string | null;
  top_skill_domains: TopSkillDomain[];
  target_tags: string[];
  experience_tags: string[];
  last_active_at: string;
  updated_at: string;
}
