-- Migration: Integration Readiness + User Role
-- Adds fields to support per-user integration configuration and role-based agent behavior.

-- Add user_role to user_profiles
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS user_role TEXT DEFAULT 'professional' CHECK (
    user_role IN ('student', 'professional', 'researcher', 'founder', 'athlete', 'creator', 'general')
  );

-- Add integration fields to agentic_permissions
ALTER TABLE agentic_permissions
  ADD COLUMN IF NOT EXISTS enabled_integrations TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS integration_configs JSONB DEFAULT '{}';

-- Add progress_notes to user_goals (for update_goal_progress tool)
ALTER TABLE user_goals
  ADD COLUMN IF NOT EXISTS progress_notes JSONB DEFAULT '[]';

-- Add completed_at to milestones if not already present
ALTER TABLE milestones
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

-- Index for integration lookups
CREATE INDEX IF NOT EXISTS idx_agentic_permissions_integrations
  ON agentic_permissions USING gin(enabled_integrations);

-- RLS: service role bypass for new columns (inherited from existing table policies)
-- No new policies needed — existing service_role policies cover new columns.

COMMENT ON COLUMN user_profiles.user_role IS 'Agent behavior mode: student|professional|researcher|founder|athlete|creator|general';
COMMENT ON COLUMN agentic_permissions.enabled_integrations IS 'List of active integrations e.g. {gmail,github,strava}';
COMMENT ON COLUMN agentic_permissions.integration_configs IS 'Per-integration configuration JSON e.g. {"github":{"repo":"user/repo"}}';
COMMENT ON COLUMN user_goals.progress_notes IS 'Array of progress notes from agent sessions and integrations';
