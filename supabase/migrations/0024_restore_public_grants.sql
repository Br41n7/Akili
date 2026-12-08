-- 0024: Restore the standard table privileges for the app's public tables.
--
-- Supabase normally grants anon/authenticated SELECT, INSERT, UPDATE and DELETE on tables in `public`, with RLS
-- deciding which rows are visible. A rebuild done after the public schema was dropped can leave the tables with no
-- grants for those roles, so browser and server requests fail with:
--   42501 permission denied for table <name>
--
-- This file is safe to run more than once. It deliberately skips `fee_rules`, which is not part of this app.
-- RLS remains enabled on every app table, so these grants do not bypass the row policies.

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename <> 'fee_rules'
  LOOP
    EXECUTE format(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO anon, authenticated',
      t.tablename
    );
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t.tablename);
  END LOOP;
END $$;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;

-- Future tables created by this role inherit the same privileges.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO anon, authenticated, service_role;
