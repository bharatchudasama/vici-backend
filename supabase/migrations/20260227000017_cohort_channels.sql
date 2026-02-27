-- ============================================================
-- Day 14: Cohort Channels
-- Migration: 20260227000017_cohort_channels.sql
-- ============================================================

CREATE TABLE cohort_channels (
  channel_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cohort_id    UUID REFERENCES cohorts(cohort_id) ON DELETE CASCADE NOT NULL,
  name         TEXT NOT NULL,
  description  TEXT,
  type         TEXT DEFAULT 'text'
    CHECK (type IN ('text', 'announcement', 'forum')),
  position     INTEGER DEFAULT 0,
  is_default   BOOLEAN DEFAULT FALSE,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_channels_cohort ON cohort_channels(cohort_id, position);

ALTER TABLE cohort_channels ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass cohort_channels" ON cohort_channels
  FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Members can read channels" ON cohort_channels
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM cohort_members cm
      WHERE cm.cohort_id = cohort_channels.cohort_id
        AND cm.user_id = auth.uid() AND cm.status = 'active'
    )
  );
CREATE POLICY "Admins can manage channels" ON cohort_channels
  FOR ALL TO authenticated USING (
    EXISTS (
      SELECT 1 FROM cohort_members cm
      WHERE cm.cohort_id = cohort_channels.cohort_id
        AND cm.user_id = auth.uid()
        AND cm.role IN ('admin','moderator')
        AND cm.status = 'active'
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM cohort_members cm
      WHERE cm.cohort_id = cohort_channels.cohort_id
        AND cm.user_id = auth.uid()
        AND cm.role IN ('admin','moderator')
        AND cm.status = 'active'
    )
  );

-- Add channel_id to cohort_messages
ALTER TABLE cohort_messages ADD COLUMN channel_id UUID REFERENCES cohort_channels(channel_id) ON DELETE CASCADE;
CREATE INDEX idx_cohort_msgs_channel ON cohort_messages(channel_id, created_at DESC);

-- Forum thread support
ALTER TABLE cohort_messages ADD COLUMN parent_id UUID REFERENCES cohort_messages(message_id);
ALTER TABLE cohort_messages ADD COLUMN reply_count INTEGER DEFAULT 0;

CREATE OR REPLACE FUNCTION update_reply_count() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL THEN
    UPDATE cohort_messages SET reply_count = reply_count + 1 WHERE message_id = NEW.parent_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_reply_count
  AFTER INSERT ON cohort_messages
  FOR EACH ROW WHEN (NEW.parent_id IS NOT NULL)
  EXECUTE FUNCTION update_reply_count();
