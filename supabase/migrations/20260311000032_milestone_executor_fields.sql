-- Migration: add executor/produces/requires fields to milestones
-- Supports the new goal breakdown prompt that designs artifact handoff chains

ALTER TABLE milestones
  ADD COLUMN IF NOT EXISTS executor   TEXT CHECK (executor IN ('agent', 'user', 'habit')) DEFAULT 'user',
  ADD COLUMN IF NOT EXISTS produces   TEXT,
  ADD COLUMN IF NOT EXISTS requires   TEXT;

COMMENT ON COLUMN milestones.executor IS 'Who executes this milestone: agent (VICI autonomous), user (human real-world), habit (recurring user action)';
COMMENT ON COLUMN milestones.produces IS 'Artifact this milestone creates (e.g. file path, document title)';
COMMENT ON COLUMN milestones.requires IS 'Artifact from a prior milestone this one depends on';
