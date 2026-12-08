-- 0023: study groups, part 3. Seen receipts (read cursors) and voice notes.
-- Safe to run more than once. Run after 0019, 0020 and 0022.
-- As in 0019/0020, the browser may only READ group rows; every write still goes through /api/groups/*.

-- These columns extend the table created by 0019. Fail with a useful message (instead of "relation does not
-- exist") if the group migrations have not been applied to THIS database yet.
DO $$ BEGIN
  IF to_regclass('public.group_messages') IS NULL THEN
    RAISE EXCEPTION 'group_messages is missing. Run 0019_study_groups.sql, then 0020_group_moderation.sql, then this file.';
  END IF;
END $$;

-- ── Voice notes ─────────────────────────────────────────────────────────────
-- A message is either text (the original kind) or a recorded voice note. For a voice note the audio lives in the
-- private group-voice bucket and content holds a short label ("Voice note") so existing reports/snapshots stay valid.
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'text';
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS audio_path TEXT;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS audio_duration_ms INTEGER;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS audio_mime TEXT;
ALTER TABLE public.group_messages ADD COLUMN IF NOT EXISTS audio_size INTEGER;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'group_messages_kind_check' AND conrelid = 'public.group_messages'::regclass) THEN
    ALTER TABLE public.group_messages ADD CONSTRAINT group_messages_kind_check CHECK (kind IN ('text', 'voice'));
  END IF;
END $$;

-- The bucket is private: the server uploads with the service role and hands the browser a short-lived signed URL.
-- Skipped quietly on a plain Postgres used by the row-security check (there is no storage schema there).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit)
    VALUES ('group-voice', 'group-voice', FALSE, 3145728)
    ON CONFLICT (id) DO UPDATE SET public = FALSE, file_size_limit = EXCLUDED.file_size_limit;
  END IF;
END $$;

-- ── Seen receipts ───────────────────────────────────────────────────────────
-- "Seen by N" without exposing anyone's identity or raw read rows to the browser. The function returns only the
-- read markers of OTHER current members in one thread, and only to a member of that group. group_reads keeps its
-- existing owner-only row rule, so the database still cannot be used to watch an individual.
CREATE OR REPLACE FUNCTION group_seen(gid UUID, thread_id TEXT DEFAULT '')
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(r.last_read_at ORDER BY r.last_read_at), '[]'::jsonb)
  FROM group_reads r
  JOIN group_members gm ON gm.group_id = r.group_id AND gm.user_id = r.user_id
  WHERE r.group_id = gid
    AND r.thread = COALESCE(thread_id, '')
    AND r.user_id <> auth.uid()
    AND is_group_member(gid)
$$;

REVOKE ALL ON FUNCTION group_seen(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION group_seen(UUID, TEXT) TO authenticated;
