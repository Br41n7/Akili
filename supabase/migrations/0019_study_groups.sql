-- 0019: Study groups. A learner starts a group from one of their projects and invites classmates with a code.
-- Joining gives each classmate their OWN COPY of the project (materials and course), so quizzes, flashcards and progress stay private.
-- The group adds a members list and a discussion (general, and under each lesson). Safe to run more than once. Run after 0018.

-- The base schema creates the tables this file references. Fail with a useful message on an empty database.
DO $$ BEGIN
  IF to_regclass('public.profiles') IS NULL OR to_regclass('public.projects') IS NULL THEN
    RAISE EXCEPTION 'profiles/projects are missing. Run 0001_schema.sql and the earlier migrations before 0019_study_groups.sql.';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS study_groups (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  project_id   UUID NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  name         TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
  invite_code  TEXT NOT NULL UNIQUE,
  invites_open BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id     UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  project_id   UUID REFERENCES projects(id) ON DELETE SET NULL,   -- this member's own copy
  role         TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  display_name TEXT NOT NULL DEFAULT 'Student',                   -- first name only; nothing else about a member is shown to the group
  joined_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS group_messages (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id     UUID NOT NULL REFERENCES study_groups(id) ON DELETE CASCADE,
  lesson_id    TEXT,                                              -- NULL = general discussion
  user_id      UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT 'Student',
  content      TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 2000),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS group_messages_idx ON group_messages (group_id, lesson_id, created_at DESC);
CREATE INDEX IF NOT EXISTS group_members_user_idx ON group_members (user_id);

ALTER TABLE projects ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES study_groups(id) ON DELETE SET NULL;

-- Membership test used by the read rules. SECURITY DEFINER so the rules do not call themselves.
CREATE OR REPLACE FUNCTION is_group_member(gid UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM group_members WHERE group_id = gid AND user_id = auth.uid())
$$;

ALTER TABLE study_groups   ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_members  ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_messages ENABLE ROW LEVEL SECURITY;

-- Members can READ their group. Every write goes through the server (service role), which checks membership, limits and message size.
DROP POLICY IF EXISTS "study_groups_read"   ON study_groups;
DROP POLICY IF EXISTS "group_members_read"  ON group_members;
DROP POLICY IF EXISTS "group_messages_read" ON group_messages;
CREATE POLICY "study_groups_read"   ON study_groups   FOR SELECT USING (is_group_member(id));
CREATE POLICY "group_members_read"  ON group_members  FOR SELECT USING (is_group_member(group_id));
CREATE POLICY "group_messages_read" ON group_messages FOR SELECT USING (is_group_member(group_id));
