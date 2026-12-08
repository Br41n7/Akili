import { NextRequest, NextResponse, after } from 'next/server';
import { fail, isUuid, membership, parseJson, requireUser } from '@/lib/groups-server';
import { MESSAGES_PER_MINUTE, cleanMessage } from '@/lib/groups';
import { notifyGroup } from '@/lib/group-notify';
import { removeVoiceObjects } from '@/lib/group-voice';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** Post to the discussion. Reading is done by the screen directly, limited to members by the database rules. */
export async function POST(req: NextRequest, { params }: Ctx) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  const { user, db } = a;
  if (!isUuid(id)) return fail('Group not found.', 404);
  const m = await membership(db, id, user.id); if (!m) return fail('Group not found.', 404);
  const body = await parseJson(req);
  const content = cleanMessage(body?.content); if (!content) return fail('Write a message of up to 2,000 characters.', 400);
  const lesson = typeof body?.lesson_id === 'string' && body.lesson_id.length <= 100 && /^[\w.:-]+$/.test(body.lesson_id) ? body.lesson_id : null;
  if (body?.lesson_id && !lesson) return fail('That lesson was not recognised.', 400);

  const since = new Date(Date.now() - 60_000).toISOString();
  const { count } = await db.from('group_messages').select('id', { count: 'exact', head: true }).eq('group_id', id).eq('user_id', user.id).gte('created_at', since);
  if ((count ?? 0) >= MESSAGES_PER_MINUTE) return fail('You are sending messages very fast. Wait a moment.', 429);

  const { data, error } = await db.from('group_messages').insert({ group_id: id, lesson_id: lesson, user_id: user.id, display_name: m.display_name, content }).select().single();
  if (error || !data) return fail('The message could not be sent. Please try again.', 500);
  // Alert the others after the reply is sent, so posting is never slower because of push. Outside a request (tests) it just runs.
  const { data: g } = await db.from('study_groups').select('name').eq('id', id).maybeSingle();
  const alert = () => notifyGroup(db, { id, name: (g as any)?.name || 'Study group' }, { id: user.id, display_name: m.display_name }, lesson);
  try { after(alert); } catch { await alert(); }
  return NextResponse.json({ message: data }, { status: 201 });
}

/** Delete a message (?mid=<id>): your own, or any message if you started the group. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  const mid = new URL(req.url).searchParams.get('mid');
  if (!isUuid(id) || !isUuid(mid)) return fail('Message not found.', 404);
  const m = await membership(a.db, id, a.user.id); if (!m) return fail('Group not found.', 404);
  const { data: msg } = await a.db.from('group_messages').select('*').eq('id', mid).eq('group_id', id).maybeSingle();
  if (!msg) return fail('Message not found.', 404);
  if ((msg as any).user_id !== a.user.id && m.role !== 'owner') return fail('You can only delete your own messages.', 403);
  await a.db.from('group_messages').delete().eq('id', mid).eq('group_id', id);
  await removeVoiceObjects([(msg as any).audio_path]);
  return NextResponse.json({ ok: true });
}
