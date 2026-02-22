-- ============================================================
-- Migration: 20260223000001_init_users
-- Tables: users, user_profiles, public_profiles
-- Note: users.id is kept in sync with Supabase Auth (auth.users.id)
-- ============================================================

-- ── users ─────────────────────────────────────────────────────────────────
CREATE TABLE users (
  id          UUID        PRIMARY KEY, -- Same as Supabase Auth user id
  email       TEXT        UNIQUE NOT NULL,
  name        TEXT        NOT NULL,
  timezone    TEXT        NOT NULL DEFAULT 'UTC',
  status      TEXT        NOT NULL DEFAULT 'active'
                CHECK (status IN ('active', 'paused')),
  subscription_tier TEXT  NOT NULL DEFAULT 'free'
                CHECK (subscription_tier IN ('free', 'pro', 'team', 'enterprise')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── user_profiles ──────────────────────────────────────────────────────────
-- Identity, learning preferences, energy patterns.
-- Populated incrementally from memory (NOT manually by user).
CREATE TABLE user_profiles (
  user_id              UUID        PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  domain               TEXT,
  subdomain            TEXT,
  skill_level          TEXT        NOT NULL DEFAULT 'intermediate'
                         CHECK (skill_level IN ('beginner', 'intermediate', 'expert')),
  learning_style       JSONB       NOT NULL DEFAULT '{}',
  -- e.g. {"prefers_code": true, "prefers_visuals": false, "pace": "moderate"}
  background           TEXT[]      NOT NULL DEFAULT '{}',
  energy_patterns      JSONB       NOT NULL DEFAULT '{}',
  -- e.g. {"morning": "high", "afternoon": "medium", "evening": "low"}
  optimal_work_hours   JSONB       NOT NULL DEFAULT '{}',
  -- e.g. {"start": "09:00", "end": "17:00"}
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER user_profiles_updated_at
  BEFORE UPDATE ON user_profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── public_profiles ────────────────────────────────────────────────────────
-- Publicly visible subset of profile for community matching.
CREATE TABLE public_profiles (
  user_id             UUID        PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  profile_document    JSONB       NOT NULL DEFAULT '{}',
  public_goals        TEXT[]      NOT NULL DEFAULT '{}',
  interests           TEXT[]      NOT NULL DEFAULT '{}',
  visibility_rules    JSONB       NOT NULL DEFAULT '{"show_goals": true, "show_domain": true}',
  last_updated        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Row-Level Security ─────────────────────────────────────────────────────
ALTER TABLE users          ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public_profiles ENABLE ROW LEVEL SECURITY;

-- Service role bypasses RLS; these policies are for direct client access.
CREATE POLICY "Users can read own row"
  ON users FOR SELECT USING (auth.uid() = id);

CREATE POLICY "Users can update own row"
  ON users FOR UPDATE USING (auth.uid() = id);

CREATE POLICY "Users can read own profile"
  ON user_profiles FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can update own profile"
  ON user_profiles FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Public profiles are visible to authenticated users"
  ON public_profiles FOR SELECT TO authenticated USING (true);
