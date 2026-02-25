-- ============================================================
-- Migration: 20260225000014_new_tables
-- New tables: scheduled_blocks, weekly_outcomes, reshuffle_history,
--             calendar_snapshots
-- ============================================================

-- ── scheduled_blocks ─────────────────────────────────────────────────────────
-- Tactical time-blocked tasks. One milestone (weekly target) → many blocks.
-- Output of POST /goals/:id/plan-week (DAILY_SCHEDULE LLM).
CREATE TABLE scheduled_blocks (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  milestone_id     UUID        NOT NULL REFERENCES milestones(id) ON DELETE CASCADE,
  goal_id          UUID        NOT NULL REFERENCES user_goals(id) ON DELETE CASCADE,
  user_id          UUID        NOT NULL REFERENCES users(id)      ON DELETE CASCADE,
  title            TEXT        NOT NULL,
  scheduled_date   DATE        NOT NULL,
  start_time       TIME        NOT NULL,
  end_time         TIME        NOT NULL,
  duration_minutes INT         NOT NULL,
  energy_level     TEXT        CHECK (energy_level IN ('low','medium','high')),
  is_completed     BOOLEAN     NOT NULL DEFAULT FALSE,
  completed_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_scheduled_blocks_user_date
  ON scheduled_blocks(user_id, scheduled_date);
CREATE INDEX idx_scheduled_blocks_milestone
  ON scheduled_blocks(milestone_id);
CREATE INDEX idx_scheduled_blocks_incomplete
  ON scheduled_blocks(user_id, is_completed, scheduled_date)
  WHERE is_completed = FALSE;

-- ── weekly_outcomes ───────────────────────────────────────────────────────────
-- Strategic week-level tracking. One row per (goal, week_number).
-- Drives stagnation detection: if status='missed' for N consecutive weeks →
-- surface reshuffle nudge.
CREATE TABLE weekly_outcomes (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id              UUID        NOT NULL REFERENCES user_goals(id) ON DELETE CASCADE,
  user_id              UUID        NOT NULL REFERENCES users(id)      ON DELETE CASCADE,
  week_number          INT         NOT NULL,
  week_start           DATE        NOT NULL,
  week_end             DATE        NOT NULL,
  status               TEXT        NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending','completed','missed','partial')),
  milestones_total     INT         NOT NULL DEFAULT 0,
  milestones_completed INT         NOT NULL DEFAULT 0,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(goal_id, week_number)
);

CREATE INDEX idx_weekly_outcomes_goal
  ON weekly_outcomes(goal_id, week_number);

CREATE TRIGGER weekly_outcomes_updated_at
  BEFORE UPDATE ON weekly_outcomes
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── reshuffle_history ─────────────────────────────────────────────────────────
-- Full audit trail for every reshuffle proposal.
-- Stores the side-by-side diff (old_plan vs new_plan) for the UI.
-- Also used for "Identity Delta" analytics (what did the user sacrifice to ship?).
CREATE TABLE reshuffle_history (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id        UUID        NOT NULL REFERENCES user_goals(id) ON DELETE CASCADE,
  user_id        UUID        NOT NULL REFERENCES users(id)      ON DELETE CASCADE,
  reason         TEXT        NOT NULL,
  strategy       TEXT        NOT NULL DEFAULT 'COMPRESS'
                   CHECK (strategy IN ('COMPRESS','DROP','PARALLELIZE')),
  -- Snapshots: phases → milestones with week assignments at the time of reshuffle
  old_plan       JSONB       NOT NULL,
  new_plan       JSONB       NOT NULL,
  -- Diff metadata for the side-by-side UI
  changes        JSONB       NOT NULL DEFAULT '{}',
  -- { preserved_outcomes: [...], sacrificed: [...], llm_explanation: "..." }
  tradeoffs      JSONB       NOT NULL DEFAULT '{}',
  llm_reasoning  TEXT,
  output_first_mode BOOLEAN  NOT NULL DEFAULT FALSE,
  status         TEXT        NOT NULL DEFAULT 'proposed'
                   CHECK (status IN ('proposed','applied','rejected')),
  applied_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_reshuffle_history_goal
  ON reshuffle_history(goal_id, created_at DESC);

-- ── calendar_snapshots ────────────────────────────────────────────────────────
-- Stores mock (and later real) calendar events for scheduling.
-- Free slots are derived by subtracting busy blocks from working hours (9–18).
--
-- TODO (Sprint 4): Add OAuth calendar integrations:
--   - Google Calendar: googleapis SDK, OAuth 2.0, webhook sync
--   - Microsoft Outlook: @microsoft/microsoft-graph-client, Azure AD OAuth
--   - Apple Calendar: CalDAV protocol (EventKit on mobile side)
--   - Apple Health: HealthKit for real energy/sleep data
--   Add columns: google_event_id TEXT, ms_event_id TEXT, caldav_uid TEXT
CREATE TABLE calendar_snapshots (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date        DATE        NOT NULL,
  start_time  TIME        NOT NULL,
  end_time    TIME        NOT NULL,
  title       TEXT        NOT NULL,
  event_type  TEXT        NOT NULL CHECK (event_type IN ('busy','free')),
  source      TEXT        NOT NULL DEFAULT 'mock'
                CHECK (source IN ('mock','google','microsoft','apple')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_calendar_snapshots_user_date
  ON calendar_snapshots(user_id, date);

-- ── Row-Level Security ────────────────────────────────────────────────────────
ALTER TABLE scheduled_blocks  ENABLE ROW LEVEL SECURITY;
ALTER TABLE weekly_outcomes   ENABLE ROW LEVEL SECURITY;
ALTER TABLE reshuffle_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_snapshots ENABLE ROW LEVEL SECURITY;

-- service_role bypasses RLS
CREATE POLICY "service_role bypass scheduled_blocks"  ON scheduled_blocks  TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role bypass weekly_outcomes"   ON weekly_outcomes   TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role bypass reshuffle_history" ON reshuffle_history TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role bypass calendar_snapshots" ON calendar_snapshots TO service_role USING (true) WITH CHECK (true);

-- authenticated user policies
CREATE POLICY "Users read own scheduled_blocks"
  ON scheduled_blocks FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users read own weekly_outcomes"
  ON weekly_outcomes FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users read own reshuffle_history"
  ON reshuffle_history FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users read own calendar"
  ON calendar_snapshots FOR SELECT USING (auth.uid() = user_id);
