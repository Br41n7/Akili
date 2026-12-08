# Supabase migrations

Apply in numeric order in the Supabase SQL editor (or `supabase db push`).
Back up the database first. `0001_schema.sql` is **first-run only**; its storage-policy section at the bottom is safe to re-run. Files `0002` onward are written to be re-runnable.
If a migration says `relation "profiles" does not exist`, the base schema has not been applied to that database. On a fresh project, start at `0001_schema.sql` and apply every file in order. On the project the app already uses, apply only the files that have not been run yet.

If the `public` schema was dropped on a live project (accounts still exist, but `profiles`, `projects`, etc. are gone), follow [`../RECOVERY.md`](../RECOVERY.md) instead of guessing.

| File | Purpose |
| --- | --- |
| 0001_schema.sql | Base schema (formerly `supabase-schema.sql`) |
| 0002_adaptive.sql | Learner concepts, evidence, facts, notes |
| 0003_notes.sql | Note titles and updated_at |
| 0004_project_context.sql | Education level and exam context on projects |
| 0005_security_hardening.sql | Storage policy and function privilege fixes |
| 0006_ai_usage_atomic.sql | Atomic daily AI quota function |
| 0007_study_artifacts.sql | Study guides and slide decks (generic table with RLS) |
| 0008_infographic_kind.sql | Adds the infographic kind (run after 0007) |
| 0009_push_reminders.sql | Push subscriptions and reminder settings |
| 0010_study_plans.sql | Study planner (one plan per learner per project) |
| 0011_courses_updated_at.sql | Adds `updated_at` to `courses` and `course_progress`. Run it if saving a course module fails with `record "new" has no field "updated_at"` |
| 0012_plans.sql | Plans, subscriptions and the admin audit log (prices and limits editable in /admin/plans) |
| 0013_feedback.sql | Learner feedback and lesson ratings (read at /admin/feedback) |
| 0014_custom_tutor_style_and_region.sql | Custom tutor style (Pro) and a global default country |
| 0015_figures.sql | Figures from your own materials: table, private `figures` bucket, `max_figures` plan limit |
| 0016_large_uploads.sql | Temporary private bucket for files over 4 MB, plus the `max_file_mb` plan limit |
| 0017_whole_material_courses.sql | Raises the course reading bound (Free 400k, Pro 1M characters) |
| 0018_chat_history.sql | Per-project Ask AI history |
| 0019_study_groups.sql | Study groups: groups, members, messages, copies of the project |
| 0020_group_moderation.sql | Unread markers, push alerts, reports, blocking, live messages |
| 0023_group_voice_and_seen.sql | Voice notes (`group-voice` bucket, audio columns) and the privacy-friendly `group_seen` receipt function. Run after 0019 and 0020 |
| 0024_restore_public_grants.sql | Restores the standard `anon`/`authenticated`/`service_role` table grants after a public-schema rebuild. Run after 0023. Fixes `42501 permission denied for table ...` |

`o.sql` was removed: every statement in it already exists in `0002_adaptive.sql`.
