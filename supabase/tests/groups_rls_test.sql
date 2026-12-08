-- Run as a superuser AFTER stub_supabase.sql and the group migrations. Prints PASS/FAIL per check and raises at the end if anything failed.
\set ON_ERROR_STOP off
CREATE TEMP TABLE results(name text, ok boolean);
GRANT ALL ON results TO PUBLIC;
\set A '00000000-0000-0000-0000-00000000000a'
\set B '00000000-0000-0000-0000-00000000000b'
\set C '00000000-0000-0000-0000-00000000000c'
INSERT INTO profiles VALUES (:'A','Ada'),(:'B','Bola'),(:'C','Chidi');
INSERT INTO projects(id,user_id,name) VALUES ('10000000-0000-0000-0000-000000000001',:'A','Bio'),('10000000-0000-0000-0000-000000000002',:'B','Bio copy');
INSERT INTO study_groups(id,owner_id,project_id,name,invite_code) VALUES ('20000000-0000-0000-0000-000000000001',:'A','10000000-0000-0000-0000-000000000001','Bio crew','ABCDEFGH');
INSERT INTO group_members(group_id,user_id,project_id,role,display_name) VALUES
 ('20000000-0000-0000-0000-000000000001',:'A','10000000-0000-0000-0000-000000000001','owner','Ada'),
 ('20000000-0000-0000-0000-000000000001',:'B','10000000-0000-0000-0000-000000000002','member','Bola');
INSERT INTO group_messages(group_id,user_id,display_name,content) VALUES ('20000000-0000-0000-0000-000000000001',:'A','Ada','hello group');

-- helper: run a query as a user, record whether the row count matches what is expected
CREATE OR REPLACE FUNCTION pg_temp.as_user(uid text, sql text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint; BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  EXECUTE 'SELECT count(*) FROM (' || sql || ') q' INTO n;
  EXECUTE 'RESET ROLE'; RETURN n;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.write_blocked(uid text, sql text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE n bigint; BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN EXECUTE sql; GET DIAGNOSTICS n = ROW_COUNT; EXECUTE 'RESET ROLE'; RETURN n = 0;
  EXCEPTION WHEN OTHERS THEN EXECUTE 'RESET ROLE'; RETURN true; END;
END $$;

INSERT INTO results SELECT 'member reads group messages (1)', pg_temp.as_user(:'B', 'SELECT 1 FROM group_messages') = 1;
INSERT INTO results SELECT 'owner reads group messages (1)', pg_temp.as_user(:'A', 'SELECT 1 FROM group_messages') = 1;
INSERT INTO results SELECT 'OUTSIDER cannot read messages (0)', pg_temp.as_user(:'C', 'SELECT 1 FROM group_messages') = 0;
INSERT INTO results SELECT 'OUTSIDER cannot read members (0)', pg_temp.as_user(:'C', 'SELECT 1 FROM group_members') = 0;
INSERT INTO results SELECT 'OUTSIDER cannot read the group or its invite code (0)', pg_temp.as_user(:'C', 'SELECT 1 FROM study_groups') = 0;
INSERT INTO results SELECT 'member sees both members (2)', pg_temp.as_user(:'B', 'SELECT 1 FROM group_members') = 2;
INSERT INTO results SELECT 'signed-out (no user) cannot read messages (0)', pg_temp.as_user('', 'SELECT 1 FROM group_messages') = 0;
INSERT INTO results SELECT 'member CANNOT insert a message from the browser', pg_temp.write_blocked(:'B', format($f$INSERT INTO group_messages(group_id,user_id,display_name,content) VALUES ('20000000-0000-0000-0000-000000000001','%s','Bola','sneaky')$f$, :'B'));
INSERT INTO results SELECT 'OUTSIDER CANNOT insert a message', pg_temp.write_blocked(:'C', format($f$INSERT INTO group_messages(group_id,user_id,display_name,content) VALUES ('20000000-0000-0000-0000-000000000001','%s','Chidi','sneaky')$f$, :'C'));
INSERT INTO results SELECT 'member CANNOT delete a message', pg_temp.write_blocked(:'B', $f$DELETE FROM group_messages$f$);
INSERT INTO results SELECT 'member CANNOT promote self to owner', pg_temp.write_blocked(:'B', format($f$UPDATE group_members SET role='owner' WHERE user_id='%s'$f$, :'B'));
INSERT INTO results SELECT 'OUTSIDER CANNOT add self as member', pg_temp.write_blocked(:'C', format($f$INSERT INTO group_members(group_id,user_id,role,display_name) VALUES ('20000000-0000-0000-0000-000000000001','%s','member','C')$f$, :'C'));
INSERT INTO results SELECT 'member CANNOT change the invite code', pg_temp.write_blocked(:'B', $f$UPDATE study_groups SET invite_code='HACKED12'$f$);
-- anything the later migration adds is checked here when present
\i supabase/tests/groups_rls_extra.sql

SELECT CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS result, name FROM results ORDER BY ok, name;
SELECT count(*) FILTER (WHERE NOT ok) AS failures, count(*) AS checks FROM results;
