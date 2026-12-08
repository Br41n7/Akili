// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';

type Row = Record<string, any>;
const rows: Record<string, Row[]> = { study_groups: [], group_members: [], group_messages: [], group_reads: [], group_reports: [], group_bans: [], group_notify: [] };
let onInsert: ((p: any) => void) | null = null; let onStatus: ((s: string) => void) | null = null; let channelCalls = 0; const removed = vi.fn(); let realtime = true;
vi.mock('@/lib/supabase', () => {
  const from = (table: string) => {
    const f: ((r: Row) => boolean)[] = []; let max = Infinity;
    const out = () => (rows[table] || []).filter(r => f.every(x => x(r))).slice(0, max);
    const b: any = {
      select: () => b, order: () => b, limit: (n: number) => { max = n; return b; },
      eq: (k: string, v: any) => { f.push(r => (r[k] ?? null) === v); return b; }, neq: (k: string, v: any) => { f.push(r => r[k] !== v); return b; },
      is: (k: string, v: any) => { f.push(r => (r[k] ?? null) === v); return b; }, gt: (k: string, v: any) => { f.push(r => Date.parse(r[k]) > Date.parse(v)); return b; },
      maybeSingle: async () => ({ data: out()[0] ?? null, error: null }),
      then: (res: any) => Promise.resolve({ data: out(), error: null }).then(res),
    };
    return b;
  };
  const client: any = { auth: { getUser: async () => ({ data: { user: { id: 'me' } } }) }, from };
  client.channel = () => { channelCalls++; const ch: any = { on: (_t: string, _f: any, cb: any) => { onInsert = cb; return ch; }, subscribe: (cb: any) => { onStatus = cb; return ch; } }; return ch; };
  client.removeChannel = (...a: any[]) => removed(...a);
  return { get supabase() { if (!realtime) { const c = { ...client }; delete c.channel; return c; } return client; } };
});
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));

import toast from 'react-hot-toast';
import GroupChat from '@/components/GroupChat';
import GroupView from '@/components/GroupView';
import NavBadge from '@/components/NavBadge';
import ProjectSidebar from '@/components/ProjectSidebar';
import { useGroupUnread, READ_EVENT } from '@/lib/use-group-unread';

let calls: { url: string; method: string; body: any }[] = []; let respond: (url: string, method: string, body: any) => { status?: number; json: any };
const now = () => new Date().toISOString();
beforeEach(() => {
  for (const k of Object.keys(rows)) rows[k] = [];
  rows.study_groups = [{ id: 'g1', name: 'Bio crew', invite_code: 'ABCD2345', invites_open: true, project_id: 'p1', owner_id: 'me' }];
  rows.group_members = [{ group_id: 'g1', user_id: 'me', role: 'owner', display_name: 'Ngozi', joined_at: '2026-12-01T00:00:00Z' }, { group_id: 'g1', user_id: 'u2', role: 'member', display_name: 'Alice', joined_at: '2026-12-01T00:00:00Z' }];
  onInsert = null; onStatus = null; channelCalls = 0; removed.mockClear(); realtime = true; calls = [];
  respond = () => ({ json: {} });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => { const body = init?.body ? JSON.parse(init.body) : undefined; calls.push({ url, method: init?.method || 'GET', body }); const r = respond(url, init?.method || 'GET', body); return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, json: async () => r.json }; }));
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

const msg = (id: string, user_id: string, content: string, lesson_id: string | null = null, created_at = now()) => ({ id, group_id: 'g1', lesson_id, user_id, display_name: user_id === 'me' ? 'Ngozi' : 'Alice', content, created_at });

describe('live messages', () => {
  it('shows a message the moment it arrives, once, and ignores another thread', async () => {
    render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" />);
    await screen.findByText(/No messages yet/); await waitFor(() => expect(onInsert).toBeTruthy());
    act(() => { onStatus!('SUBSCRIBED'); onInsert!({ new: msg('m1', 'u2', 'live hello') }); onInsert!({ new: msg('m1', 'u2', 'live hello') }); onInsert!({ new: msg('m2', 'u2', 'lesson talk', 'm1-l1') }); });
    expect(await screen.findByText('live hello')).toBeTruthy(); expect(screen.getAllByText('live hello')).toHaveLength(1); expect(screen.queryByText('lesson talk')).toBeNull();
  });
  it('a lesson thread shows lesson messages and ignores the general ones', async () => {
    render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" lessonId="m1-l1" />);
    await waitFor(() => expect(onInsert).toBeTruthy());
    act(() => { onInsert!({ new: msg('m3', 'u2', 'general talk') }); onInsert!({ new: msg('m4', 'u2', 'about osmosis', 'm1-l1') }); });
    expect(await screen.findByText('about osmosis')).toBeTruthy(); expect(screen.queryByText('general talk')).toBeNull();
  });
  it('stops listening when the chat closes', async () => {
    const { unmount } = render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" />); await waitFor(() => expect(channelCalls).toBe(1)); unmount(); expect(removed).toHaveBeenCalled();
  });
  it('still works (polling) when Realtime is not available at all', async () => {
    realtime = false; rows.group_messages = [msg('a', 'u2', 'from the database')];
    render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" />); expect(await screen.findByText('from the database')).toBeTruthy(); expect(channelCalls).toBe(0);
  });
});

describe('marking a thread read', () => {
  it('tells the server once messages from others are on screen, and fires the read event', async () => {
    rows.group_messages = [msg('a', 'u2', 'hi')]; const heard = vi.fn(); window.addEventListener(READ_EVENT, heard);
    render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" lessonId="m1-l1" />);
    rows.group_messages = [msg('a', 'u2', 'hi', 'm1-l1')];
    act(() => { onInsert?.({ new: msg('a', 'u2', 'hi', 'm1-l1') }); });
    await waitFor(() => expect(calls.some(c => c.url === '/api/groups/g1/read')).toBe(true), { timeout: 4000 });
    expect(calls.find(c => c.url === '/api/groups/g1/read')!.body).toEqual({ lesson_id: 'm1-l1' }); await waitFor(() => expect(heard).toHaveBeenCalled());
    window.removeEventListener(READ_EVENT, heard);
  });
  it('does not mark anything read while the page is hidden', async () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    try {
      rows.group_messages = [msg('a', 'u2', 'hi')]; render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" />);
      await screen.findByText('hi'); await new Promise(r => setTimeout(r, 1700)); expect(calls.some(c => c.url.endsWith('/read'))).toBe(false);
    } finally { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); }
  });
});

describe('reporting from the chat', () => {
  it('offers Report on a classmate\'s message, asks why, and sends the reason', async () => {
    rows.group_messages = [msg('a', 'u2', 'buy my essays')]; respond = () => ({ status: 201, json: { ok: true } });
    render(<GroupChat groupId="g1" userId="me" isOwner={false} ownerId="u9" />);
    fireEvent.click(await screen.findByRole('button', { name: /report message/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Spam' }));
    await waitFor(() => expect(calls.at(-1)!.url).toBe('/api/groups/g1/reports')); expect(calls.at(-1)!.body).toEqual({ message_id: 'a', reason: 'spam' });
    await waitFor(() => expect((toast.success as any)).toHaveBeenCalledWith(expect.stringMatching(/Reported/)));
  });
  it('shows no Report button on your own message or on the owner\'s', async () => {
    rows.group_messages = [msg('mine', 'me', 'my own'), msg('own', 'u9', 'from the owner')];
    render(<GroupChat groupId="g1" userId="me" isOwner={false} ownerId="u9" />); await screen.findByText('from the owner');
    expect(screen.queryByRole('button', { name: /report message/i })).toBeNull();
  });
  it('shows the server\'s reason when a report is refused', async () => {
    rows.group_messages = [msg('a', 'u2', 'x')]; respond = () => ({ status: 429, json: { error: 'You have sent a lot of reports. Please wait a while.' } });
    render(<GroupChat groupId="g1" userId="me" isOwner={false} ownerId="u9" />);
    fireEvent.click(await screen.findByRole('button', { name: /report message/i })); fireEvent.click(await screen.findByRole('button', { name: /something else/i }));
    await waitFor(() => expect((toast.error as any)).toHaveBeenCalledWith(expect.stringMatching(/a lot of reports/)));
  });
});

describe('unread counts', () => {
  function Probe({ g, u }: { g: string | null; u: string | null }) { const x = useGroupUnread(g, u); return <p data-testid="n">{x.total}|{x.general}|{JSON.stringify(x.lessons)}</p>; }
  it('counts what others wrote since your marker, per thread, and drops when you read', async () => {
    rows.group_messages = [msg('a', 'u2', 'one', null, '2026-12-02T10:00:00Z'), msg('b', 'u2', 'two', 'm1-l1', '2026-12-02T10:05:00Z'), msg('c', 'me', 'mine', null, '2026-12-02T10:06:00Z'), msg('old', 'u2', 'before joining', null, '2026-11-30T10:00:00Z')];
    render(<Probe g="g1" u="me" />);
    await waitFor(() => expect(screen.getByTestId('n').textContent).toBe('2|1|{"m1-l1":1}'));
    rows.group_reads = [{ group_id: 'g1', user_id: 'me', thread: '', last_read_at: '2026-12-02T10:30:00Z' }];
    act(() => { window.dispatchEvent(new Event(READ_EVENT)); });
    await waitFor(() => expect(screen.getByTestId('n').textContent).toBe('1|0|{"m1-l1":1}'), { timeout: 3000 });
  });
  it('refreshes the count when a live message from someone else arrives', async () => {
    render(<Probe g="g1" u="me" />); await waitFor(() => expect(onInsert).toBeTruthy()); expect(screen.getByTestId('n').textContent).toBe('0|0|{}');
    rows.group_messages = [msg('a', 'u2', 'new', null, new Date(Date.now() + 1000).toISOString())];
    act(() => { onInsert!({ new: msg('a', 'u2', 'new') }); });
    await waitFor(() => expect(screen.getByTestId('n').textContent).toBe('1|1|{}'), { timeout: 3000 });
  });
  it('counts nothing without a group or a user', async () => {
    rows.group_messages = [msg('a', 'u2', 'x', null, '2026-12-02T10:00:00Z')]; render(<Probe g={null} u="me" />); expect(screen.getByTestId('n').textContent).toBe('0|0|{}');
  });
});

describe('badges', () => {
  it('shows a count, caps it at 99+, and draws nothing for zero or no value', () => {
    const { container, rerender } = render(<NavBadge n={3} />); expect(screen.getByLabelText('3 unread').textContent).toBe('3');
    rerender(<NavBadge n={250} />); expect(screen.getByLabelText('250 unread').textContent).toBe('99+');
    rerender(<NavBadge n={0} />); expect(container.textContent).toBe(''); rerender(<NavBadge />); expect(container.textContent).toBe('');
  });
  it('the desktop sidebar shows a badge on the item that has one and only there', () => {
    const Icon = () => null;
    render(<ProjectSidebar items={[{ id: 'a', label: 'Course', icon: Icon }, { id: 'group', label: 'Study group', icon: Icon, badge: 4 }]} active="a" onSelect={() => {}} projectName="Bio" />);
    expect(screen.getAllByLabelText(/unread/)).toHaveLength(1); expect(screen.getByLabelText('4 unread')).toBeTruthy();
  });
});

describe('Study group tab: moderation and alerts', () => {
  const view = (userId = 'me') => render(<GroupView projectId="p1" userId={userId} groupId="g1" onGroupChange={() => {}} />);
  it('shows the owner the reported messages and lets them dismiss one', async () => {
    rows.group_reports = [{ id: 'r1', group_id: 'g1', status: 'open', reported_user_id: 'u2', reported_name: 'Alice', reason: 'spam', snapshot: 'buy my essays', created_at: now() }];
    view(); expect(await screen.findByText(/Reported messages \(1\)/)).toBeTruthy(); expect(screen.getByText('buy my essays')).toBeTruthy(); expect(screen.getByText(/Spam/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ url: '/api/groups/g1/reports?rid=r1', method: 'PATCH', body: { action: 'dismiss' } }));
  });
  it('"Remove and block" on a report takes the person out of the members list', async () => {
    rows.group_reports = [{ id: 'r1', group_id: 'g1', status: 'open', reported_user_id: 'u2', reported_name: 'Alice', reason: 'abuse', snapshot: 'rude', created_at: now() }];
    view(); fireEvent.click(await screen.findByRole('button', { name: 'Remove and block' }));
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'PATCH', body: { action: 'block' } }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /remove alice/i })).toBeNull());
  });
  it('removes and blocks from the members list after a confirmation that says what happens', async () => {
    view(); fireEvent.click(await screen.findByRole('button', { name: /remove and block alice/i }));
    expect(await screen.findByText(/their messages in this group are deleted/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove and block' }));
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'DELETE', url: `/api/groups/g1/members?user=u2&block=1` }));
  });
  it('lists blocked people and can unblock them', async () => {
    rows.group_bans = [{ group_id: 'g1', user_id: 'u7', display_name: 'Chidi' }];
    view(); expect(await screen.findByText('Blocked people')).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Unblock' }));
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'DELETE', url: '/api/groups/g1/bans?user=u7' }));
  });
  it('a plain member sees no reports or blocked list, and no block buttons', async () => {
    rows.study_groups[0].owner_id = 'u9'; rows.group_reports = [{ id: 'r1', group_id: 'g1', status: 'open', reported_user_id: 'u2', reported_name: 'Alice', reason: 'spam', snapshot: 'x', created_at: now() }];
    view('u2'); await screen.findByText('Group discussion');
    expect(screen.queryByText(/Reported messages/)).toBeNull(); expect(screen.queryByText('Blocked people')).toBeNull(); expect(screen.queryByRole('button', { name: /remove and block/i })).toBeNull();
  });
  it('mutes alerts and shows the new state; unmutes again', async () => {
    respond = (_u, _m, body) => ({ json: { ok: true, muted: body.muted } });
    view(); fireEvent.click(await screen.findByRole('button', { name: /alerts on/i }));
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ url: '/api/groups/g1/notify', body: { muted: true } }));
    fireEvent.click(await screen.findByRole('button', { name: /alerts muted/i })); await waitFor(() => expect(calls.at(-1)!.body).toEqual({ muted: false }));
  });
  it('starts muted when the saved setting says so', async () => {
    rows.group_notify = [{ group_id: 'g1', user_id: 'me', muted: true }]; view(); expect(await screen.findByRole('button', { name: /alerts muted/i })).toBeTruthy();
  });
});
