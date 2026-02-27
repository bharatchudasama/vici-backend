-- ============================================================
-- Migration: 20260226000015_community_matching
-- Day 11-12: Community Matching Engine + Feed Infrastructure
--
-- Tables:
--   1. match_profiles    — precomputed matching embeddings + tags per user
--   2. matches           — suggested/pending/accepted/rejected pairs
--   3. posts             — community feed posts (auto-generated + manual)
--   4. feed_config       — tunable feed algorithm knobs (no redeploy needed)
--   5. ALTER user_goals  — add share_activity flag
-- ============================================================

-- ── 1. match_profiles ────────────────────────────────────────────────────────
CREATE TABLE match_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id),

  -- Structured signals for SQL filtering
  domains                  TEXT[]    NOT NULL DEFAULT '{}',
  completed_goal_domains   TEXT[]    DEFAULT '{}',
  completed_milestone_count INTEGER  DEFAULT 0,
  active_goal_domain       TEXT,
  current_phase_title      TEXT,

  -- Text blobs used to generate embeddings (store for debugging/recomputation)
  expertise_text           TEXT,
  needs_text               TEXT,

  -- Embeddings (pgvector — extension already enabled in migration 000012)
  expertise_embedding      vector(1536),
  needs_embedding          vector(1536),

  -- Skill context (denormalized for query performance)
  top_skill_domains        JSONB     DEFAULT '[]',  -- [{domain, subdomain, level}] top 5

  -- Structured tags for precise matching
  -- These handle specificity that embeddings miss: school names, exam names, tools, etc.
  target_tags              TEXT[]    DEFAULT '{}',      -- seeker: what they're targeting
  experience_tags          TEXT[]    DEFAULT '{}',      -- mentor: what they've done

  -- Freshness
  last_active_at           TIMESTAMP DEFAULT NOW(),
  updated_at               TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_match_profiles_domains
  ON match_profiles USING GIN(domains);

CREATE INDEX idx_match_profiles_completed
  ON match_profiles USING GIN(completed_goal_domains);

CREATE INDEX idx_match_profiles_expertise_emb
  ON match_profiles USING hnsw(expertise_embedding vector_cosine_ops);

CREATE INDEX idx_match_profiles_needs_emb
  ON match_profiles USING hnsw(needs_embedding vector_cosine_ops);

CREATE INDEX idx_match_profiles_active_domain
  ON match_profiles(active_goal_domain)
  WHERE active_goal_domain IS NOT NULL;

CREATE INDEX idx_match_profiles_active
  ON match_profiles(last_active_at DESC);

CREATE INDEX idx_match_profiles_target_tags
  ON match_profiles USING GIN(target_tags);

CREATE INDEX idx_match_profiles_exp_tags
  ON match_profiles USING GIN(experience_tags);

-- RLS
ALTER TABLE match_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role bypass match_profiles"
  ON match_profiles FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "Users can read all match_profiles"
  ON match_profiles FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Users can update own match_profile"
  ON match_profiles FOR UPDATE TO authenticated
  USING (user_id = auth.uid());

-- ── 2. matches ───────────────────────────────────────────────────────────────
CREATE TABLE matches (
  match_id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  seeker_id         UUID        REFERENCES users(id) NOT NULL,
  matched_id        UUID        REFERENCES users(id) NOT NULL,
  similarity_score  NUMERIC(5,4) NOT NULL,
  skill_bonus       NUMERIC(5,4) DEFAULT 0,
  tag_bonus         NUMERIC(5,4) DEFAULT 0,
  final_score       NUMERIC(5,4) NOT NULL,
  match_reason      TEXT,
  overlapping_tags  TEXT[]      DEFAULT '{}',  -- for display in UI
  status            TEXT        DEFAULT 'suggested'
                    CHECK (status IN ('suggested', 'pending', 'accepted', 'rejected', 'expired')),
  suggested_at      TIMESTAMP   DEFAULT NOW(),
  responded_at      TIMESTAMP,
  matched_responded_at TIMESTAMP,
  expires_at        TIMESTAMP   DEFAULT NOW() + INTERVAL '7 days',
  created_at        TIMESTAMP   DEFAULT NOW(),

  -- Prevent duplicate active pairs
  UNIQUE(seeker_id, matched_id)
);

CREATE INDEX idx_matches_seeker
  ON matches(seeker_id, status);

CREATE INDEX idx_matches_matched
  ON matches(matched_id, status);

CREATE INDEX idx_matches_expires
  ON matches(expires_at)
  WHERE status = 'suggested';

-- RLS
ALTER TABLE matches ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role bypass matches"
  ON matches FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "Users can see own matches"
  ON matches FOR SELECT TO authenticated
  USING (seeker_id = auth.uid() OR matched_id = auth.uid());

-- ── 3. posts ─────────────────────────────────────────────────────────────────
CREATE TABLE posts (
  post_id     UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID    REFERENCES users(id) NOT NULL,
  goal_id     UUID    REFERENCES user_goals(id),
  post_type   TEXT    DEFAULT 'update'
              CHECK (post_type IN ('update', 'milestone_share', 'question', 'insight', 'goal_announcement')),
  content     TEXT    NOT NULL,
  domain      TEXT,
  visibility  TEXT    DEFAULT 'public'
              CHECK (visibility IN ('public', 'cohort', 'circle')),
  created_at  TIMESTAMP DEFAULT NOW(),
  updated_at  TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_posts_domain_recency
  ON posts(domain, created_at DESC);

CREATE INDEX idx_posts_recency
  ON posts(created_at DESC);

CREATE INDEX idx_posts_user
  ON posts(user_id, created_at DESC);

-- RLS
ALTER TABLE posts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Service role bypass posts"
  ON posts FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "Users can read public posts"
  ON posts FOR SELECT TO authenticated
  USING (visibility = 'public');

CREATE POLICY "Users can create own posts"
  ON posts FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

-- ── 4. feed_config ───────────────────────────────────────────────────────────
CREATE TABLE feed_config (
  key         TEXT      PRIMARY KEY,
  value       NUMERIC   NOT NULL,
  description TEXT,
  updated_at  TIMESTAMP DEFAULT NOW()
);

INSERT INTO feed_config VALUES
  ('sigmoid_k',          0.05, 'Steepness of feed clustering transition'),
  ('sigmoid_midpoint',   50,   'Domain post count at which feed is 50/50 blend'),
  ('max_relevance_cap',  0.80, 'Max domain weight — always keep 20%+ discovery'),
  ('lookback_days',      14,   'Window for counting domain density'),
  ('min_match_similarity', 0.40, 'Below this cosine similarity, show no match'),
  ('skill_bonus_weight', 0.10, 'Weight for skill level bonus in match scoring'),
  ('tag_overlap_weight', 0.15, 'Bonus per overlapping tag between seeker targets and candidate experience'),
  ('signal_decay_lambda', 0.03, 'Exponential decay rate for signal weights (half-life ~23 days)');

-- ── 5. share_activity on user_goals ──────────────────────────────────────────
ALTER TABLE user_goals
  ADD COLUMN IF NOT EXISTS share_activity BOOLEAN DEFAULT TRUE;
