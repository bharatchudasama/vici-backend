-- ============================================================
-- Migration: 20260223000011_skill_levels_rls
-- Separate migration for user_skill_levels RLS policies.
-- (Service_role bypass must be a separate migration on hosted
--  Supabase — see migrations 000003, 000006, 000007 for precedent.)
-- ============================================================

-- Service role: full access (all skill updates happen server-side)
CREATE POLICY "Service role can manage user_skill_levels"
  ON user_skill_levels FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Users: read their own skill levels (useful for profile display)
CREATE POLICY "Users can read own skill levels"
  ON user_skill_levels FOR SELECT
  USING (auth.uid() = user_id);
