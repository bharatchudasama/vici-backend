-- ============================================================
-- Day 13: Cohorts & Circles
-- Migration: 20260226000016_cohorts_circles.sql
-- Note: All tables created first, then cross-table RLS policies at the bottom.
-- ============================================================

-- ============================================
-- 1. COHORTS
-- ============================================

CREATE TABLE cohorts (
  cohort_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  purpose TEXT,
  domain TEXT,
  join_mode TEXT DEFAULT 'open'         CHECK (join_mode IN ('open','request','invite')),
  is_private BOOLEAN DEFAULT FALSE,
  invite_code TEXT UNIQUE,
  max_members INTEGER,
  member_count INTEGER DEFAULT 0,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_cohorts_domain ON cohorts(domain) WHERE is_private = FALSE;
CREATE INDEX idx_cohorts_search ON cohorts USING GIN(
  to_tsvector('english', name || ' ' || COALESCE(purpose, ''))
);
CREATE INDEX idx_cohorts_invite ON cohorts(invite_code) WHERE invite_code IS NOT NULL;

ALTER TABLE cohorts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass cohorts" ON cohorts
  FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Anyone can read public cohorts" ON cohorts
  FOR SELECT TO authenticated USING (is_private = FALSE);
-- Note: "Members can read private cohorts" added at the bottom after cohort_members exists
CREATE POLICY "Authenticated users can create cohorts" ON cohorts
  FOR INSERT TO authenticated WITH CHECK (created_by = auth.uid());

-- ============================================
-- 2. COHORT MEMBERS
-- ============================================

CREATE TABLE cohort_members (
  cohort_id UUID REFERENCES cohorts(cohort_id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id),
  role TEXT DEFAULT 'member'            CHECK (role IN ('member','admin','moderator')),
  status TEXT DEFAULT 'active'          CHECK (status IN ('active','pending','banned')),
  joined_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (cohort_id, user_id)
);

CREATE INDEX idx_cohort_members_user ON cohort_members(user_id) WHERE status = 'active';
CREATE INDEX idx_cohort_members_pending ON cohort_members(cohort_id, status) WHERE status = 'pending';

ALTER TABLE cohort_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass cohort_members" ON cohort_members
  FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Members can see fellow members" ON cohort_members
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM cohort_members cm2
      WHERE cm2.cohort_id = cohort_members.cohort_id
        AND cm2.user_id = auth.uid()
        AND cm2.status = 'active'
    )
  );

-- Trigger to maintain denormalized member_count
CREATE OR REPLACE FUNCTION update_cohort_member_count() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status = 'active' THEN
    UPDATE cohorts SET member_count = member_count + 1 WHERE cohort_id = NEW.cohort_id;
  ELSIF TG_OP = 'DELETE' AND OLD.status = 'active' THEN
    UPDATE cohorts SET member_count = GREATEST(0, member_count - 1) WHERE cohort_id = OLD.cohort_id;
  ELSIF TG_OP = 'UPDATE' AND OLD.status != 'active' AND NEW.status = 'active' THEN
    UPDATE cohorts SET member_count = member_count + 1 WHERE cohort_id = NEW.cohort_id;
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'active' AND NEW.status != 'active' THEN
    UPDATE cohorts SET member_count = GREATEST(0, member_count - 1) WHERE cohort_id = NEW.cohort_id;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_cohort_member_count
  AFTER INSERT OR UPDATE OR DELETE ON cohort_members
  FOR EACH ROW EXECUTE FUNCTION update_cohort_member_count();

-- ============================================
-- 3. COHORT MESSAGES
-- ============================================

CREATE TABLE cohort_messages (
  message_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cohort_id UUID REFERENCES cohorts(cohort_id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id),
  content TEXT NOT NULL,
  is_system BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_cohort_messages_feed ON cohort_messages(cohort_id, created_at DESC);

ALTER TABLE cohort_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass cohort_messages" ON cohort_messages
  FOR ALL TO service_role USING (true) WITH CHECK (true);
-- Note: member-gated policies added at the bottom

-- ============================================
-- 4. CIRCLES (DMs / Small Groups)
-- ============================================

CREATE TABLE circles (
  circle_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT,
  is_dm BOOLEAN DEFAULT FALSE,
  match_id UUID REFERENCES matches(match_id),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_circles_match ON circles(match_id) WHERE match_id IS NOT NULL;

ALTER TABLE circles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass circles" ON circles
  FOR ALL TO service_role USING (true) WITH CHECK (true);
-- Note: member-gated SELECT policy added at the bottom after circle_members exists
CREATE POLICY "Authenticated users can create circles" ON circles
  FOR INSERT TO authenticated WITH CHECK (true);

-- ============================================
-- 5. CIRCLE MEMBERS
-- ============================================

CREATE TABLE circle_members (
  circle_id UUID REFERENCES circles(circle_id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id),
  joined_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (circle_id, user_id)
);

CREATE INDEX idx_circle_members_user ON circle_members(user_id);

ALTER TABLE circle_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass circle_members" ON circle_members
  FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Members can see circle members" ON circle_members
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM circle_members cm2
      WHERE cm2.circle_id = circle_members.circle_id
        AND cm2.user_id = auth.uid()
    )
  );

-- ============================================
-- 6. CIRCLE MESSAGES
-- ============================================

CREATE TABLE circle_messages (
  message_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id UUID REFERENCES circles(circle_id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id),
  content TEXT NOT NULL,
  is_system BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_circle_messages_feed ON circle_messages(circle_id, created_at DESC);

ALTER TABLE circle_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass circle_messages" ON circle_messages
  FOR ALL TO service_role USING (true) WITH CHECK (true);
-- Note: member-gated policies added at the bottom

-- ============================================
-- 7. NOTIFICATIONS (Lightweight MVP)
-- ============================================

CREATE TABLE notifications (
  notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  data JSONB DEFAULT '{}',
  read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_notifications_user ON notifications(user_id, read, created_at DESC);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass notifications" ON notifications
  FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Users can read own notifications" ON notifications
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Users can update own notifications" ON notifications
  FOR UPDATE TO authenticated USING (user_id = auth.uid());

-- ============================================
-- 8. COHORT JOIN REQUESTS ('request' mode)
-- ============================================

CREATE TABLE cohort_join_requests (
  request_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cohort_id UUID REFERENCES cohorts(cohort_id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id),
  message TEXT,
  status TEXT DEFAULT 'pending'         CHECK (status IN ('pending','approved','rejected')),
  reviewed_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  UNIQUE(cohort_id, user_id)
);

CREATE INDEX idx_join_requests_pending ON cohort_join_requests(cohort_id, status)
  WHERE status = 'pending';

ALTER TABLE cohort_join_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass join_requests" ON cohort_join_requests
  FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Users can see own requests" ON cohort_join_requests
  FOR SELECT TO authenticated USING (user_id = auth.uid());
-- Note: admin visibility policy added at the bottom

-- ============================================
-- 9. CROSS-TABLE RLS POLICIES
--    (added after all referenced tables exist)
-- ============================================

-- cohorts: private cohort visibility for members
CREATE POLICY "Members can read private cohorts" ON cohorts
  FOR SELECT TO authenticated
  USING (
    is_private = TRUE AND EXISTS (
      SELECT 1 FROM cohort_members cm
      WHERE cm.cohort_id = cohorts.cohort_id
        AND cm.user_id = auth.uid()
    )
  );

-- cohort_messages: member-gated read + insert
CREATE POLICY "Members can read cohort messages" ON cohort_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM cohort_members cm
      WHERE cm.cohort_id = cohort_messages.cohort_id
        AND cm.user_id = auth.uid()
        AND cm.status = 'active'
    )
  );
CREATE POLICY "Members can post cohort messages" ON cohort_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM cohort_members cm
      WHERE cm.cohort_id = cohort_messages.cohort_id
        AND cm.user_id = auth.uid()
        AND cm.status = 'active'
    )
  );

-- circles: member-gated SELECT
CREATE POLICY "Members can see their circles" ON circles
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = circles.circle_id
        AND cm.user_id = auth.uid()
    )
  );

-- circle_messages: member-gated read + insert
CREATE POLICY "Members can read circle messages" ON circle_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = circle_messages.circle_id
        AND cm.user_id = auth.uid()
    )
  );
CREATE POLICY "Members can post circle messages" ON circle_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = circle_messages.circle_id
        AND cm.user_id = auth.uid()
    )
  );

-- cohort_join_requests: admin can see all requests in their cohorts
CREATE POLICY "Admins can see cohort requests" ON cohort_join_requests
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM cohort_members cm
      WHERE cm.cohort_id = cohort_join_requests.cohort_id
        AND cm.user_id = auth.uid()
        AND cm.role IN ('admin', 'moderator')
        AND cm.status = 'active'
    )
  );
