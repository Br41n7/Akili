/** Study groups: pure helpers shared by the routes and the screens. No network, no React. */
export const MAX_MEMBERS = 30;
export const MAX_GROUPS_PER_OWNER = 5;
export const MAX_MESSAGE = 2000;
export const MESSAGES_PER_MINUTE = 15;
export const groupsEnabled = (env: Record<string, string | undefined> = process.env) => env.NEXT_PUBLIC_EDVANCE_GROUPS !== 'false';

// No 0/O/1/I/L: codes are read aloud and typed on phones.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;
/** Uniform random integer below n using the Web Crypto API (works in the browser and on the server; no modulo bias). */
function secureInt(n: number): number {
  const limit = Math.floor(0x100000000 / n) * n; const buf = new Uint32Array(1);
  do { globalThis.crypto.getRandomValues(buf); } while (buf[0] >= limit);
  return buf[0] % n;
}
export function makeInviteCode(pick: (n: number) => number = secureInt): string {
  let s = ''; for (let i = 0; i < CODE_LENGTH; i++) s += ALPHABET[pick(ALPHABET.length)]; return s;
}
export const normaliseCode = (raw: unknown): string => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const validCode = (code: string) => code.length === CODE_LENGTH && [...code].every(c => ALPHABET.includes(c));

export function cleanGroupName(raw: unknown): string | null {
  const s = String(raw ?? '').replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length >= 2 && s.length <= 60 ? s : null;
}
export function cleanMessage(raw: unknown): string | null {
  const s = String(raw ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return s.length >= 1 && s.length <= MAX_MESSAGE ? s : null;
}
/** Only the first name is shown to the group. */
export function firstName(fullName: unknown): string {
  const t = String(fullName ?? '').replace(/[<>\u0000-\u001f]/g, '').trim().split(/\s+/)[0] || '';
  return t.slice(0, 20) || 'Student';
}
export const joinLink = (origin: string, code: string) => `${origin.replace(/\/$/, '')}/join/${code}`;

/** The project columns a classmate's copy carries. Never ids, owner, source bank or timestamps. */
export const PROJECT_COPY_COLUMNS = ['name', 'description', 'subject', 'exam_type', 'education_level', 'exam_board', 'class_level', 'institution', 'department', 'course_code', 'study_year', 'study_goal'] as const;
export function copyProjectRow(src: Record<string, any>, userId: string, groupId: string) {
  const row: Record<string, any> = { user_id: userId, group_id: groupId, source: 'manual' };
  for (const c of PROJECT_COPY_COLUMNS) if (src[c] !== undefined) row[c] = src[c];
  return row;
}
export const DOC_COPY_COLUMNS = ['name', 'content', 'chunks', 'source_type'] as const;
export function copyDocRow(src: Record<string, any>, userId: string, projectId: string) {
  const row: Record<string, any> = { user_id: userId, project_id: projectId };
  for (const c of DOC_COPY_COLUMNS) row[c] = src[c] ?? null;
  return row;
}
export function copyCourseRow(src: Record<string, any>, userId: string, projectId: string) {
  return { user_id: userId, project_id: projectId, title: src.title, description: src.description ?? null, subject: src.subject ?? null, exam_type: src.exam_type ?? null,
    modules: src.modules ?? [], topic_frequency: src.topic_frequency ?? [], predicted_topics: src.predicted_topics ?? [] };
}
/** Which of the owner's documents a classmate does not have yet (matched by name, ignoring case). */
export function docsToAdd<T extends { name: string }>(ownerDocs: T[], memberDocs: { name: string }[]): T[] {
  const have = new Set(memberDocs.map(d => d.name.trim().toLowerCase()));
  return ownerDocs.filter(d => !have.has(d.name.trim().toLowerCase()));
}

// ---- Part 2: moderation, unread and alerts ----
export const REPORT_REASONS = ['spam', 'abuse', 'off_topic', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_LABELS: Record<ReportReason, string> = { spam: 'Spam', abuse: 'Rude or abusive', off_topic: 'Not about studying', other: 'Something else' };
export const REPORTS_PER_HOUR = 10;
export const cleanReason = (raw: unknown): ReportReason => (REPORT_REASONS as readonly string[]).includes(String(raw)) ? (raw as ReportReason) : 'other';

/** At most one push alert per person per group in this window, and none to someone who just read the thread. */
export const PUSH_GAP_MS = 10 * 60_000;
export const ACTIVE_WINDOW_MS = 2 * 60_000;
export const THREAD_GENERAL = '';
export const threadOf = (lessonId: string | null | undefined) => lessonId || THREAD_GENERAL;

export interface UnreadMessage { user_id: string; lesson_id?: string | null; created_at: string }
export interface Unread { general: number; lessons: Record<string, number>; total: number }
/**
 * Unread counts from the messages other people wrote. A thread counts only messages newer than its read marker;
 * with no marker yet, only messages newer than the day the person joined (so history is never "unread").
 */
export function tallyUnread(messages: UnreadMessage[], reads: { thread: string; last_read_at: string }[], joinedAt: string, me: string): Unread {
  const marks = new Map(reads.map(r => [r.thread, r.last_read_at]));
  const out: Unread = { general: 0, lessons: {}, total: 0 };
  for (const m of messages) {
    if (m.user_id === me) continue;
    const thread = threadOf(m.lesson_id);
    const since = marks.get(thread) ?? joinedAt;
    // Compare as times: the database and the browser write the same instant in different text formats.
    if (!(Date.parse(m.created_at) > Date.parse(since))) continue;
    if (thread === THREAD_GENERAL) out.general++; else out.lessons[thread] = (out.lessons[thread] ?? 0) + 1;
    out.total++;
  }
  return out;
}

/** Who gets a push for a new message. Pure so it can be tested without a database. */
export function pushRecipients(
  members: { user_id: string; project_id: string | null }[], sender: string,
  prefs: { user_id: string; muted: boolean; last_pushed_at: string | null }[],
  reads: { user_id: string; last_read_at: string }[], now = Date.now(),
): { user_id: string; project_id: string | null }[] {
  const pref = new Map(prefs.map(p => [p.user_id, p])); const read = new Map(reads.map(r => [r.user_id, r.last_read_at]));
  return members.filter(m => {
    if (m.user_id === sender) return false;
    const p = pref.get(m.user_id);
    if (p?.muted) return false;
    if (p?.last_pushed_at && now - Date.parse(p.last_pushed_at) < PUSH_GAP_MS) return false;
    const r = read.get(m.user_id); if (r && now - Date.parse(r) < ACTIVE_WINDOW_MS) return false;
    return true;
  });
}
/** The alert says who and where, never the message itself (it would show on a locked screen). */
export function pushText(groupName: string, senderName: string, inLesson: boolean): { title: string; body: string } {
  return { title: groupName, body: `${senderName} wrote ${inLesson ? 'under a lesson' : 'in the group'}. Open Edvance to read it.` };
}
