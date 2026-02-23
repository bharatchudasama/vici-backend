-- ============================================================
-- Migration: 20260223000007_harden_rls
-- Adds explicit service_role bypass policies to all tables that
-- currently rely on implicit BYPASSRLS privilege (unreliable on
-- hosted Supabase). Also hardens memory_store SELECT to exclude
-- soft-deleted rows at the policy level.
-- ============================================================

-- ── users ──────────────────────────────────────────────────────────────────
CREATE POLICY "Service role can manage users"
  ON users FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- ── user_profiles ──────────────────────────────────────────────────────────
CREATE POLICY "Service role can manage user_profiles"
  ON user_profiles FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- ── public_profiles ────────────────────────────────────────────────────────
CREATE POLICY "Service role can manage public_profiles"
  ON public_profiles FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- ── memory_store: harden user SELECT to exclude soft-deleted rows ──────────
-- Drop the old permissive SELECT policy and replace with one that enforces
-- is_deleted = false at the DB level — not just in the service layer.
DROP POLICY IF EXISTS "users_read_own_memory_store" ON memory_store;

CREATE POLICY "Users can read own active memory_store"
  ON memory_store FOR SELECT
  USING (auth.uid() = user_id AND is_deleted = FALSE);
