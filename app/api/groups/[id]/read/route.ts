import { NextRequest, NextResponse } from 'next/server';
import { fail, isUuid, membership, parseJson, requireUser } from '@/lib/groups-server';
import { threadOf } from '@/lib/groups';

export const dynamic = 'force-dynamic';

/**
 * "I have read this thread up to now." Body: { lesson_id? }. Feeds the unread badge and tells the alert logic you are looking at the chat.
 * With { mark_unread: true } it moves the marker to just before the latest message from someone else, so the thread shows one unread.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  if (!isUuid(id)) return fail('Group not found.', 404);
  const m = await membership(a.db, id, a.user.id); if (!m) return fail('Group not found.', 404);
  const body = await parseJson(req);
  const lesson = body?.lesson_id;
  if (lesson !== undefined && lesson !== null && !(typeof lesson === 'string' && lesson.length <= 100 && /^[\w.:-]+$/.test(lesson))) return fail('That lesson was not recognised.', 400);
  const thread = threadOf(lesson);

  if (body?.mark_unread === true) {
    let q = a.db.from('group_messages').select('created_at').eq('group_id', id).neq('user_id', a.user.id);
    q = lesson ? q.eq('lesson_id', lesson) : q.is('lesson_id', null);
    const { data } = await q.order('created_at', { ascending: false }).limit(1).maybeSingle();
    const latest = (data as any)?.created_at;
    if (!latest) return NextResponse.json({ ok: true, unread: 0 });
    // One millisecond before the newest message from someone else leaves exactly that message unread.
    const marker = new Date(Date.parse(latest) - 1).toISOString();
    const { error } = await a.db.from('group_reads').upsert({ group_id: id, user_id: a.user.id, thread, last_read_at: marker }, { onConflict: 'group_id,user_id,thread' });
    if (error) return fail('Could not save that.', 500);
    return NextResponse.json({ ok: true, unread: 1, last_read_at: marker });
  }

  const { error } = await a.db.from('group_reads').upsert({ group_id: id, user_id: a.user.id, thread, last_read_at: new Date().toISOString() }, { onConflict: 'group_id,user_id,thread' });
  if (error) return fail('Could not save that.', 500);
  return NextResponse.json({ ok: true });
}
