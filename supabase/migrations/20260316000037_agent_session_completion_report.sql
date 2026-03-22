-- Add completion_report column to agent_sessions
-- Stores the constitution-style outcome summary (✅ result, 📊 finding, 📄 artifact, 👉 next)
-- shown to user after session completes.

ALTER TABLE agent_sessions
  ADD COLUMN IF NOT EXISTS completion_report TEXT;
