-- ============================================================
-- Migration: 20260225000013_reshuffle_schema
-- Alter existing tables to support the reshuffling engine.
-- Adds week-window semantics to milestones, start_date to goals,
-- busy_blocks to user_profiles.
-- ============================================================

-- ── user_goals: add tracking columns ────────────────────────────────────────
ALTER TABLE user_goals
  ADD COLUMN IF NOT EXISTS start_date            DATE        NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS last_reshuffle_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS stagnation_flagged_at TIMESTAMPTZ;

-- ── milestones: repurpose as "weekly targets" ────────────────────────────────
-- Milestones are no longer atomic tasks — they are weekly deliverables.
-- scheduled_blocks (Migration 14) hold the actual time-blocked tasks.
ALTER TABLE milestones
  ADD COLUMN IF NOT EXISTS week_number                 INT,
  ADD COLUMN IF NOT EXISTS week_start_date             DATE,
  ADD COLUMN IF NOT EXISTS week_end_date               DATE,
  ADD COLUMN IF NOT EXISTS status                      TEXT NOT NULL DEFAULT 'pending'
                             CHECK (status IN ('pending','active','completed','missed','dropped')),
  ADD COLUMN IF NOT EXISTS energy_level_required       TEXT
                             CHECK (energy_level_required IN ('low','medium','high')),
  ADD COLUMN IF NOT EXISTS estimated_duration_minutes  INT NOT NULL DEFAULT 60;

-- Back-fill: mark all previously-completed milestones as status='completed'
UPDATE milestones SET status = 'completed' WHERE completed = TRUE AND status = 'pending';

-- Index for week-based queries (stagnation detection, plan-week)
CREATE INDEX IF NOT EXISTS idx_milestones_week
  ON milestones(user_id, week_number, status);

-- ── user_profiles: add user-defined recurring busy blocks ───────────────────
-- busy_blocks: array of {day?, date?, start, end, title, recurring}
-- e.g. [{"day":"monday","start":"09:00","end":"09:30","title":"Standup","recurring":true}]
-- NOTE: This is the MVP calendar mechanism. Replace with full OAuth calendar
-- integration in Sprint 4 (Google Calendar, Microsoft Outlook, Apple CalDAV).
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS busy_blocks JSONB NOT NULL DEFAULT '[]';
