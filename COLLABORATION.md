# Study groups (phases 4y and 4z) and the rename to Edvance

## Rename
"Akili" is now **Edvance** everywhere a learner or admin sees it: page titles, the PWA manifest, the wordmark, AI tutor prompts, emails/toasts, all docs, and the package name. **Not renamed on purpose** so nothing breaks on your live deployment: environment variables (`NEXT_PUBLIC_AKILI_*`, `AKILI_FIGURES`), database tables and columns (`imported_to_akili`), the storage bucket `akili-documents`, browser storage keys (`akili_lang`, …), CSS class `prose-akili`, and the migration files (historical). `lib/push.ts` still falls back to `mailto:support@akili.app` for web-push if `VAPID_SUBJECT` is not set: set `VAPID_SUBJECT` to a real address you own. The PWA icons are letterless marks and were not changed. The old zip names and `MERGE_NOTES.md` still say Akili.

## What study groups do
1. **Start a group** from any project (new **Study group** tab, under "Get help" on Home). You get an invite code and link.
2. **Classmates join** with the code (`/join/CODE`, or "Have a study group code?" on the Projects page). They are asked to sign in first and return to the invite.
3. **Each classmate gets their own copy** of the project: materials and course. Their quizzes, flashcards, progress, Ask AI history and daily AI allowance are theirs alone. They can add their own materials to their copy.
4. **Members list** (first names only), **group discussion**, and **"Discuss with your group" under every lesson** (hidden for projects with no group). New messages arrive live (see 4z below); if live delivery is not connected, the thread refreshes every 8 seconds.
5. **Owner controls:** close or open invites, replace the code (the old one stops working), rename, remove a member, delete any message, end the group.
6. **Members:** "Get the latest from the owner" adds the owner's new materials and replaces the course with the owner's current one (progress is kept, nothing of theirs is deleted); leave the group any time. Leaving or being removed keeps your copy.

## Why copies, not live sharing
Every screen in the app reads materials and courses by the signed-in user's id. Opening the owner's rows to classmates would have meant changing about 20 queries and the quota and plan checks that depend on them, with a real risk of exposing or breaking data. Copying on join keeps all of that unchanged and keeps private things private. The cost is that copies drift until a member taps "Get the latest", and each copy uses database space and one project slot of the classmate's plan.

## Safety and limits
- Migration `0019_study_groups.sql` (run it): three tables. Row security lets **members read** their group, member list and messages; **nothing can be written from the browser**. Every write goes through `/api/groups/*`, which checks membership and ownership.
- Limits: 30 members per group, 5 groups per owner, messages 1 to 2,000 characters, 15 messages per minute per person, project limit of the joiner's plan enforced at join (a failed copy is rolled back).
- Members see only each other's **first name**. Nothing else about a member is exposed. There is no private chat and no file upload in chat. Moderation is in 4z below. If strangers can get a code, they can read the discussion, so close invites when the group is full.
- Switch off everywhere with `NEXT_PUBLIC_EDVANCE_GROUPS=false` (needs a rebuild).

## 4z: finishing the group (unread, alerts, moderation, live messages)

**Run `supabase/migrations/0020_group_moderation.sql` after 0019.** It is safe to run twice. It adds four tables and puts `group_messages` on the realtime publication (skipped quietly if your database has none).

### Unread badge
A red count on **Study group** wherever the section appears: the tablet tab row, the desktop sidebar, the "More" sheet, the "More" button on the phone bar (when the section lives under More), and its Home tile. Under each lesson, **Discuss with your group** shows that lesson's own count. A thread counts only other people's messages newer than your read marker; history from before you joined is never "unread". Opening a thread (page visible) marks it read after about a second. The registry in `lib/features.ts` is unchanged: badges are a per-section count map in the project page (`badges`), so any section can get one without touching the layout.

### Alerts (push)
When someone posts, other members who **already turned on notifications in Settings** get a push. Rules (all in `lib/groups.ts`, tested): never the sender, never someone who muted the group (**Alerts on / muted** button above the discussion), at most one alert per person per group every 10 minutes, nobody who read that thread in the last 2 minutes. The alert names the group and the sender and **never includes the message text** (it would show on a locked screen). Tapping it opens that member's own copy on the Study group tab (or Course for a lesson message). It reuses the VAPID keys and device list from `PUSH_REMINDERS.md`; with no keys set, nothing is sent and posting still works. Sending runs after the reply is returned (`after()` from Next 15) so posting is not slower.

### Moderation
- **Report** (flag icon) on any classmate's message: pick Spam, Rude or abusive, Not about studying, or Something else. One report per message per person; at most 10 per hour. The text is copied into the report so the owner can still judge it if the author deletes it.
- The **owner** sees "Reported messages" on the Study group tab and can **Dismiss**, **Delete message** (resolves every report on that message), or **Remove and block**.
- **Remove and block** also works straight from the members list. Blocking removes the person (they keep their own copy of the project), deletes **their messages in this group**, and makes the invite code answer them exactly like a wrong code, so nobody learns they were blocked. The owner can **Unblock** from "Blocked people"; that only lets them use the code again, they must join again.
- The owner's own messages cannot be reported (nobody here could review them); the app says so and points to Send feedback.
- The owner reads reports and the block list straight from the database; row security shows them to nobody else.

### Live messages
`lib/group-live.ts` subscribes to Supabase Realtime for new rows in `group_messages` for that group. Realtime applies the table's read rule, so a non-member never receives a row. While connected, the thread polls every 30 s (only to catch deletions and anything missed); otherwise every 8 s. If Realtime is off, blocked, or the browser is old, nothing breaks: it polls. Deletions are **not** pushed live on purpose (Realtime cannot filter delete events by group), so a deleted message disappears from others' screens within about 30 s.

### Fixed in 4z
In 4y the lesson discussion decided "owner" by asking whether the project belonged to the viewer. Every classmate owns their own **copy**, so every member was shown the owner-only "delete any message" button under lessons. The server refused those deletes (403), so no one could delete anything they should not, but the buttons were wrong. It now asks the group who owns it. A test covers it.

## How the database rules were checked (new in 4z)
`scripts/verify-groups-rls.sh` starts a throwaway local Postgres, loads a small stand-in for Supabase's `auth.uid()` and roles (`supabase/tests/stub_supabase.sql`), applies 0019 and 0020 **twice**, and runs 27 checks as three different users (owner, member, outsider) plus a signed-out caller (`supabase/tests/groups_rls_test.sql`, `groups_rls_extra.sql`). All 27 passed in the build sandbox (Postgres 16): outsiders and signed-out callers read nothing; members read only their group; **no one can write from the browser**; only the owner reads reports and blocks; people see only their own read markers and alert settings. The test fails when a rule is deliberately broken (checked). Run it yourself: `PGBIN=/usr/lib/postgresql/16/bin scripts/verify-groups-rls.sh` as a non-root user.

## Not built / not verified
- **Not run on a real Supabase project, in a real browser or on a phone.** The Postgres check above uses a stand-in for Supabase, not Supabase itself. **Still test with two real accounts before sharing.**
- **Realtime delivery is untested end to end.** The code is tested against a mock channel. Whether your project delivers the events (the publication, Realtime enabled on the project, the browser session reaching it) is unproven until you try it: open a group in two browsers and post from one.
- **Push alerts are untested on a real device.** The logic and sending path are tested with a mocked sender. Real delivery needs your VAPID keys, HTTPS and a subscribed device; iPhone needs the app on the Home Screen. Use Settings "Send a test" first.
- `after()` is the Next 15 way to run work after the reply; tests run the alert inline, so its real behaviour on Vercel is unverified.
- Owners see new reports when they open the tab; there is no live report count or alert for owners.
- Group screens are still English only (only the tab name and one-line description are translated, by me, not reviewed by native speakers). Not part of this phase.
- No admin queue: a report about the **owner** has nowhere to go inside the group. There is no rate limit on blocking and no appeal screen.
- A group has one shared project. No leaderboard or shared decks (deliberately: progress stays private).
- Joining 30 people copies the owner's materials 30 times; a very large book multiplies storage. Copies still drift until a member taps "Get the latest".
- Deleting an account removes its group rows, but a member's copy of someone else's project is theirs and stays.
