-- ============================================================
-- Migration: 20260223000003_fix_rls_policies
-- Fix: Add explicit service_role bypass policies for goal_phases
--      and milestones tables, plus INSERT/UPDATE policies for
--      authenticated users.
--
-- Root cause: goal_phases and milestones only had SELECT policies.
-- Server-side inserts (using the service_role JWT) require either
-- BYPASSRLS privilege OR an explicit "TO service_role" policy.
-- ============================================================

-- ── goal_phases: service_role full access ───────────────────────────────
CREATE POLICY "Service role can manage phases"
  ON goal_phases FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- goal_phases: authenticated users can insert/update phases for their own goals
CREATE POLICY "Users can insert own phases"
  ON goal_phases FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM user_goals g
      WHERE g.id = goal_id AND g.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can update own phases"
  ON goal_phases FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM user_goals g
      WHERE g.id = goal_id AND g.user_id = auth.uid()
    )
  );

-- ── milestones: service_role full access ────────────────────────────────
CREATE POLICY "Service role can manage milestones"
  ON milestones FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- milestones: authenticated users can insert/update milestones in their own phases
CREATE POLICY "Users can insert own milestones"
  ON milestones FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM goal_phases p
      JOIN user_goals g ON g.id = p.goal_id
      WHERE p.id = phase_id AND g.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can update own milestones"
  ON milestones FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM goal_phases p
      JOIN user_goals g ON g.id = p.goal_id
      WHERE p.id = phase_id AND g.user_id = auth.uid()
    )
  );

-- ── user_goals: service_role full access ────────────────────────────────
-- Belt-and-suspenders: the "FOR ALL" policy already covers authenticated
-- users, but service_role needs its own explicit bypass policy.
CREATE POLICY "Service role can manage user goals"
  ON user_goals FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
