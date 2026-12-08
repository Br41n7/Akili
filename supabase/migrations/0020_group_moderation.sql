-- 0020: study groups, part 2. Unread tracking, optional push alerts, reports and blocking, and live (real-time) messages.
-- Safe to run more than once. Run after 0019. As in 0019, the browser may only READ; every write goes through /api/groups/*.

-- This file extends the tables 0019 creates.
DO $$ BEGIN
  IF to_regclass('public.group_messages') IS NULL THEN
    RAISE EXCEPTION 'group_messages is missing. Run 0019_study_groups.sql before 0020_group_moderation.sql.';
  END IF;
END $$;

-- What each member has read, per thread ('' = the general discussion, otherwise the lesson id). Drives the unread badge.
CREATE TABLE IF NOT EXISTS group_reads (
  group_id     UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  thread       TEXT NOT NULL DEFAULT '',
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, user_id, thread)
);

-- Per-member alert settings: muted, and when the last push alert went out (at most one every few minutes per group).
CREATE TABLE IF NOT EXISTS group_notify (
  group_id       UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  user_id        UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  muted          BOOLEAN NOT NULL DEFAULT FALSE,
  last_pushed_at TIMESTAMPTZ,
  PRIMARY KEY (group_id, user_id)
);

-- A member's report about a message. The text is copied so the owner can still judge it after the author deletes it.
CREATE TABLE IF NOT EXISTS group_reports (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id         UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  message_id       UUID REFERENCES group_messages(id) ON DELETE SET NULL,
  reporter_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reported_user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reported_name    TEXT NOT NULL DEFAULT 'Student',
  snapshot         TEXT NOT NULL CHECK (char_length(snapshot) BETWEEN 1 AND 2000),
  reason           TEXT NOT NULL DEFAULT 'other' CHECK (reason IN ('spam', 'abuse', 'off_topic', 'other')),
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (message_id, reporter_id)
);
CREATE INDEX IF NOT EXISTS group_reports_open_idx ON group_reports (group_id, status, created_at DESC);

-- People the owner removed AND blocked: the invite code does not work for them.
CREATE TABLE IF NOT EXISTS group_bans (
  group_id     UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT 'Student',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, user_id)
);

CREATE OR REPLACE FUNCTION is_group_owner(gid UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM study_groups WHERE id = gid AND owner_id = auth.uid())
$$;

ALTER TABLE group_reads   ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_notify  ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_bans    ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group_reads_own"    ON group_reads;
DROP POLICY IF EXISTS "group_notify_own"   ON group_notify;
DROP POLICY IF EXISTS "group_reports_owner" ON group_reports;
DROP POLICY IF EXISTS "group_bans_owner"   ON group_bans;
CREATE POLICY "group_reads_own"     ON group_reads   FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "group_notify_own"    ON group_notify  FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "group_reports_owner" ON group_reports FOR SELECT USING (is_group_owner(group_id));
CREATE POLICY "group_bans_owner"    ON group_bans    FOR SELECT USING (is_group_owner(group_id));

-- Live messages. Supabase Realtime only sends a row to someone the read rule on group_messages allows (members of that group).
-- Skipped quietly on a database that has no realtime publication.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE group_messages;
    EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;
