# Recovering a Supabase project after the `public` schema was wiped

Use this when the SQL editor says `relation "profiles" does not exist` (or `group_messages`, etc.) and this query
returns almost nothing:

```sql
select count(*) from information_schema.tables where table_schema = 'public';
```

If `auth.users` still has rows, the **accounts survived**. Supabase keeps `auth` and `storage` in separate schemas, so
sign-in usually still works even after `public` is gone. The app's tables (projects, materials, courses, groups, …) do
not survive a dropped `public` schema.

> Do **not** delete the project. Do **not** re-run `0001_schema.sql` until you have read this page. `0001` is a
> first-run file: it uses plain `CREATE TABLE`, so it fails on a database that already has those tables.

---

## 1. Try a backup first

This is the only way to get the lost rows back.

1. Open the project in the Supabase dashboard.
2. **Project Settings → Billing** — check the plan.
3. **Database → Backups**:
   - **Scheduled backups** (Pro, Team, Enterprise): pick the newest backup taken **before** the schema was wiped and
     click **Restore**. A restore replaces the whole database, so any rows created after that backup are lost.
   - **Point in Time Recovery** (paid add-on, only if it was enabled before): choose a timestamp **before** the
     mistake and restore.
   - **Free plan**: there are no automatic database backups. Skip to step 2.

If the dashboard shows no usable backup, open a support ticket **immediately** (Dashboard → Support) with the project
ref and the approximate time of the wipe, and ask whether an internal backup can be restored. Do this before making
more schema changes. Restoring is time-sensitive.

If a backup is restored, run only the migrations that were created **after** that backup. Do not run `0001` again.

---

## 2. Rebuild the schema when there is no backup

The accounts are still in `auth.users`, but the app rows are gone. Rebuild the tables, then recreate a profile row for
each existing account.

### 2a. Run the schema files in order

The fast path is `supabase/rebuild_all.sql`: it contains `0001` → `0020`, then `0023`, then `0024`, then the profile
backfill, wrapped in one transaction. Paste that whole file into the SQL editor once. It was generated from the files
below and should not be edited by hand; if you add newer migrations, regenerate it or run the files individually.

If you prefer to run them yourself, use the Supabase **SQL Editor** and run these files **one at a time**, in this
exact order, from `supabase/migrations/`:

```text
0001_schema.sql      ← run ONCE, on the empty public schema
0002_adaptive.sql
0003_notes.sql
0004_project_context.sql
0005_security_hardening.sql
0006_ai_usage_atomic.sql
0007_study_artifacts.sql
0008_infographic_kind.sql
0009_push_reminders.sql
0010_study_plans.sql
0011_courses_updated_at.sql
0012_plans.sql
0013_feedback.sql
0014_custom_tutor_style_and_region.sql
0015_figures.sql
0016_large_uploads.sql
0017_whole_material_courses.sql
0018_chat_history.sql
0019_study_groups.sql
0020_group_moderation.sql
0023_group_voice_and_seen.sql
0024_restore_public_grants.sql
```

Notes:

- `rebuild_all.sql` also runs the profile backfill at the end, so you do not need to run `backfill_profiles.sql`
  separately.
- Ignore the `storage` policy errors if they say a policy already exists; the storage-policy block in `0001` is now
  written to drop-then-create, so it is safe to re-run.
- There is no `0021` or `0022` file in this repository.
- If signed-in requests fail with `42501 permission denied for table ...`, the rebuild left the tables without the
  standard Supabase grants. Run `0024_restore_public_grants.sql`; it restores them without bypassing RLS.
- **Do not use `supabase db push` for this repair.** The `supabase_migrations.schema_migrations` history table may have
  survived and will make the CLI skip files whose tables no longer exist. Run the SQL manually.
- If a file fails, stop and read the error. Do not keep going, and do not re-run `0001`.

### 2b. Recreate profiles for the existing accounts

After the schema is back, run `supabase/backfill_profiles.sql` once. It reads the 23 existing accounts from
`auth.users` and inserts the matching `profiles` rows. It is safe to run more than once (it skips existing rows).

Then fix any special roles by hand. The backfill makes everyone a student:

```sql
-- your own admin account
update public.profiles set role = 'admin' where email = 'you@example.com';

-- a vendor account, if you had one
update public.profiles set role = 'vendor' where email = 'vendor@example.com';
```

### 2c. Check it worked

```sql
select count(*) from public.profiles;          -- should equal the number of auth users (23)
select count(*) from public.plans;             -- should be 2 (Free and Pro)
select to_regclass('public.group_messages');   -- should NOT be null
```

Sign in to the app with an existing account and confirm the dashboard loads.

---

## What cannot be recovered without a backup

- Projects, uploaded-material rows, generated courses, quizzes, flashcards, notes, study plans and chat history.
- Study-group messages, membership and reports.
- Marketplace rows: question banks, questions, purchases, reviews, payouts, vendor earnings.
- Subscriptions/Pro grants, AI usage counters, push subscriptions, feedback.

Uploaded **files** may still exist in Storage (`storage.objects`) because Storage lives in a different schema. The
database rows that linked them to projects are gone, so the app cannot show them. Download anything important from
Storage before changing buckets.

`fee_rules` is not part of this repository's schema. Leave it alone unless you know it is junk; it does not conflict
with these migrations.

---

## If you are not sure which project you are in

Compare the project ref in the dashboard URL with `NEXT_PUBLIC_SUPABASE_URL` in the app's production environment
(Vercel → Settings → Environment Variables). The ref is the part before `.supabase.co`. Running schema files in the
wrong project is how this usually happens.
