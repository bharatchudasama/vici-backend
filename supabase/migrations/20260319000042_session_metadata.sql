-- Migration: session_metadata on agent_sessions
-- Stores start_hour and tool_sequence for behavioral analysis.

ALTER TABLE agent_sessions
  ADD COLUMN IF NOT EXISTS session_metadata JSONB DEFAULT '{}';
