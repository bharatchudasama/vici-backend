-- ============================================================
-- Migration: 20260223000006_fix_memory_rls
-- Fix: Recreate service_role bypass policies for memory tables.
-- Same root cause as migration 000003 — policies created in the same
-- migration as the table may not take effect on hosted Supabase.
-- Pattern mirrors the working policies from 000003.
-- ============================================================

-- Drop existing policies (idempotent)
DROP POLICY IF EXISTS "service_role_bypass_memory_requests" ON memory_requests;
DROP POLICY IF EXISTS "service_role_bypass_memory_store"    ON memory_store;

-- ── memory_requests: service_role full access ───────────────────────────
CREATE POLICY "Service role can manage memory_requests"
  ON memory_requests FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- ── memory_store: service_role full access ──────────────────────────────
CREATE POLICY "Service role can manage memory_store"
  ON memory_store FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
