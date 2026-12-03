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
