import { NextRequest, NextResponse } from 'next/server';
import { fail, isUuid, membership, parseJson, requireUser } from '@/lib/groups-server';
import { threadOf } from '@/lib/groups';

export const dynamic = 'force-dynamic';

/** "I have read this thread up to now." Body: { lesson_id? }. Feeds the unread badge and tells the alert logic you are looking at the chat. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  if (!isUuid(id)) return fail('Group not found.', 404);
  const m = await membership(a.db, id, a.user.id); if (!m) return fail('Group not found.', 404);
  const lesson = (await parseJson(req))?.lesson_id;
  if (lesson !== undefined && lesson !== null && !(typeof lesson === 'string' && lesson.length <= 100 && /^[\w.:-]+$/.test(lesson))) return fail('That lesson was not recognised.', 400);
  const { error } = await a.db.from('group_reads').upsert({ group_id: id, user_id: a.user.id, thread: threadOf(lesson), last_read_at: new Date().toISOString() }, { onConflict: 'group_id,user_id,thread' });
  if (error) return fail('Could not save that.', 500);
  return NextResponse.json({ ok: true });
}
