import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeDb, uid } from './groups/fake';
import { ACTIVE_WINDOW_MS, PUSH_GAP_MS, cleanReason, pushRecipients, pushText, tallyUnread } from '@/lib/groups';

describe('unread counts', () => {
  const joined = '2026-12-01T10:00:00Z', me = 'me';
  const msg = (user_id: string, created_at: string, lesson_id: string | null = null) => ({ user_id, lesson_id, created_at });
  it('counts other people\'s messages after the read marker, per thread, and ignores your own', () => {
    const out = tallyUnread([msg('u2', '2026-12-01T11:00:00Z'), msg('u2', '2026-12-01T11:05:00Z'), msg(me, '2026-12-01T11:06:00Z'), msg('u3', '2026-12-01T11:10:00Z', 'm1-l1')],
      [{ thread: '', last_read_at: '2026-12-01T11:02:00Z' }], joined, me);
    expect(out).toEqual({ general: 1, lessons: { 'm1-l1': 1 }, total: 2 });
  });
  it('never treats history from before you joined as unread, and a thread with no marker counts from the join time', () => {
    const out = tallyUnread([msg('u2', '2026-12-01T09:00:00Z'), msg('u2', '2026-12-01T10:30:00Z')], [], joined, me);
    expect(out.general).toBe(1);
  });
  it('compares real times, not text (a different time-zone spelling of the same instant must not fool it)', () => {
    // 12:00 at +01:00 is 11:00Z, which is BEFORE the 11:30Z marker, although "12:00" sorts after "11:30" as text.
    expect(tallyUnread([msg('u2', '2026-12-01T12:00:00+01:00')], [{ thread: '', last_read_at: '2026-12-01T11:30:00Z' }], joined, me).total).toBe(0);
    expect(tallyUnread([msg('u2', '2026-12-01T13:00:00+01:00')], [{ thread: '', last_read_at: '2026-12-01T11:30:00Z' }], joined, me).total).toBe(1);
  });
});

describe('who gets a push alert', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  const members = [{ user_id: 'a', project_id: 'pa' }, { user_id: 'b', project_id: 'pb' }, { user_id: 'c', project_id: null }, { user_id: 'd', project_id: 'pd' }];
  it('skips the sender, muted people, anyone alerted in the last 10 minutes, and anyone reading the thread right now', () => {
    const out = pushRecipients(members, 'a',
      [{ user_id: 'b', muted: true, last_pushed_at: null }, { user_id: 'c', muted: false, last_pushed_at: new Date(now - PUSH_GAP_MS + 1000).toISOString() }],
      [{ user_id: 'd', last_read_at: new Date(now - ACTIVE_WINDOW_MS + 1000).toISOString() }], now);
    expect(out).toEqual([]);
  });
  it('includes people past the gap, people with no settings, and people who read the thread a while ago', () => {
    const out = pushRecipients(members, 'a',
      [{ user_id: 'c', muted: false, last_pushed_at: new Date(now - PUSH_GAP_MS - 1000).toISOString() }],
      [{ user_id: 'd', last_read_at: new Date(now - ACTIVE_WINDOW_MS - 1000).toISOString() }], now);
    expect(out.map(m => m.user_id)).toEqual(['b', 'c', 'd']);
  });
  it('never puts the message text in the alert', () => {
    const t = pushText('Bio crew', 'Alice', false); expect(t.title).toBe('Bio crew'); expect(t.body).toContain('Alice'); expect(pushText('Bio crew', 'Alice', true).body).toContain('lesson');
  });
  it('maps unknown report reasons to "other"', () => { expect(cleanReason('spam')).toBe('spam'); expect(cleanReason('<script>')).toBe('other'); expect(cleanReason(undefined)).toBe('other'); });
});

// ── routes ───────────────────────────────────────────────────────────────────
let db: ReturnType<typeof makeDb>; let user: { id: string } | null;
const sendPush = vi.fn(async (..._a: any[]) => 'ok' as 'ok' | 'gone' | 'failed'); let pushOn = true;
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: (t: string) => db.client.from(t) } }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }) }));
vi.mock('@/lib/plans-db', () => ({ loadUserPlan: async () => ({ plan: { name: 'Free', limits: { max_projects: 5 } } }) }));
vi.mock('@/lib/push', () => ({ pushConfigured: () => pushOn, sendPush: (...a: any[]) => sendPush(...a) }));

const OWNER = uid(), ALICE = uid(), BOB = uid(), OUTSIDER = uid(), G = uid(), PO = uid(), PA = uid(), PB = uid();
const req = (method: string, body?: any, url = 'http://x/api') => new Request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }) as any;
const ctx = (id: string = G) => ({ params: Promise.resolve({ id }) });
const MSG_A = uid(), MSG_B = uid(), MSG_O = uid();
const seed = () => makeDb({
  profiles: [{ id: OWNER, full_name: 'Ngozi Eze' }, { id: ALICE, full_name: 'Alice Bello' }, { id: BOB, full_name: 'Bob Ade' }, { id: OUTSIDER, full_name: 'Out Sider' }],
  projects: [{ id: PO, user_id: OWNER, group_id: G }, { id: PA, user_id: ALICE, group_id: G }, { id: PB, user_id: BOB, group_id: G }],
  study_groups: [{ id: G, owner_id: OWNER, project_id: PO, name: 'Bio crew', invite_code: 'ABCD2345', invites_open: true }],
  group_members: [
    { group_id: G, user_id: OWNER, project_id: PO, role: 'owner', display_name: 'Ngozi' },
    { group_id: G, user_id: ALICE, project_id: PA, role: 'member', display_name: 'Alice' },
    { group_id: G, user_id: BOB, project_id: PB, role: 'member', display_name: 'Bob' }],
  group_messages: [
    { id: MSG_A, group_id: G, lesson_id: null, user_id: ALICE, display_name: 'Alice', content: 'buy my essays', created_at: new Date().toISOString() },
    { id: MSG_B, group_id: G, lesson_id: 'm1-l1', user_id: BOB, display_name: 'Bob', content: 'hello', created_at: new Date().toISOString() },
    { id: MSG_O, group_id: G, lesson_id: null, user_id: OWNER, display_name: 'Ngozi', content: 'welcome', created_at: new Date().toISOString() }],
  group_reports: [], group_bans: [], group_reads: [], group_notify: [], push_subscriptions: [], documents: [], courses: [],
});
beforeEach(() => { db = seed(); user = { id: BOB }; pushOn = true; sendPush.mockClear(); sendPush.mockImplementation(async () => 'ok'); delete process.env.NEXT_PUBLIC_EDVANCE_GROUPS; });

describe('reporting a message', () => {
  const post = async (body: any, as: string | null = BOB, id = G) => { user = as ? { id: as } : null; const { POST } = await import('@/app/api/groups/[id]/reports/route'); return POST(req('POST', body), ctx(id)); };
  it('stores the report with a copy of the text and who wrote it', async () => {
    const res = await post({ message_id: MSG_A, reason: 'spam' }); expect(res.status).toBe(201);
    expect(db.tables.group_reports[0]).toMatchObject({ group_id: G, message_id: MSG_A, reporter_id: BOB, reported_user_id: ALICE, reported_name: 'Alice', snapshot: 'buy my essays', reason: 'spam', status: 'open' });
  });
  it('is idempotent per reporter and message', async () => {
    await post({ message_id: MSG_A, reason: 'spam' }); const again = await post({ message_id: MSG_A, reason: 'abuse' });
    expect((await again.json()).already).toBe(true); expect(db.tables.group_reports).toHaveLength(1);
  });
  it('turns an unknown reason into "other"', async () => { await post({ message_id: MSG_A, reason: 'whatever' }); expect(db.tables.group_reports[0].reason).toBe('other'); });
  it('refuses your own message, the owner\'s message, a stranger, signed-out, and a message from another group', async () => {
    expect((await post({ message_id: MSG_B })).status).toBe(400);
    const owner = await post({ message_id: MSG_O }); expect(owner.status).toBe(400); expect((await owner.json()).error).toMatch(/started the group/);
    expect((await post({ message_id: MSG_A }, OUTSIDER)).status).toBe(404);
    expect((await post({ message_id: MSG_A }, null)).status).toBe(401);
    db.tables.group_messages.push({ id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', group_id: uid(), user_id: ALICE, display_name: 'A', content: 'x', created_at: 't' });
    expect((await post({ message_id: 'ffffffff-ffff-4fff-8fff-ffffffffffff' })).status).toBe(404);
    expect((await post({ message_id: 'not-a-uuid' })).status).toBe(404);
    expect(db.tables.group_reports).toHaveLength(0);
  });
  it('limits how many reports one person can send in an hour', async () => {
    for (let i = 0; i < 10; i++) db.tables.group_reports.push({ id: uid(), group_id: G, reporter_id: BOB, created_at: new Date().toISOString() });
    const res = await post({ message_id: MSG_A }); expect(res.status).toBe(429);
  });
});

describe('the owner acting on a report', () => {
  const report = async () => { user = { id: BOB }; const { POST } = await import('@/app/api/groups/[id]/reports/route'); await POST(req('POST', { message_id: MSG_A, reason: 'spam' }), ctx()); user = { id: OWNER }; return db.tables.group_reports[0].id as string; };
  const patch = async (rid: string, action: string, as = OWNER) => { user = { id: as }; const { PATCH } = await import('@/app/api/groups/[id]/reports/route'); return PATCH(req('PATCH', { action }, `http://x/api?rid=${rid}`), ctx()); };
  it('dismiss keeps the message and resolves the report', async () => {
    const rid = await report(); expect((await patch(rid, 'dismiss')).status).toBe(200);
    expect(db.tables.group_reports[0].status).toBe('resolved'); expect(db.tables.group_messages.some(m => m.id === MSG_A)).toBe(true);
  });
  it('delete removes the message and resolves every report about it', async () => {
    const rid = await report(); user = { id: OWNER };
    db.tables.group_reports.push({ id: uid(), group_id: G, message_id: MSG_A, reporter_id: OUTSIDER, reported_user_id: ALICE, reported_name: 'Alice', snapshot: 'buy my essays', status: 'open' });
    expect((await patch(rid, 'delete')).status).toBe(200);
    expect(db.tables.group_messages.some(m => m.id === MSG_A)).toBe(false); expect(db.tables.group_reports.every(r => r.status === 'resolved')).toBe(true);
  });
  it('block removes the person, bans them, unlinks their copy, deletes their messages and resolves their reports', async () => {
    const rid = await report(); expect((await patch(rid, 'block')).status).toBe(200);
    expect(db.tables.group_members.some(m => m.user_id === ALICE)).toBe(false);
    expect(db.tables.group_bans[0]).toMatchObject({ group_id: G, user_id: ALICE, display_name: 'Alice' });
    expect(db.tables.projects.find(p => p.id === PA)!.group_id).toBeNull();
    expect(db.tables.group_messages.some(m => m.user_id === ALICE)).toBe(false); expect(db.tables.group_messages.some(m => m.user_id === BOB)).toBe(true);
    expect(db.tables.group_reports[0].status).toBe('resolved');
  });
  it('only the owner may act, and the action must be one of the three', async () => {
    const rid = await report();
    expect((await patch(rid, 'dismiss', BOB)).status).toBe(403); expect(db.tables.group_reports[0].status).toBe('open');
    expect((await patch(rid, 'explode')).status).toBe(400);
    expect((await patch(uid(), 'dismiss')).status).toBe(404);
    expect((await patch(rid, 'dismiss', OUTSIDER)).status).toBe(404);
  });
  it('the owner cannot block themselves', async () => {
    const rid = uid(); db.tables.group_reports.push({ id: rid, group_id: G, message_id: MSG_O, reporter_id: BOB, reported_user_id: OWNER, reported_name: 'Ngozi', snapshot: 'welcome', status: 'open' });
    expect((await patch(rid, 'block')).status).toBe(400); expect(db.tables.group_members.some(m => m.user_id === OWNER)).toBe(true);
  });
});

describe('removing and blocking from the members list, and joining again', () => {
  const remove = async (target: string, qs = '', as = OWNER) => { user = { id: as }; const { DELETE } = await import('@/app/api/groups/[id]/members/route'); return DELETE(req('DELETE', undefined, `http://x/api?user=${target}${qs}`), ctx()); };
  it('a plain removal keeps their messages and does not ban them', async () => {
    expect((await remove(ALICE)).status).toBe(200); expect(db.tables.group_bans).toHaveLength(0); expect(db.tables.group_messages.some(m => m.user_id === ALICE)).toBe(true);
  });
  it('remove-and-block bans them and clears their messages', async () => {
    const res = await remove(ALICE, '&block=1'); expect((await res.json()).blocked).toBe(true);
    expect(db.tables.group_bans).toHaveLength(1); expect(db.tables.group_messages.some(m => m.user_id === ALICE)).toBe(false);
  });
  it('a blocked person gets the same answer as a wrong code, until the owner unblocks them', async () => {
    await remove(ALICE, '&block=1');
    const join = async () => { user = { id: ALICE }; const { POST } = await import('@/app/api/groups/join/route'); return POST(req('POST', { code: 'ABCD2345' })); };
    const blocked = await join(); expect(blocked.status).toBe(404); expect((await blocked.json()).error).toMatch(/not valid, or the group is not taking new members/);
    user = { id: OWNER }; const { DELETE } = await import('@/app/api/groups/[id]/bans/route');
    expect((await DELETE(req('DELETE', undefined, `http://x/api?user=${ALICE}`), ctx())).status).toBe(200); expect(db.tables.group_bans).toHaveLength(0);
    db.tables.projects.push({ id: uid(), user_id: OWNER, name: 'x' }); db.tables.projects.find(p => p.id === PO)!.name = 'Bio';
    expect((await join()).status).toBe(201);
  });
  it('only the owner can unblock', async () => {
    db.tables.group_bans.push({ group_id: G, user_id: ALICE, display_name: 'Alice' });
    user = { id: BOB }; const { DELETE } = await import('@/app/api/groups/[id]/bans/route');
    expect((await DELETE(req('DELETE', undefined, `http://x/api?user=${ALICE}`), ctx())).status).toBe(403); expect(db.tables.group_bans).toHaveLength(1);
  });
});

describe('read markers and alert settings', () => {
  const read = async (body: any, as = BOB) => { user = { id: as }; const { POST } = await import('@/app/api/groups/[id]/read/route'); return POST(req('POST', body), ctx()); };
  it('records the general thread and a lesson thread separately, and updates rather than duplicates', async () => {
    expect((await read({})).status).toBe(200); expect((await read({ lesson_id: 'm1-l1' })).status).toBe(200); await read({});
    expect(db.tables.group_reads.map(r => r.thread).sort()).toEqual(['', 'm1-l1']);
  });
  it('rejects a bad lesson id and a non-member', async () => {
    expect((await read({ lesson_id: '../../x' })).status).toBe(400); expect((await read({}, OUTSIDER)).status).toBe(404); expect(db.tables.group_reads).toHaveLength(0);
  });
  it('mutes and unmutes; needs a real boolean', async () => {
    const notify = async (body: any) => { user = { id: BOB }; const { POST } = await import('@/app/api/groups/[id]/notify/route'); return POST(req('POST', body), ctx()); };
    expect((await notify({ muted: true })).status).toBe(200); expect(db.tables.group_notify[0].muted).toBe(true);
    await notify({ muted: false }); expect(db.tables.group_notify).toHaveLength(1); expect(db.tables.group_notify[0].muted).toBe(false);
    expect((await notify({ muted: 'yes' })).status).toBe(400);
  });
});

describe('push alerts when someone posts', () => {
  const post = async (as: string, content = 'secret answer to question 4', lesson?: string) => { user = { id: as }; const { POST } = await import('@/app/api/groups/[id]/messages/route'); return POST(req('POST', { content, lesson_id: lesson }), ctx()); };
  const sub = (user_id: string, n = 1) => { for (let i = 0; i < n; i++) db.tables.push_subscriptions.push({ id: uid(), user_id, endpoint: `https://push/${user_id}/${i}`, p256dh: 'p', auth: 'a' }); };
  it('alerts people who turned push on, not the sender, not muted people, and never includes the message text', async () => {
    sub(OWNER); sub(ALICE); sub(BOB); db.tables.group_notify.push({ group_id: G, user_id: BOB, muted: true, last_pushed_at: null });
    expect((await post(OWNER)).status).toBe(201);
    expect(sendPush).toHaveBeenCalledTimes(1);
    const [device, message] = sendPush.mock.calls[0]; expect(device.endpoint).toBe(`https://push/${ALICE}/0`);
    expect(message.url).toBe(`/projects/${PA}?tab=group`); expect(message.title).toBe('Bio crew'); expect(JSON.stringify(message)).not.toContain('secret answer');
    expect(db.tables.group_notify.find(n => n.user_id === ALICE)!.last_pushed_at).toBeTruthy();
  });
  it('sends at most one alert per person every 10 minutes, even for several messages', async () => {
    sub(ALICE); await post(OWNER, 'one'); await post(OWNER, 'two'); await post(BOB, 'three'); expect(sendPush).toHaveBeenCalledTimes(1);
  });
  it('points a lesson message at the course tab', async () => {
    sub(ALICE); await post(OWNER, 'q', 'm1-l1'); expect(sendPush.mock.calls[0][1].url).toBe(`/projects/${PA}?tab=course`);
  });
  it('skips someone who read the thread in the last two minutes', async () => {
    sub(ALICE); db.tables.group_reads.push({ group_id: G, user_id: ALICE, thread: '', last_read_at: new Date().toISOString() }); await post(OWNER); expect(sendPush).not.toHaveBeenCalled();
  });
  it('removes a device the browser says is gone, and does not mark the person as alerted', async () => {
    sub(ALICE); sendPush.mockImplementation(async () => 'gone'); await post(OWNER);
    expect(db.tables.push_subscriptions).toHaveLength(0); expect(db.tables.group_notify.find(n => n.user_id === ALICE)).toBeUndefined();
  });
  it('does nothing, and does not fail the post, when push is not configured or sending throws', async () => {
    sub(ALICE); pushOn = false; expect((await post(OWNER)).status).toBe(201); expect(sendPush).not.toHaveBeenCalled();
    pushOn = true; sendPush.mockImplementation(async () => { throw new Error('boom'); }); expect((await post(OWNER, 'again')).status).toBe(201);
  });
});
