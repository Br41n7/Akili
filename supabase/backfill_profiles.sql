-- Recovery helper, not a migration.
--
-- Run this ONCE after rebuilding the schema on a project whose public schema was wiped but whose auth.users rows
-- survived. It creates the missing profiles rows from the accounts that still exist, using the same defaults as the
-- handle_new_user() trigger in 0001_schema.sql.
--
-- Safe to run more than once: existing profile ids are skipped.

INSERT INTO public.profiles (id, full_name, email, role, created_at)
SELECT
  u.id,
  COALESCE(
    NULLIF(u.raw_user_meta_data->>'full_name', ''),
    NULLIF(split_part(COALESCE(u.email, ''), '@', 1), ''),
    'Student'
  ),
  COALESCE(u.email, ''),
  'student',
  COALESCE(u.created_at, NOW())
FROM auth.users AS u
ON CONFLICT (id) DO NOTHING;

-- Optional checks:
-- SELECT count(*) AS auth_users FROM auth.users;
-- SELECT count(*) AS profiles  FROM public.profiles;
-- SELECT id, full_name, email, role FROM public.profiles ORDER BY created_at;
