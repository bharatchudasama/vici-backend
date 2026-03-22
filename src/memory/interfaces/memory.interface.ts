export type MemoryTier = 'core' | 'active' | 'archived';

export type MemorySourceType =
  | 'goal_created'
  | 'goal_completed'
  | 'task_completed'
  | 'habit_logged'
  | 'milestone'
  | 'profile_update'
  | 'integration_sync'
  | 'agent_session'
  | 'behavioral_synthesis';

export interface ExtractedFact {
  content: string;
  tier: MemoryTier;
}

export interface ExtractedFactsResponse {
  facts: ExtractedFact[];
}

export interface StoreMemoryPayload {
  userId: string;
  sourceType: MemorySourceType;
  sourceId?: string;
  content: string;
  goalId?: string;
}

/** Row from memory_store table */
export interface MemoryStoreRow {
  id: string;
  user_id: string;
  mem0_id: string | null;
  content: string;
  tier: MemoryTier;
  source_type: string;
  tags: string[] | null;
  goal_id: string | null;
  expires_at: string | null;
  is_deleted: boolean;
  created_at: string;
  updated_at: string;
}

/** Row from memory_requests table */
export interface MemoryRequestRow {
  id: string;
  user_id: string;
  source_type: string;
  source_id: string | null;
  raw_content: string;
  extracted_facts: ExtractedFact[] | null;
  mem0_ids: string[] | null;
  status: 'pending' | 'stored' | 'skipped' | 'failed';
  skip_reason: string | null;
  created_at: string;
}
