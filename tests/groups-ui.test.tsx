// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

// What the signed-in browser can read (row security limits this to members in the real database).
const rows: { study_groups: any[]; group_members: any[]; group_messages: any[]; user: any } = { study_groups: [], group_members: [], group_messages: [], user: { id: 'me' } };
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: rows.user } }) },
    from: (table: keyof typeof rows) => {
      const f: Record<string, any> = {}; const b: any = {
        select: () => b, eq: (k: string, v: any) => { f[k] = v; return b; }, is: (k: string) => { f[k] = null; return b; }, order: () => b, limit: () => b,
        maybeSingle: async () => ({ data: (rows[table] as any[]).find(r => Object.entries(f).every(([k, v]) => (r[k] ?? null) === v)) ?? null, error: null }),
        then: (res: any) => Promise.resolve({ data: (rows[table] as any[]).filter(r => Object.entries(f).every(([k, v]) => (r[k] ?? null) === v)), error: null }).then(res),
      }; return b;
    },
  },
}));
const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: push }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import GroupView from '@/components/GroupView';
import GroupChat, { timeLabel } from '@/components/GroupChat';
import LessonDiscussion from '@/components/LessonDiscussion';
import JoinPage from '@/app/join/[code]/page';

let calls: { url: string; method: string; body: any }[] = []; let respond: (url: string, method: string, body: any) => { status?: number; json: any };
beforeEach(() => {
  rows.study_groups = [{ id: 'g1', name: 'Bio crew', invite_code: 'ABCD2345', invites_open: true, project_id: 'p1', owner_id: 'me' }];
  rows.group_members = [{ group_id: 'g1', user_id: 'me', role: 'owner', display_name: 'Ngozi', joined_at: '1' }, { group_id: 'g1', user_id: 'u2', role: 'member', display_name: 'Alice', joined_at: '2' }];
  rows.group_messages = []; rows.user = { id: 'me' }; calls = []; push.mockClear();
  respond = () => ({ json: {} });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => { const body = init?.body ? JSON.parse(init.body) : undefined; calls.push({ url, method: init?.method || 'GET', body }); const r = respond(url, init?.method || 'GET', body); return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, json: async () => r.json }; }));
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Study group tab', () => {
  it('invites someone to start a group when the project has none, and starts it', async () => {
    const onChange = vi.fn(); respond = () => ({ status: 201, json: { group: { id: 'g9' } } });
    render(<GroupView projectId="p1" userId="me" groupId={null} onGroupChange={onChange} />);
    expect(await screen.findByText(/Study with classmates/)).toBeTruthy();
    const start = screen.getByRole('button', { name: /start study group/i }) as HTMLButtonElement; expect(start.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/group name/i), { target: { value: 'Bio crew' } }); expect(start.disabled).toBe(false);
    fireEvent.click(start);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('g9'));
    expect(calls[0]).toMatchObject({ url: '/api/groups', method: 'POST', body: { project_id: 'p1', name: 'Bio crew' } });
  });
  it('shows the owner the invite code, link and member list with remove buttons', async () => {
    render(<GroupView projectId="p1" userId="me" groupId="g1" onGroupChange={() => {}} />);
    expect((await screen.findByTestId('invite-code')).textContent).toBe('ABCD2345');
    expect(screen.getByText(/\/join\/ABCD2345/)).toBeTruthy();
    expect(screen.getByText('Ngozi (you)')).toBeTruthy(); expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.getByRole('button', { name: /remove alice/i })).toBeTruthy(); expect(screen.queryByRole('button', { name: /remove ngozi/i })).toBeNull();
    expect(screen.getByRole('button', { name: /end this group/i })).toBeTruthy(); expect(screen.queryByRole('button', { name: /leave group/i })).toBeNull();
  });
  it('removing someone asks first, then calls the server', async () => {
    respond = () => ({ json: { ok: true } });
    render(<GroupView projectId="p1" userId="me" groupId="g1" onGroupChange={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: /remove alice/i }));
    expect(calls).toHaveLength(0); expect(screen.getByText(/Remove Alice\?/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^remove$/i }));
    await waitFor(() => expect(calls[0].url).toBe('/api/groups/g1/members?user=u2')); expect(calls[0].method).toBe('DELETE');
    await waitFor(() => expect(screen.queryByText('Alice')).toBeNull());
  });
  it('a member sees no invite code or owner controls, can sync, and can leave', async () => {
    rows.user = { id: 'u2' }; const onChange = vi.fn(); respond = (url) => ({ json: url.endsWith('/sync') ? { added_documents: 2, course: 'updated' } : { ok: true } });
    render(<GroupView projectId="p2" userId="u2" groupId="g1" onGroupChange={onChange} />);
    expect(await screen.findByText('Member')).toBeTruthy();
    expect(screen.queryByTestId('invite-code')).toBeNull(); expect(screen.queryByRole('button', { name: /remove/i })).toBeNull(); expect(screen.queryByRole('button', { name: /end this group/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /get the latest/i })); await waitFor(() => expect(calls[0].url).toBe('/api/groups/g1/sync'));
    fireEvent.click(screen.getByRole('button', { name: /leave group/i })); fireEvent.click(screen.getByRole('button', { name: /^leave$/i }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(null)); expect(calls.at(-1)!.url).toBe('/api/groups/g1/leave');
  });
  it('replacing the invite code asks first and shows the new code', async () => {
    respond = () => ({ json: { group: { ...rows.study_groups[0], invite_code: 'ZZZZ2345' } } });
    render(<GroupView projectId="p1" userId="me" groupId="g1" onGroupChange={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: /new code/i })); expect(calls).toHaveLength(0);
    fireEvent.click(screen.getAllByRole('button', { name: /new code/i }).at(-1)!);
    await waitFor(() => expect(screen.getByTestId('invite-code').textContent).toBe('ZZZZ2345'));
    expect(calls[0]).toMatchObject({ method: 'PATCH', body: { regenerate_code: true } });
  });
});

describe('group chat', () => {
  it('shows messages (yours as "You"), the lesson thread apart from the general one, and sends and deletes', async () => {
    rows.group_messages = [
      { id: 'a', group_id: 'g1', lesson_id: null, user_id: 'u2', display_name: 'Alice', content: 'general hello', created_at: new Date().toISOString() },
      { id: 'b', group_id: 'g1', lesson_id: 'm1-l1', user_id: 'u2', display_name: 'Alice', content: 'lesson only', created_at: new Date().toISOString() },
    ];
    respond = (url, method, body) => method === 'POST' ? { status: 201, json: { message: { id: 'new1', user_id: 'me', display_name: 'Ngozi', content: body.content, created_at: new Date().toISOString() } } } : { json: { ok: true } };
    render(<GroupChat groupId="g1" userId="me" isOwner={false} />);
    expect(await screen.findByText('general hello')).toBeTruthy(); expect(screen.queryByText('lesson only')).toBeNull();
    fireEvent.change(screen.getByLabelText(/write a message/i), { target: { value: 'hi all' } }); fireEvent.click(screen.getByRole('button', { name: /send message/i }));
    expect(await screen.findByText('hi all')).toBeTruthy(); expect(screen.getByText('You')).toBeTruthy();
    expect(calls[0].body).toEqual({ content: 'hi all' });
    expect(screen.getAllByRole('button', { name: /delete message/i })).toHaveLength(1); // only my own
    fireEvent.click(screen.getByRole('button', { name: /delete message/i })); await waitFor(() => expect(screen.queryByText('hi all')).toBeNull());
    expect(calls.at(-1)!.url).toBe('/api/groups/g1/messages?mid=new1');
  });
  it('the owner can delete anyone\'s message', async () => {
    rows.group_messages = [{ id: 'a', group_id: 'g1', lesson_id: null, user_id: 'u2', display_name: 'Alice', content: 'spam', created_at: new Date().toISOString() }];
    render(<GroupChat groupId="g1" userId="me" isOwner />);
    expect(await screen.findByRole('button', { name: /delete message/i })).toBeTruthy();
  });
  it('shows the server\'s reason when a message cannot be sent, and keeps the text', async () => {
    respond = () => ({ status: 429, json: { error: 'You are sending messages very fast. Wait a moment.' } });
    render(<GroupChat groupId="g1" userId="me" isOwner={false} />);
    fireEvent.change(await screen.findByLabelText(/write a message/i), { target: { value: 'again' } }); fireEvent.click(screen.getByRole('button', { name: /send message/i }));
    expect(await screen.findByText(/sending messages very fast/)).toBeTruthy(); expect((screen.getByLabelText(/write a message/i) as HTMLTextAreaElement).value).toBe('again');
  });
  it('labels times', () => {
    const now = Date.parse('2026-12-01T10:00:00Z');
    expect(timeLabel('2026-12-01T09:59:40Z', now)).toBe('now'); expect(timeLabel('2026-12-01T09:50:00Z', now)).toBe('10 min ago'); expect(timeLabel('2026-12-01T07:00:00Z', now)).toBe('3 h ago'); expect(timeLabel('garbage', now)).toBe('');
  });
});

describe('lesson discussion', () => {
  it('is closed until opened, then shows only that lesson\'s thread', async () => {
    rows.group_messages = [{ id: 'b', group_id: 'g1', lesson_id: 'm1-l1', user_id: 'u2', display_name: 'Alice', content: 'lesson only', created_at: new Date().toISOString() }, { id: 'a', group_id: 'g1', lesson_id: null, user_id: 'u2', display_name: 'Alice', content: 'general', created_at: new Date().toISOString() }];
    render(<LessonDiscussion groupId="g1" userId="me" lessonId="m1-l1" lessonTitle="Osmosis" />);
    expect(screen.queryByLabelText(/write a message/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /discuss with your group/i }));
    expect(await screen.findByText('lesson only')).toBeTruthy(); expect(screen.queryByText('general')).toBeNull();
  });
  it('gives delete-any-message only to the GROUP\'s owner, not to a classmate who owns their own copy of the project (4y bug)', async () => {
    rows.study_groups = [{ id: 'g1', name: 'Bio crew', invite_code: 'ABCD2345', invites_open: true, project_id: 'p1', owner_id: 'u9' }]; // someone else owns the group
    rows.group_messages = [{ id: 'b', group_id: 'g1', lesson_id: 'm1-l1', user_id: 'u2', display_name: 'Alice', content: 'from a classmate', created_at: new Date().toISOString() }];
    render(<LessonDiscussion groupId="g1" userId="me" lessonId="m1-l1" lessonTitle="Osmosis" />);
    fireEvent.click(screen.getByRole('button', { name: /discuss with your group/i }));
    expect(await screen.findByText('from a classmate')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /delete message/i })).toBeNull();
  });
  it('gives the real owner the delete button under a lesson', async () => {
    rows.group_messages = [{ id: 'b', group_id: 'g1', lesson_id: 'm1-l1', user_id: 'u2', display_name: 'Alice', content: 'from a classmate', created_at: new Date().toISOString() }];
    render(<LessonDiscussion groupId="g1" userId="me" lessonId="m1-l1" lessonTitle="Osmosis" />); // beforeEach makes 'me' the owner of g1
    fireEvent.click(screen.getByRole('button', { name: /discuss with your group/i }));
    expect(await screen.findByRole('button', { name: /delete message/i })).toBeTruthy();
  });
});

describe('join page', () => {
  // React's use() reads an already-settled promise straight away; Next hands the page one like this.
  const settled = <T,>(v: T) => Object.assign(Promise.resolve(v), { status: 'fulfilled', value: v }) as Promise<T>;
  const mount = (code: string) => render(<JoinPage params={settled({ code })} />);
  it('asks a signed-out visitor to sign in and comes back to the invite afterwards', async () => {
    rows.user = null; mount('ABCD2345');
    const link = await screen.findByRole('link', { name: /sign in/i }); expect(link.getAttribute('href')).toBe('/auth/login?redirect=%2Fjoin%2FABCD2345');
  });
  it('shows who is inviting, joins, and opens the learner\'s own copy', async () => {
    respond = (url) => url.startsWith('/api/groups?') ? { json: { name: 'Bio crew', members: 3, owner: 'Ngozi', already: false } } : { status: 201, json: { project_id: 'mine-1', already: false } };
    mount('abcd-2345');
    expect(await screen.findByText(/Join Bio crew/)).toBeTruthy(); expect(screen.getByText(/Started by Ngozi · 3 members/)).toBeTruthy();
    expect(calls[0].url).toBe('/api/groups?code=ABCD2345');
    fireEvent.click(screen.getByRole('button', { name: /join the group/i }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/projects/mine-1?tab=group')); expect(calls[1].body).toEqual({ code: 'ABCD2345' });
  });
  it('says plainly when the code does not work, and shows a join error without leaving', async () => {
    respond = () => ({ status: 404, json: { error: 'That code is not valid' } }); mount('ABCD2345');
    expect(await screen.findByText(/does not work/i)).toBeTruthy(); cleanup();
    respond = (url) => url.startsWith('/api/groups?') ? { json: { name: 'Bio', members: 1, owner: 'N', already: false } } : { status: 403, json: { error: 'Your Free plan allows 5 projects.' } };
    mount('ABCD2345'); fireEvent.click(await screen.findByRole('button', { name: /join the group/i }));
    expect(await screen.findByText(/allows 5 projects/)).toBeTruthy(); expect(push).not.toHaveBeenCalled();
  });
  it('rejects a malformed code without calling the server', async () => {
    mount('nope'); expect(await screen.findByText(/does not work/i)).toBeTruthy(); expect(calls).toHaveLength(0);
  });
});
