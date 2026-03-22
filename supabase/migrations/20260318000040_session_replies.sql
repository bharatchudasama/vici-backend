-- Migration: session_replies
-- Adds interactive session support to agent_sessions.

ALTER TABLE agent_sessions
  ADD COLUMN IF NOT EXISTS reply_count      INTEGER      NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_reply_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_interactive   BOOLEAN      NOT NULL DEFAULT FALSE;
