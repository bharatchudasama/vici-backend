export type CohortJoinMode = 'open' | 'request' | 'invite';
export type CohortMemberRole = 'member' | 'admin' | 'moderator';
export type CohortMemberStatus = 'active' | 'pending' | 'banned';
export type JoinRequestStatus = 'pending' | 'approved' | 'rejected';

export interface CohortRow {
  cohort_id: string;
  name: string;
  purpose: string | null;
  domain: string | null;
  join_mode: CohortJoinMode;
  is_private: boolean;
  invite_code: string | null;
  max_members: number | null;
  member_count: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CohortMemberRow {
  cohort_id: string;
  user_id: string;
  role: CohortMemberRole;
  status: CohortMemberStatus;
  joined_at: string;
}

export interface CohortMemberWithProfile extends CohortMemberRow {
  display_name: string;
  bio: string;
}

export interface CohortMessageRow {
  message_id: string;
  cohort_id: string;
  user_id: string | null;
  content: string;
  is_system: boolean;
  created_at: string;
  // Day 14 additions
  channel_id: string | null;
  parent_id: string | null;
  reply_count: number;
  // Day 15 additions
  is_vici_request: boolean | null;
  vici_response: string | null;
}

export interface CohortChannelRow {
  channel_id: string;
  cohort_id: string;
  name: string;
  description: string | null;
  type: 'text' | 'announcement' | 'forum';
  position: number;
  is_default: boolean;
  created_at: string;
}

export interface JoinRequestRow {
  request_id: string;
  cohort_id: string;
  user_id: string;
  message: string | null;
  status: JoinRequestStatus;
  reviewed_by: string | null;
  created_at: string;
  reviewed_at: string | null;
}
