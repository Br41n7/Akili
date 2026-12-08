import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeDb, uid } from './groups/fake';
import {
  MAX_VOICE_BYTES, MAX_VOICE_MS, VOICE_LABEL, audioExtension, firstUnreadIndex, formatDuration,
  isVoiceMime, pickRecorderMime, seenCount, seenLabel, voiceProblem,
} from '@/lib/groups';

// ── pure helpers ─────────────────────────────────────────────────────────────
describe('voice note helpers', () => {
  it('accepts the containers browsers actually record, with or without a codec', () => {
    for (const mime of ['audio/webm', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/mpeg', 'AUDIO/AAC']) {
      expect(isVoiceMime(mime), mime).toBe(true);
    }
    for (const mime of ['audio/wav', 'video/webm', 'application/octet-stream', '', null]) {
      expect(isVoiceMime(mime), String(mime)).toBe(false);
    }
  });

  it('maps a recorded type to the right file extension', () => {
    expect(audioExtension('audio/webm;codecs=opus')).toBe('webm');
    expect(audioExtension('audio/mp4')).toBe('m4a');
    expect(audioExtension('audio/mpeg')).toBe('mp3');
    expect(audioExtension('audio/ogg')).toBe('ogg');
    expect(audioExtension('')).toBe('webm');
  });

  it('lists what is wrong with a recording, and accepts a normal one', () => {
    expect(voiceProblem({ mime: 'audio/webm', size: 120_000, duration_ms: 30_000 })).toBeNull();
    expect(voiceProblem({ mime: 'audio/wav', size: 120_000, duration_ms: 30_000 })).toMatch(/format/);
    expect(voiceProblem({ mime: 'audio/webm', size: 0, duration_ms: 30_000 })).toMatch(/first/);
    expect(voiceProblem({ mime: 'audio/webm', size: MAX_VOICE_BYTES + 1, duration_ms: 30_000 })).toMatch(/3 MB/);
    expect(voiceProblem({ mime: 'audio/webm', size: 120_000, duration_ms: 0 })).toMatch(/too short/);
    expect(voiceProblem({ mime: 'audio/webm', size: 120_000, duration_ms: MAX_VOICE_MS + 1 })).toMatch(/2 minutes/);
    expect(voiceProblem({ mime: 'audio/webm', size: 'x', duration_ms: 'y' })).toMatch(/first/);
  });

  it('prefers Opus in WebM, falls back to whatever the browser supports, and handles a browser that throws', () => {
    expect(pickRecorderMime(t => t === 'audio/mp4')).toBe('audio/mp4');
    expect(pickRecorderMime(t => t.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
    expect(pickRecorderMime(() => false)).toBe('');
    expect(pickRecorderMime(() => { throw new Error('nope'); })).toBe('');
  });

  it('formats a recording timer as minutes and seconds', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(7_000)).toBe('0:07');
    expect(formatDuration(102_000)).toBe('1:42');
    expect(formatDuration(undefined)).toBe('0:00');
    expect(formatDuration(-5)).toBe('0:00');
  });
});

describe('seen receipts', () => {
  const at = '2026-12-01T11:00:00Z';
  it('counts another member as having seen a message when their marker is at or past it', () => {
    expect(seenCount([], at)).toBe(0);
    expect(seenCount(['2026-12-01T10:59:59Z'], at)).toBe(0);
    expect(seenCount(['2026-12-01T11:00:00Z'], at)).toBe(1);
    expect(seenCount(['2026-12-01T10:00:00Z', '2026-12-01T12:00:00Z', 'not a date'], at)).toBe(1);
    expect(seenCount(['2026-12-01T12:00:00Z', '2026-12-01T13:00:00Z'], at)).toBe(2);
  });

  it('says Sent, Seen by N, or Seen by everyone', () => {
    expect(seenLabel(0, 2)).toBe('Sent');
    expect(seenLabel(1, 2)).toBe('Seen by 1');
    expect(seenLabel(2, 2)).toBe('Seen by everyone');
    expect(seenLabel(3, 2)).toBe('Seen by everyone');
    expect(seenLabel(0, 0)).toBe('Sent');
  });

  it('finds where new messages from other people begin, and ignores your own and older ones', () => {
    const msgs = [
      { user_id: 'me', created_at: '2026-12-01T11:01:00Z' },
      { user_id: 'u2', created_at: '2026-12-01T11:00:00Z' },
      { user_id: 'u2', created_at: '2026-12-01T11:05:00Z' },
    ];
    expect(firstUnreadIndex(msgs, 'me', '2026-12-01T11:02:00Z')).toBe(2);
    expect(firstUnreadIndex(msgs, 'me', '2026-12-01T11:05:00Z')).toBe(-1);
    expect(firstUnreadIndex(msgs, 'me', null)).toBe(-1);
    expect(firstUnreadIndex(msgs, 'me', 'nonsense')).toBe(-1);
  });
});

// ── routes ───────────────────────────────────────────────────────────────────
let db: ReturnType<typeof makeDb>; let user: { id: string } | null;
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: (t: string) => db.client.from(t), get storage() { return db.storage; } },
}));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }) }));
vi.mock('@/lib/push', () => ({ pushConfigured: () => false, sendPush: async () => 'ok' }));

const OWNER = uid(), ALICE = uid(), BOB = uid(), OUTSIDER = uid(), G = uid(), PA = uid(), PB = uid();
const MSG_VOICE = uid();
const AUDIO_PATH = `${G}/${ALICE}/${MSG_VOICE}.webm`;
const ctx = (id: string = G) => ({ params: Promise.resolve({ id }) });
const jsonReq = (method: string, body?: any, url = 'http://x/api') =>
  new Request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }) as any;
const voiceReq = (audio?: { type?: string; bytes?: Uint8Array }, fields: Record<string, string> = { duration_ms: '5000' }) => {
  const form = new FormData();
  if (audio) form.append('audio', new File([(audio.bytes ?? new Uint8Array([1, 2, 3, 4])) as unknown as BlobPart], 'voice-note.webm', { type: audio.type ?? 'audio/webm' }));
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return new Request(`http://x/api/groups/${G}/voice`, { method: 'POST', body: form }) as any;
};
const seed = () => makeDb({
  profiles: [{ id: OWNER, full_name: 'Ngozi Eze' }, { id: ALICE, full_name: 'Alice Bello' }, { id: BOB, full_name: 'Bob Ade' }, { id: OUTSIDER, full_name: 'Out Sider' }],
  projects: [{ id: PA, user_id: ALICE, group_id: G }, { id: PB, user_id: BOB, group_id: G }],
  study_groups: [{ id: G, owner_id: OWNER, project_id: 'p0', name: 'Bio crew', invite_code: 'ABCD2345', invites_open: true }],
  group_members: [
    { group_id: G, user_id: OWNER, project_id: 'p0', role: 'owner', display_name: 'Ngozi' },
    { group_id: G, user_id: ALICE, project_id: PA, role: 'member', display_name: 'Alice' },
    { group_id: G, user_id: BOB, project_id: PB, role: 'member', display_name: 'Bob' }],
  group_messages: [
    { id: MSG_VOICE, group_id: G, lesson_id: null, user_id: ALICE, display_name: 'Alice', content: VOICE_LABEL, kind: 'voice', audio_path: AUDIO_PATH, audio_duration_ms: 9000, audio_mime: 'audio/webm', audio_size: 4, created_at: new Date().toISOString() }],
  group_reads: [], group_reports: [], group_bans: [], group_notify: [], push_subscriptions: [],
});
beforeEach(() => {
  db = seed(); user = { id: BOB }; delete process.env.NEXT_PUBLIC_EDVANCE_GROUPS;
  void db.storage.from('group-voice').upload(AUDIO_PATH, new Uint8Array([1, 2, 3, 4]), { contentType: 'audio/webm' });
});

describe('posting a voice note', () => {
  const post = async (req: any, as: string | null = BOB, id = G) => {
    user = as ? { id: as } : null;
    const { POST } = await import('@/app/api/groups/[id]/voice/route');
    return POST(req, ctx(id));
  };

  it('stores the recording and a message row, keeping the text label for reports', async () => {
    const res = await post(voiceReq({ bytes: new Uint8Array([9, 8, 7]) }, { duration_ms: '12000', lesson_id: 'm1-l1' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.message).toMatchObject({ group_id: G, user_id: BOB, content: VOICE_LABEL, kind: 'voice', audio_mime: 'audio/webm', audio_duration_ms: 12000, lesson_id: 'm1-l1' });
    const stored = db.tables.group_messages.find(m => m.user_id === BOB)!;
    expect(stored.audio_path).toMatch(new RegExp(`^${G}/${BOB}/.+\\.webm$`));
    expect(db.objects.get(`group-voice:${stored.audio_path}`)?.contentType).toBe('audio/webm');
  });

  it('refuses a stranger, a signed-out caller and a bad group id', async () => {
    expect((await post(voiceReq({}), OUTSIDER)).status).toBe(404);
    expect((await post(voiceReq({}), null)).status).toBe(401);
    expect((await post(voiceReq({}), BOB, 'not-a-uuid')).status).toBe(404);
  });

  it('rejects a missing, wrongly typed, oversized or overlong recording', async () => {
    expect((await post(voiceReq())).status).toBe(400);
    expect((await post(voiceReq({ type: 'audio/wav' }))).status).toBe(400);
    expect((await post(voiceReq({ bytes: new Uint8Array(MAX_VOICE_BYTES + 1) }))).status).toBe(413);
    expect((await post(voiceReq({}, { duration_ms: String(MAX_VOICE_MS + 1) }))).status).toBe(400);
    expect(db.tables.group_messages).toHaveLength(1);
  });

  it('shares the message rate limit, so a recording cannot get around it', async () => {
    for (let i = 0; i < 15; i++) db.tables.group_messages.push({ id: uid(), group_id: G, user_id: BOB, content: 'spam', created_at: new Date().toISOString() });
    expect((await post(voiceReq({}))).status).toBe(429);
  });

  it('removes the uploaded audio if the message row cannot be saved', async () => {
    db.failNext.push({ table: 'group_messages', op: 'insert' });
    const before = db.objects.size;
    expect((await post(voiceReq({}))).status).toBe(500);
    expect(db.objects.size).toBe(before);
  });
});

describe('playing a voice note', () => {
  const get = async (mid: string | null, as: string | null = BOB, id = G) => {
    user = as ? { id: as } : null;
    const { GET } = await import('@/app/api/groups/[id]/audio/route');
    return GET(jsonReq('GET', undefined, `http://x/api/groups/${id}/audio${mid ? `?mid=${mid}` : ''}`), ctx(id));
  };

  it('hands a member a short-lived link to the private object', async () => {
    const res = await get(MSG_VOICE); expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.url).toContain(`group-voice/${AUDIO_PATH}`);
    expect(body.expires_in).toBe(3600);
    expect(res.headers.get('cache-control')).toMatch(/no-store/);
  });

  it('refuses a stranger, a missing id, another group and a text message', async () => {
    expect((await get(MSG_VOICE, OUTSIDER)).status).toBe(404);
    expect((await get(null)).status).toBe(404);
    expect((await get(MSG_VOICE, BOB, uid())).status).toBe(404);
    const text = uid();
    db.tables.group_messages.push({ id: text, group_id: G, user_id: ALICE, content: 'hello', created_at: new Date().toISOString() });
    expect((await get(text)).status).toBe(404);
  });

  it('reports a storage failure without leaking the path', async () => {
    db.failStorage('sign');
    const res = await get(MSG_VOICE); expect(res.status).toBe(404);
    expect(JSON.stringify(await res.json())).not.toContain(AUDIO_PATH);
  });
});

describe('unread marker actions', () => {
  const read = async (body: any, as: string | null = BOB) => {
    user = as ? { id: as } : null;
    const { POST } = await import('@/app/api/groups/[id]/read/route');
    return POST(jsonReq('POST', body), ctx());
  };
  it('records the read marker for the thread', async () => {
    const res = await read({ lesson_id: 'm1-l1' }); expect(res.status).toBe(200);
    const row = db.tables.group_reads[0];
    expect(row).toMatchObject({ group_id: G, user_id: BOB, thread: 'm1-l1' });
    expect(Math.abs(Date.parse(row.last_read_at) - Date.now())).toBeLessThan(5000);
  });

  it('mark-unread leaves exactly the newest message from someone else unread', async () => {
    const older = '2026-12-01T11:00:00Z', newest = '2026-12-01T12:00:00Z';
    db.tables.group_messages = [
      { id: uid(), group_id: G, user_id: ALICE, content: 'older', created_at: older },
      { id: uid(), group_id: G, user_id: ALICE, content: 'newest from someone else', created_at: newest },
      { id: uid(), group_id: G, user_id: BOB, content: 'mine, newest of all', created_at: '2026-12-01T13:00:00Z' }];
    const res = await read({ mark_unread: true }); expect(res.status).toBe(200);
    expect((await res.json()).unread).toBe(1);
    const marker = db.tables.group_reads[0].last_read_at;
    expect(Date.parse(marker)).toBe(Date.parse('2026-12-01T12:00:00Z') - 1);
    expect(Date.parse(older)).toBeLessThan(Date.parse(marker));
  });

  it('does nothing surprising when nobody else has written', async () => {
    db.tables.group_messages = [];
    const res = await read({ mark_unread: true }); expect(res.status).toBe(200);
    expect((await res.json()).unread).toBe(0);
    expect(db.tables.group_reads).toHaveLength(0);
  });
});

describe('audio cleanup', () => {
  it('deleting a voice message also deletes the stored recording', async () => {
    user = { id: ALICE };
    const { DELETE } = await import('@/app/api/groups/[id]/messages/route');
    const res = await DELETE(jsonReq('DELETE', undefined, `http://x/api/groups/${G}/messages?mid=${MSG_VOICE}`), ctx());
    expect(res.status).toBe(200);
    expect(db.tables.group_messages.some(m => m.id === MSG_VOICE)).toBe(false);
    expect(db.objects.has(`group-voice:${AUDIO_PATH}`)).toBe(false);
  });

  it('blocking a member deletes all of their recordings', async () => {
    user = { id: OWNER };
    const { DELETE } = await import('@/app/api/groups/[id]/members/route');
    const res = await DELETE(jsonReq('DELETE', undefined, `http://x/api/groups/${G}/members?user=${ALICE}&block=1`), ctx());
    expect(res.status).toBe(200);
    expect(db.tables.group_members.some(m => m.user_id === ALICE)).toBe(false);
    expect(db.objects.has(`group-voice:${AUDIO_PATH}`)).toBe(false);
  });
});

describe('reporting a voice note', () => {
  it('snapshots the neutral label instead of an empty message', async () => {
    user = { id: BOB };
    const { POST } = await import('@/app/api/groups/[id]/reports/route');
    const res = await POST(jsonReq('POST', { message_id: MSG_VOICE, reason: 'off_topic' }), ctx());
    expect(res.status).toBe(201);
    expect(db.tables.group_reports[0]).toMatchObject({ message_id: MSG_VOICE, snapshot: VOICE_LABEL, reported_name: 'Alice' });
  });
});
