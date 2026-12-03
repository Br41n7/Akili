# Study groups (phase 4y) and the rename to Edvance

## Rename
"Akili" is now **Edvance** everywhere a learner or admin sees it: page titles, the PWA manifest, the wordmark, AI tutor prompts, emails/toasts, all docs, and the package name. **Not renamed on purpose** so nothing breaks on your live deployment: environment variables (`NEXT_PUBLIC_AKILI_*`, `AKILI_FIGURES`), database tables and columns (`imported_to_akili`), the storage bucket `akili-documents`, browser storage keys (`akili_lang`, …), CSS class `prose-akili`, and the migration files (historical). `lib/push.ts` still falls back to `mailto:support@akili.app` for web-push if `VAPID_SUBJECT` is not set: set `VAPID_SUBJECT` to a real address you own. The PWA icons are letterless marks and were not changed. The old zip names and `MERGE_NOTES.md` still say Akili.

## What study groups do
1. **Start a group** from any project (new **Study group** tab, under "Get help" on Home). You get an invite code and link.
2. **Classmates join** with the code (`/join/CODE`, or "Have a study group code?" on the Projects page). They are asked to sign in first and return to the invite.
3. **Each classmate gets their own copy** of the project: materials and course. Their quizzes, flashcards, progress, Ask AI history and daily AI allowance are theirs alone. They can add their own materials to their copy.
4. **Members list** (first names only), **group discussion**, and **"Discuss with your group" under every lesson** (hidden for projects with no group). Messages refresh every 8 seconds while the page is open.
5. **Owner controls:** close or open invites, replace the code (the old one stops working), rename, remove a member, delete any message, end the group.
6. **Members:** "Get the latest from the owner" adds the owner's new materials and replaces the course with the owner's current one (progress is kept, nothing of theirs is deleted); leave the group any time. Leaving or being removed keeps your copy.

## Why copies, not live sharing
Every screen in the app reads materials and courses by the signed-in user's id. Opening the owner's rows to classmates would have meant changing about 20 queries and the quota and plan checks that depend on them, with a real risk of exposing or breaking data. Copying on join keeps all of that unchanged and keeps private things private. The cost is that copies drift until a member taps "Get the latest", and each copy uses database space and one project slot of the classmate's plan.

## Safety and limits
- Migration `0019_study_groups.sql` (run it): three tables. Row security lets **members read** their group, member list and messages; **nothing can be written from the browser**. Every write goes through `/api/groups/*`, which checks membership and ownership.
- Limits: 30 members per group, 5 groups per owner, messages 1 to 2,000 characters, 15 messages per minute per person, project limit of the joiner's plan enforced at join (a failed copy is rolled back).
- Members see only each other's **first name**. Nothing else about a member is exposed. There is no private chat, no file upload in chat, and no moderation queue: the owner deletes messages by hand. If strangers can get a code, they can read the discussion, so close invites when the group is full.
- Switch off everywhere with `NEXT_PUBLIC_EDVANCE_GROUPS=false` (needs a rebuild).

## Not built / not verified
- **No real-time**: polling every 8 s, not live push. No unread badges or notifications.
- Not looked at in a real browser or phone, and not run against a real Supabase: the row-security rules (`is_group_member`) are checked by reading the SQL in a test, not by a database. **Test with two real accounts before sharing.** Check specifically that a non-member cannot read `group_messages`.
- Joining 30 people copies the owner's materials 30 times; a very large book multiplies storage.
- The group screens are English only; only the tab name and one-line description are translated (French, Spanish, Portuguese and Vietnamese by me, not reviewed by native speakers).
- A group has one shared project. No group leaderboard, shared flashcard decks, or shared quiz results (deliberately: progress stays private).
- Deleting an account removes its group rows, but a member's copy of someone else's project is theirs and stays.
