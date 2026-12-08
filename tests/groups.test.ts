import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeDb, uid } from './groups/fake';
import { MAX_MEMBERS, MESSAGES_PER_MINUTE, cleanGroupName, cleanMessage, copyCourseRow, copyDocRow, copyProjectRow, docsToAdd, firstName, makeInviteCode, normaliseCode, validCode, joinLink, groupsEnabled } from '@/lib/groups';

describe('group helpers', () => {
  it('makes 8-character codes with no look-alike characters, and checks them', () => {
    for (let i = 0; i < 200; i++) { const c = makeInviteCode(); expect(c).toHaveLength(8); expect(c).not.toMatch(/[01OIL]/); expect(validCode(c)).toBe(true); }
    expect(normaliseCode(' ab-cd 23x9 ')).toBe('ABCD23X9'); expect(validCode('ABC')).toBe(false); expect(validCode('ABCD23O9')).toBe(false);
  });
  it('shows first names only, and cleans names and messages', () => {
    expect(firstName('Ada Obi Lovelace')).toBe('Ada'); expect(firstName('')).toBe('Student'); expect(firstName(null)).toBe('Student'); expect(firstName('<b>Z'.repeat(1))).not.toContain('<');
    expect(cleanGroupName('  Bio   2026 <x> ')).toBe('Bio 2026 x'); expect(cleanGroupName('a')).toBeNull(); expect(cleanGroupName('x'.repeat(61))).toBeNull();
    expect(cleanMessage('  hi\n\n\n\nthere ')).toBe('hi\n\nthere'); expect(cleanMessage('   ')).toBeNull(); expect(cleanMessage('x'.repeat(2001))).toBeNull(); expect(cleanMessage('a\u0000b')).toBe('ab');
  });
  it('copies only the safe columns of a project, document and course, never ids or the owner', () => {
    const p = copyProjectRow({ id: 'X', user_id: 'owner', name: 'Bio', subject: 'Biology', source: 'pastq', source_bank_id: 'bank', group_id: 'old', created_at: 't' }, 'me', 'g1');
    expect(p).toEqual({ user_id: 'me', group_id: 'g1', source: 'manual', name: 'Bio', subject: 'Biology' });
    expect(copyDocRow({ id: 'D', user_id: 'owner', project_id: 'P', name: 'a.pdf', content: 'c', chunks: ['c'] }, 'me', 'P2')).toEqual({ user_id: 'me', project_id: 'P2', name: 'a.pdf', content: 'c', chunks: ['c'], source_type: null });
    const c = copyCourseRow({ id: 'C', user_id: 'owner', project_id: 'P', title: 'T', modules: [{ id: 'm1' }] }, 'me', 'P2'); expect(c.user_id).toBe('me'); expect((c as any).id).toBeUndefined(); expect(c.modules).toEqual([{ id: 'm1' }]);
  });
  it('finds only the documents a classmate is missing, ignoring case', () => {
    expect(docsToAdd([{ name: 'A.pdf' }, { name: 'B.pdf' }], [{ name: 'a.PDF' }]).map(d => d.name)).toEqual(['B.pdf']);
  });
  it('builds the invite link and can be switched off', () => {
    expect(joinLink('https://edvance.app/', 'ABCD2345')).toBe('https://edvance.app/join/ABCD2345');
    expect(groupsEnabled({})).toBe(true); expect(groupsEnabled()).toBe(true); expect(groupsEnabled({ NEXT_PUBLIC_EDVANCE_GROUPS: 'false' })).toBe(false);
  });
});

// ── routes ───────────────────────────────────────────────────────────────────
let db: ReturnType<typeof makeDb>; let user: { id: string } | null;
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: (t: string) => db.client.from(t) } }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }) }));
vi.mock('@/lib/plans-db', () => ({ loadUserPlan: async () => ({ plan: { name: 'Free', limits: { max_projects: 5 } } }) }));

const OWNER = uid(), ALICE = uid(), BOB = uid(), PROJ = uid();
const req = (method: string, body?: any, url = 'http://x/api') => new Request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }) as any;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const seed = () => makeDb({
  profiles: [{ id: OWNER, full_name: 'Ngozi Eze' }, { id: ALICE, full_name: 'Alice Bello' }, { id: BOB, full_name: 'Bob Ade' }],
  projects: [{ id: PROJ, user_id: OWNER, name: 'Biology 101', subject: 'Biology', group_id: null }],
  documents: [{ id: uid(), project_id: PROJ, user_id: OWNER, name: 'cells.pdf', content: 'text', chunks: ['text'], source_type: 'upload' }],
  courses: [{ id: uid(), project_id: PROJ, user_id: OWNER, title: 'Cells', modules: [{ id: 'm1' }], created_at: '2026-01-01' }],
  study_groups: [], group_members: [], group_messages: [],
});
async function startGroup(name = 'Bio crew') {
  user = { id: OWNER }; const { POST } = await import('@/app/api/groups/route');
  const res = await POST(req('POST', { project_id: PROJ, name })); return { res, body: await res.json() };
}

beforeEach(() => { db = seed(); user = { id: OWNER }; delete process.env.NEXT_PUBLIC_EDVANCE_GROUPS; });

describe('creating a group', () => {
  it('creates it, makes the owner a member, links the project, and returns an invite code', async () => {
    const { res, body } = await startGroup(); expect(res.status).toBe(201);
    expect(validCode(body.group.invite_code)).toBe(true);
    expect(db.tables.group_members).toHaveLength(1); expect(db.tables.group_members[0]).toMatchObject({ user_id: OWNER, role: 'owner', display_name: 'Ngozi', project_id: PROJ });
    expect(db.tables.projects[0].group_id).toBe(body.group.id);
  });
  it('refuses when signed out, for a project that is not yours, a bad name, a second group, or too many groups', async () => {
    const { POST } = await import('@/app/api/groups/route');
    user = null; expect((await POST(req('POST', { project_id: PROJ, name: 'Bio' }))).status).toBe(401);
    user = { id: ALICE }; expect((await POST(req('POST', { project_id: PROJ, name: 'Bio' }))).status).toBe(404);
    user = { id: OWNER }; expect((await POST(req('POST', { project_id: PROJ, name: 'x' }))).status).toBe(400);
    expect((await POST(req('POST', { project_id: 'nope', name: 'Bio' }))).status).toBe(400);
    expect((await POST(req('POST', { project_id: PROJ, name: 'Bio' }))).status).toBe(201);
    expect((await POST(req('POST', { project_id: PROJ, name: 'Bio again' }))).status).toBe(409);
    db.tables.study_groups.push(...Array.from({ length: 4 }, () => ({ id: uid(), owner_id: OWNER })));
    db.tables.projects.push({ id: 'p2', user_id: OWNER, group_id: null }); (db.tables.projects[1] as any).id = uid();
    expect((await POST(req('POST', { project_id: db.tables.projects[1].id, name: 'One more' }))).status).toBe(403);
  });
  it('is switched off by NEXT_PUBLIC_EDVANCE_GROUPS=false', async () => {
    process.env.NEXT_PUBLIC_EDVANCE_GROUPS = 'false'; const { POST } = await import('@/app/api/groups/route');
    expect((await POST(req('POST', { project_id: PROJ, name: 'Bio' }))).status).toBe(404);
  });
});

describe('joining', () => {
  const join = async (as: string, code: string) => { user = { id: as }; const { POST } = await import('@/app/api/groups/join/route'); return POST(req('POST', { code })); };

  it('gives the classmate their own copy of the project, materials and course', async () => {
    const { body } = await startGroup(); const res = await join(ALICE, body.group.invite_code.toLowerCase());
    expect(res.status).toBe(201); const { project_id } = await res.json();
    const mine = db.tables.projects.find(p => p.id === project_id)!;
    expect(mine).toMatchObject({ user_id: ALICE, name: 'Biology 101', group_id: body.group.id }); expect(mine.id).not.toBe(PROJ);
    expect(db.tables.documents.filter(d => d.project_id === project_id)).toHaveLength(1);
    expect(db.tables.documents.find(d => d.project_id === project_id)!.user_id).toBe(ALICE);
    expect(db.tables.courses.find(c => c.project_id === project_id)!.user_id).toBe(ALICE);
    expect(db.tables.group_members.find(m => m.user_id === ALICE)).toMatchObject({ role: 'member', display_name: 'Alice', project_id });
    expect(db.tables.documents.filter(d => d.project_id === PROJ)).toHaveLength(1); // the owner's own copy is untouched
  });
  it('joining twice returns the same copy instead of making another', async () => {
    const { body } = await startGroup(); const a = await (await join(ALICE, body.group.invite_code)).json(); const b = await (await join(ALICE, body.group.invite_code)).json();
    expect(b).toEqual({ project_id: a.project_id, already: true }); expect(db.tables.projects.filter(p => p.user_id === ALICE)).toHaveLength(1);
  });
  it('refuses bad codes, closed invites, full groups, and learners at their project limit', async () => {
    const { body } = await startGroup(); const code = body.group.invite_code;
    expect((await join(ALICE, 'ZZZZZZZZ')).status).toBe(404); expect((await join(ALICE, 'abc')).status).toBe(404);
    db.tables.study_groups[0].invites_open = false; expect((await join(ALICE, code)).status).toBe(404); db.tables.study_groups[0].invites_open = true;
    const spare = db.tables.group_members.length; for (let i = spare; i < MAX_MEMBERS; i++) db.tables.group_members.push({ group_id: body.group.id, user_id: uid(), role: 'member' });
    expect((await join(ALICE, code)).status).toBe(403);
    db.tables.group_members.length = 1;
    for (let i = 0; i < 5; i++) db.tables.projects.push({ id: uid(), user_id: BOB, name: 'x' });
    const limited = await join(BOB, code); expect(limited.status).toBe(403); expect((await limited.json()).code).toBe('PLAN_LIMIT');
  });
  it('undoes everything if copying fails part-way, so no half-copied project is left', async () => {
    const { body } = await startGroup(); db.failNext.push({ table: 'documents', op: 'insert' });
    const res = await join(ALICE, body.group.invite_code); expect(res.status).toBe(500);
    expect(db.tables.projects.filter(p => p.user_id === ALICE)).toHaveLength(0); expect(db.tables.group_members.filter(m => m.user_id === ALICE)).toHaveLength(0);
  });
  it('previews a code with the group name and first names only', async () => {
    const { body } = await startGroup('Bio crew'); user = { id: ALICE }; const { GET } = await import('@/app/api/groups/route');
    const res = await GET(req('GET', undefined, `http://x/api/groups?code=${body.group.invite_code}`)); const j = await res.json();
    expect(j).toEqual({ name: 'Bio crew', members: 1, owner: 'Ngozi', already: false }); expect(JSON.stringify(j)).not.toContain(OWNER);
    expect((await GET(req('GET', undefined, 'http://x/api/groups?code=bad'))).status).toBe(404);
  });
});

describe('running a group', () => {
  async function withMembers() { const { body } = await startGroup(); const { POST } = await import('@/app/api/groups/join/route'); user = { id: ALICE }; const a = await (await POST(req('POST', { code: body.group.invite_code }))).json(); user = { id: BOB }; await POST(req('POST', { code: body.group.invite_code })); return { gid: body.group.id as string, aliceProject: a.project_id as string, code: body.group.invite_code as string }; }

  it('only the owner can rename, close invites or replace the code; the old code stops working', async () => {
    const { gid, code } = await withMembers(); const { PATCH } = await import('@/app/api/groups/[id]/route');
    user = { id: ALICE }; expect((await PATCH(req('PATCH', { invites_open: false }), ctx(gid))).status).toBe(403);
    user = { id: OWNER }; expect((await PATCH(req('PATCH', {}), ctx(gid))).status).toBe(400); expect((await PATCH(req('PATCH', { name: 'x' }), ctx(gid))).status).toBe(400);
    const res = await PATCH(req('PATCH', { regenerate_code: true, name: 'New name' }), ctx(gid)); const g = (await res.json()).group;
    expect(g.name).toBe('New name'); expect(g.invite_code).not.toBe(code);
    user = { id: uid() }; expect((await PATCH(req('PATCH', { invites_open: false }), ctx(gid))).status).toBe(404); // outsiders learn nothing
  });
  it('a member can leave and keeps their copy; the owner cannot leave', async () => {
    const { gid, aliceProject } = await withMembers(); const { POST } = await import('@/app/api/groups/[id]/leave/route');
    user = { id: OWNER }; expect((await POST(req('POST'), ctx(gid))).status).toBe(400);
    user = { id: ALICE }; expect((await POST(req('POST'), ctx(gid))).status).toBe(200);
    expect(db.tables.group_members.some(m => m.user_id === ALICE)).toBe(false);
    const copy = db.tables.projects.find(p => p.id === aliceProject)!; expect(copy.group_id).toBeNull(); expect(copy.user_id).toBe(ALICE);
  });
  it('the owner can remove a member; a member cannot', async () => {
    const { gid } = await withMembers(); const { DELETE } = await import('@/app/api/groups/[id]/members/route');
    const url = (u: string) => `http://x/api?user=${u}`;
    user = { id: BOB }; expect((await DELETE(req('DELETE', undefined, url(ALICE)), ctx(gid))).status).toBe(403);
    user = { id: OWNER }; expect((await DELETE(req('DELETE', undefined, url(OWNER)), ctx(gid))).status).toBe(400);
    expect((await DELETE(req('DELETE', undefined, url(ALICE)), ctx(gid))).status).toBe(200);
    expect(db.tables.group_members.map(m => m.user_id).sort()).toEqual([OWNER, BOB].sort());
  });
  it('ending the group deletes it and its discussion link but classmates keep their copies', async () => {
    const { gid, aliceProject } = await withMembers(); const { DELETE } = await import('@/app/api/groups/[id]/route');
    user = { id: ALICE }; expect((await DELETE(req('DELETE'), ctx(gid))).status).toBe(403);
    user = { id: OWNER }; expect((await DELETE(req('DELETE'), ctx(gid))).status).toBe(200);
    expect(db.tables.study_groups).toHaveLength(0); expect(db.tables.projects.find(p => p.id === aliceProject)!.group_id).toBeNull();
    expect(db.tables.projects.find(p => p.id === aliceProject)).toBeTruthy();
  });
  it('sync adds only new materials and replaces the course, without touching progress', async () => {
    const { gid, aliceProject } = await withMembers(); const { POST } = await import('@/app/api/groups/[id]/sync/route');
    user = { id: OWNER }; expect((await POST(req('POST'), ctx(gid))).status).toBe(400);
    user = { id: ALICE }; let r = await (await POST(req('POST'), ctx(gid))).json(); expect(r).toEqual({ added_documents: 0, course: 'same' });
    db.tables.documents.push({ id: uid(), project_id: PROJ, user_id: OWNER, name: 'new.pdf', content: 'n', chunks: ['n'] });
    db.tables.courses[0].modules = [{ id: 'm1' }, { id: 'm2' }];
    db.tables.course_progress = [{ user_id: ALICE, completed_lessons: ['m1-l1'] }];
    r = await (await POST(req('POST'), ctx(gid))).json(); expect(r).toEqual({ added_documents: 1, course: 'updated' });
    expect(db.tables.documents.filter(d => d.project_id === aliceProject).map(d => d.name).sort()).toEqual(['cells.pdf', 'new.pdf']);
    expect(db.tables.courses.find(c => c.project_id === aliceProject)!.modules).toHaveLength(2);
    expect(db.tables.course_progress[0].completed_lessons).toEqual(['m1-l1']);
  });
  it('members can post; outsiders cannot; messages are limited, cleaned and rate limited', async () => {
    const { gid } = await withMembers(); const { POST } = await import('@/app/api/groups/[id]/messages/route');
    user = { id: uid() }; expect((await POST(req('POST', { content: 'hi' }), ctx(gid))).status).toBe(404);
    user = { id: ALICE };
    const ok = await POST(req('POST', { content: '  Anyone get osmosis? ', lesson_id: 'c1:m1-l2' }), ctx(gid)); expect(ok.status).toBe(201);
    expect(db.tables.group_messages[0]).toMatchObject({ user_id: ALICE, display_name: 'Alice', content: 'Anyone get osmosis?', lesson_id: 'c1:m1-l2' });
    expect((await POST(req('POST', { content: '   ' }), ctx(gid))).status).toBe(400); expect((await POST(req('POST', { content: 'x'.repeat(2001) }), ctx(gid))).status).toBe(400);
    expect((await POST(req('POST', { content: 'hi', lesson_id: '<script>' }), ctx(gid))).status).toBe(400);
    for (let i = 0; i < MESSAGES_PER_MINUTE; i++) await POST(req('POST', { content: `m${i}` }), ctx(gid));
    expect((await POST(req('POST', { content: 'one more' }), ctx(gid))).status).toBe(429);
    user = { id: BOB }; expect((await POST(req('POST', { content: 'my turn' }), ctx(gid))).status).toBe(201); // limit is per person
  });
  it('you can delete your own messages; the owner can delete any; others cannot', async () => {
    const { gid } = await withMembers(); const { POST, DELETE } = await import('@/app/api/groups/[id]/messages/route');
    user = { id: ALICE }; const m = (await (await POST(req('POST', { content: 'oops' }), ctx(gid))).json()).message;
    const del = (u: string) => { user = { id: u }; return DELETE(req('DELETE', undefined, `http://x/api?mid=${m.id}`), ctx(gid)); };
    expect((await del(BOB)).status).toBe(403); expect(db.tables.group_messages).toHaveLength(1);
    expect((await del(OWNER)).status).toBe(200); expect(db.tables.group_messages).toHaveLength(0);
    user = { id: ALICE }; const m2 = (await (await POST(req('POST', { content: 'again' }), ctx(gid))).json()).message;
    user = { id: ALICE }; expect((await DELETE(req('DELETE', undefined, `http://x/api?mid=${m2.id}`), ctx(gid))).status).toBe(200);
  });
});

describe('the database rules (0019)', () => {
  const sql = require('node:fs').readFileSync('supabase/migrations/0019_study_groups.sql', 'utf8') as string;
  it('turns on row security for all three tables and allows reading only, for members', () => {
    for (const t of ['study_groups', 'group_members', 'group_messages']) { expect(sql).toContain(`ALTER TABLE ${t}`); expect(sql).toMatch(new RegExp(`ON ${t}\\s+FOR SELECT USING \\(is_group_member`)); }
    expect(sql).not.toMatch(/FOR (INSERT|UPDATE|DELETE|ALL)/);
    expect(sql).toContain('SECURITY DEFINER');
  });
});
