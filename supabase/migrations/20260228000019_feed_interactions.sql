-- ============================================================
-- Day 16: Feed Interactions
-- post_reactions, post_comments, message_reactions, denormalized counts
-- ============================================================

CREATE TABLE post_reactions (
  post_id    UUID REFERENCES posts(post_id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id),
  emoji      TEXT NOT NULL CHECK (emoji IN ('like', 'fire', 'insightful', 'mindblown')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (post_id, user_id)
);

CREATE INDEX idx_post_reactions_post ON post_reactions(post_id);

ALTER TABLE post_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass post_reactions" ON post_reactions FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Anyone can read reactions" ON post_reactions FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users manage own reactions" ON post_reactions FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Users delete own reactions" ON post_reactions FOR DELETE TO authenticated USING (user_id = auth.uid());

CREATE TABLE post_comments (
  comment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id    UUID REFERENCES posts(post_id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id),
  parent_id  UUID REFERENCES post_comments(comment_id),
  content    TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_post_comments_post ON post_comments(post_id, created_at);
CREATE INDEX idx_post_comments_parent ON post_comments(parent_id) WHERE parent_id IS NOT NULL;

ALTER TABLE post_comments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass post_comments" ON post_comments FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Anyone can read comments" ON post_comments FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users create own comments" ON post_comments FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Users delete own comments" ON post_comments FOR DELETE TO authenticated USING (user_id = auth.uid());

ALTER TABLE posts ADD COLUMN IF NOT EXISTS reaction_count INTEGER DEFAULT 0;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS comment_count  INTEGER DEFAULT 0;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS top_reactions  JSONB DEFAULT '{}';

CREATE OR REPLACE FUNCTION update_post_reaction_counts() RETURNS TRIGGER AS $$
BEGIN
  UPDATE posts SET
    reaction_count = (SELECT COUNT(*) FROM post_reactions WHERE post_id = COALESCE(NEW.post_id, OLD.post_id)),
    top_reactions = (
      SELECT COALESCE(jsonb_object_agg(emoji, cnt), '{}')
      FROM (
        SELECT emoji, COUNT(*) AS cnt
        FROM post_reactions
        WHERE post_id = COALESCE(NEW.post_id, OLD.post_id)
        GROUP BY emoji
      ) sub
    )
  WHERE post_id = COALESCE(NEW.post_id, OLD.post_id);
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_post_reaction_counts
  AFTER INSERT OR UPDATE OR DELETE ON post_reactions
  FOR EACH ROW EXECUTE FUNCTION update_post_reaction_counts();

CREATE OR REPLACE FUNCTION update_post_comment_count() RETURNS TRIGGER AS $$
BEGIN
  UPDATE posts SET comment_count = (
    SELECT COUNT(*) FROM post_comments
    WHERE post_id = COALESCE(NEW.post_id, OLD.post_id)
  ) WHERE post_id = COALESCE(NEW.post_id, OLD.post_id);
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_post_comment_count
  AFTER INSERT OR DELETE ON post_comments
  FOR EACH ROW EXECUTE FUNCTION update_post_comment_count();

CREATE TABLE message_reactions (
  message_id   UUID NOT NULL,
  target_type  TEXT NOT NULL CHECK (target_type IN ('cohort', 'circle')),
  user_id      UUID REFERENCES users(id),
  emoji        TEXT NOT NULL CHECK (emoji IN ('like', 'fire', 'insightful', 'mindblown', 'done')),
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY  (message_id, user_id)
);

CREATE INDEX idx_msg_reactions_message ON message_reactions(message_id);

ALTER TABLE message_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role bypass message_reactions" ON message_reactions FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Anyone can read msg reactions" ON message_reactions FOR SELECT TO authenticated USING (true);
CREATE POLICY "Users manage own msg reactions" ON message_reactions FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Users delete own msg reactions" ON message_reactions FOR DELETE TO authenticated USING (user_id = auth.uid());
