// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

type Row = Record<string, any>;
const rows: Record<string, Row[]> = { study_groups: [], group_members: [], group_messages: [], group_reads: [] };
let seenCursors: string[] = [];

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
  const client: any = {
    from,
    rpc: async (name: string) => name === 'group_seen' ? ({ data: seenCursors, error: null }) : ({ data: null, error: { message: 'unknown' } }),
  };
  return { supabase: client };
});
vi.mock('@/lib/group-live', () => ({ watchGroup: () => () => {} }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import GroupChat from '@/components/GroupChat';

let calls: { url: string; method: string; body: any }[] = []; let respond: (url: string, method: string, body: any) => { status?: number; json: any };
const now = () => new Date().toISOString();
const msg = (id: string, user_id: string, content: string, created_at = now(), extra: Row = {}) => ({
  id, group_id: 'g1', lesson_id: null, user_id, display_name: user_id === 'me' ? 'Ngozi' : user_id === 'u2' ? 'Alice' : 'Bola', content, created_at, ...extra,
});

beforeEach(() => {
  for (const k of Object.keys(rows)) rows[k] = [];
  rows.study_groups = [{ id: 'g1', name: 'Bio crew', invite_code: 'ABCD2345', invites_open: true, project_id: 'p1', owner_id: 'me' }];
  rows.group_members = [
    { group_id: 'g1', user_id: 'me', role: 'owner', display_name: 'Ngozi', joined_at: '2026-12-01T00:00:00Z' },
    { group_id: 'g1', user_id: 'u2', role: 'member', display_name: 'Alice', joined_at: '2026-12-01T00:00:00Z' },
    { group_id: 'g1', user_id: 'u3', role: 'member', display_name: 'Bola', joined_at: '2026-12-01T00:00:00Z' }];
  seenCursors = []; calls = []; respond = () => ({ json: {} });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => {
    const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, method: init?.method || 'GET', body });
    const r = respond(url, init?.method || 'GET', body);
    return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, json: async () => r.json };
  }));
  Element.prototype.scrollIntoView = () => {};
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

describe('seen receipts in the chat', () => {
  it('shows how many other members have read your message', async () => {
    seenCursors = ['2026-12-01T12:00:00Z'];
    rows.group_messages = [msg('m1', 'me', 'hello group', '2026-12-01T11:00:00Z')];
    render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" />);
    expect(await screen.findByText('Seen by 1')).toBeTruthy();
    expect(screen.queryByText('Seen by everyone')).toBeNull();
  });

  it('says Seen by everyone once every other member has read it, and Sent before anyone has', async () => {
    seenCursors = ['2026-12-01T12:00:00Z', '2026-12-01T12:30:00Z'];
    rows.group_messages = [msg('m1', 'me', 'read by all', '2026-12-01T11:00:00Z')];
    const { unmount } = render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" />);
    expect(await screen.findByText('Seen by everyone')).toBeTruthy();
    unmount();
    seenCursors = [];
    render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" />);
    expect(await screen.findByText('Sent')).toBeTruthy();
  });

  it('never shows a seen label under someone else\'s message', async () => {
    seenCursors = ['2026-12-01T12:00:00Z'];
    rows.group_messages = [msg('m1', 'u2', 'from Alice', '2026-12-01T11:00:00Z')];
    render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" />);
    await screen.findByText('from Alice');
    expect(screen.queryByText(/Seen by/)).toBeNull();
  });
});

describe('the new messages divider', () => {
  it('marks where messages you have not read begin', async () => {
    rows.group_reads = [{ group_id: 'g1', user_id: 'me', thread: '', last_read_at: '2026-12-01T11:02:00Z' }];
    rows.group_messages = [
      msg('old', 'u2', 'already read', '2026-12-01T11:00:00Z'),
      msg('new', 'u2', 'just arrived', '2026-12-01T11:05:00Z')];
    render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" />);
    expect(await screen.findByText('New messages')).toBeTruthy();
  });

  it('shows no divider when everything has been read', async () => {
    rows.group_reads = [{ group_id: 'g1', user_id: 'me', thread: '', last_read_at: '2026-12-01T12:00:00Z' }];
    rows.group_messages = [msg('old', 'u2', 'already read', '2026-12-01T11:00:00Z')];
    render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" />);
    await screen.findByText('already read');
    expect(screen.queryByText('New messages')).toBeNull();
  });

  it('Mark unread asks the server to move the marker and puts the divider back', async () => {
    const marker = '2026-12-01T11:04:59.999Z';
    rows.group_reads = [{ group_id: 'g1', user_id: 'me', thread: '', last_read_at: '2026-12-01T12:00:00Z' }];
    rows.group_messages = [msg('new', 'u2', 'just arrived', '2026-12-01T11:05:00Z')];
    respond = url => url.endsWith('/read') ? { json: { ok: true, unread: 1, last_read_at: marker } } : { json: {} };
    render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark unread' }));
    await waitFor(() => expect(calls.some(c => c.url === '/api/groups/g1/read' && c.body?.mark_unread === true)).toBe(true));
    expect(await screen.findByText('New messages')).toBeTruthy();
  });
});

describe('voice notes in the chat', () => {
  it('renders a recording with its length and fetches a private link on first play', async () => {
    rows.group_messages = [msg('v1', 'u2', 'Voice note', '2026-12-01T11:00:00Z', { kind: 'voice', audio_path: 'g1/u2/v1.webm', audio_duration_ms: 9000, audio_mime: 'audio/webm' })];
    respond = url => url.includes('/audio?mid=v1') ? { json: { url: 'https://storage.test/signed' } } : { json: {} };
    render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" />);
    expect(await screen.findByText('Voice note · 0:09')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Play voice note' }));
    await waitFor(() => expect(calls.some(c => c.url === '/api/groups/g1/audio?mid=v1')).toBe(true));
  });

  it('offers a microphone when the box is empty, and says so when the browser cannot record', async () => {
    render(<GroupChat groupId="g1" userId="me" isOwner ownerId="me" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Record a voice note' }));
    expect((await screen.findByRole('alert')).textContent || '').toMatch(/not supported|microphone could not be opened/i);
  });
});
