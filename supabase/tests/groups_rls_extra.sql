-- Checks for migrations 0020 and 0023 (included by groups_rls_test.sql). A = owner, B = member, C = outsider.
INSERT INTO group_messages(id,group_id,user_id,display_name,content) VALUES ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',:'B','Bola','rude words');
INSERT INTO group_reports(group_id,message_id,reporter_id,reported_user_id,reported_name,snapshot,reason) VALUES ('20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',:'A',:'B','Bola','rude words','abuse');
INSERT INTO group_bans(group_id,user_id,display_name) VALUES ('20000000-0000-0000-0000-000000000001',:'C','Chidi');
INSERT INTO group_reads(group_id,user_id,thread) VALUES ('20000000-0000-0000-0000-000000000001',:'A',''),('20000000-0000-0000-0000-000000000001',:'B','');
INSERT INTO group_notify(group_id,user_id,muted) VALUES ('20000000-0000-0000-0000-000000000001',:'B',true);

INSERT INTO results SELECT 'owner reads reports (1)', pg_temp.as_user(:'A', 'SELECT 1 FROM group_reports') = 1;
INSERT INTO results SELECT 'plain MEMBER cannot read reports (0)', pg_temp.as_user(:'B', 'SELECT 1 FROM group_reports') = 0;
INSERT INTO results SELECT 'OUTSIDER cannot read reports (0)', pg_temp.as_user(:'C', 'SELECT 1 FROM group_reports') = 0;
INSERT INTO results SELECT 'owner reads the block list (1)', pg_temp.as_user(:'A', 'SELECT 1 FROM group_bans') = 1;
INSERT INTO results SELECT 'plain MEMBER cannot read the block list (0)', pg_temp.as_user(:'B', 'SELECT 1 FROM group_bans') = 0;
INSERT INTO results SELECT 'blocked person cannot read the block list (0)', pg_temp.as_user(:'C', 'SELECT 1 FROM group_bans') = 0;
INSERT INTO results SELECT 'member sees only their OWN read marker (1)', pg_temp.as_user(:'B', 'SELECT 1 FROM group_reads') = 1;
INSERT INTO results SELECT 'outsider sees no read markers (0)', pg_temp.as_user(:'C', 'SELECT 1 FROM group_reads') = 0;
INSERT INTO results SELECT 'member sees only their OWN alert settings (1)', pg_temp.as_user(:'B', 'SELECT 1 FROM group_notify') = 1;
INSERT INTO results SELECT 'member CANNOT file a report from the browser', pg_temp.write_blocked(:'B', format($f$INSERT INTO group_reports(group_id,reporter_id,reported_user_id,snapshot) VALUES ('20000000-0000-0000-0000-000000000001','%s','%s','x')$f$, :'B', :'A'));
INSERT INTO results SELECT 'owner CANNOT edit reports from the browser', pg_temp.write_blocked(:'A', $f$UPDATE group_reports SET status='resolved'$f$);
INSERT INTO results SELECT 'member CANNOT ban someone from the browser', pg_temp.write_blocked(:'B', format($f$INSERT INTO group_bans(group_id,user_id) VALUES ('20000000-0000-0000-0000-000000000001','%s')$f$, :'A'));
INSERT INTO results SELECT 'member CANNOT write a read marker from the browser', pg_temp.write_blocked(:'B', $f$UPDATE group_reads SET last_read_at = now()$f$);
INSERT INTO results SELECT 'group_messages is in the realtime publication', EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND tablename='group_messages');

-- ── 0023: voice columns and seen receipts ───────────────────────────────────
INSERT INTO results SELECT 'migration 0023 adds the voice columns',
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='group_messages' AND column_name='audio_path');
INSERT INTO results SELECT 'migration 0023 records the message kind',
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='group_messages' AND column_name='kind');

CREATE OR REPLACE FUNCTION pg_temp.value_as_user(uid text, sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text; BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    EXECUTE sql INTO v;
  EXCEPTION WHEN OTHERS THEN
    v := 'ERROR: ' || SQLERRM;
  END;
  EXECUTE 'RESET ROLE'; RETURN v;
END $$;

UPDATE group_reads SET last_read_at = '2026-12-01T10:00:00Z' WHERE user_id = :'A';
UPDATE group_reads SET last_read_at = '2026-12-01T12:00:00Z' WHERE user_id = :'B';

-- Seen receipts show only the OTHER members' cursors, and only to a member. group_reads itself stays owner-only.
INSERT INTO results SELECT 'seen receipts: member gets exactly the other member''s cursor (1)',
  pg_temp.value_as_user(:'B', $f$SELECT (jsonb_array_length(group_seen('20000000-0000-0000-0000-000000000001','')) = 1)::text$f$) = 'true';
INSERT INTO results SELECT 'seen receipts: a member never receives their own cursor',
  pg_temp.value_as_user(:'B', $f$SELECT (group_seen('20000000-0000-0000-0000-000000000001','') @> jsonb_build_array(to_jsonb('2026-12-01T12:00:00Z'::timestamptz)))::text$f$) = 'false';
INSERT INTO results SELECT 'seen receipts: the owner receives the member''s cursor',
  pg_temp.value_as_user(:'A', $f$SELECT (group_seen('20000000-0000-0000-0000-000000000001','') @> jsonb_build_array(to_jsonb('2026-12-01T12:00:00Z'::timestamptz)))::text$f$) = 'true';
INSERT INTO results SELECT 'seen receipts: OUTSIDER gets an empty list',
  pg_temp.value_as_user(:'C', $f$SELECT (group_seen('20000000-0000-0000-0000-000000000001','') = '[]'::jsonb)::text$f$) = 'true';
INSERT INTO results SELECT 'seen receipts: signed-out gets an empty list',
  pg_temp.value_as_user('', $f$SELECT (group_seen('20000000-0000-0000-0000-000000000001','') = '[]'::jsonb)::text$f$) = 'true';
INSERT INTO results SELECT 'seen receipts: another thread has no cursors',
  pg_temp.value_as_user(:'B', $f$SELECT (group_seen('20000000-0000-0000-0000-000000000001','m1-l1') = '[]'::jsonb)::text$f$) = 'true';
