-- ============================================================
-- Migration: Add 'sent' to agentic_tasks.status CHECK constraint
-- Day 20 — Full agentic execution (email send path)
-- ============================================================

-- Postgres does not support altering CHECK constraints in-place.
-- Drop the existing constraint and recreate it with 'sent' included.

ALTER TABLE agentic_tasks
  DROP CONSTRAINT IF EXISTS agentic_tasks_status_check;

ALTER TABLE agentic_tasks
  ADD CONSTRAINT agentic_tasks_status_check
    CHECK (status IN (
      'pending', 'executing', 'awaiting_approval',
      'approved', 'sent', 'completed', 'failed', 'cancelled'
    ));
