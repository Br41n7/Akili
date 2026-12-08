import { NextRequest, NextResponse } from 'next/server';
import { fail, isUuid, membership, parseJson, requireUser } from '@/lib/groups-server';
import { REPORTS_PER_HOUR, VOICE_LABEL, cleanReason } from '@/lib/groups';
import { removeVoiceObjects, voicePathForMessage, voicePathsForUser } from '@/lib/group-voice';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** Report a message to the group's owner. Any member, once per message. The owner reads reports straight from the database (owner-only row security). */
export async function POST(req: NextRequest, { params }: Ctx) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  const { user, db } = a;
  if (!isUuid(id)) return fail('Group not found.', 404);
  const me = await membership(db, id, user.id); if (!me) return fail('Group not found.', 404);
  const body = await parseJson(req);
  if (!isUuid(body?.message_id)) return fail('Message not found.', 404);

  const { data: msg } = await db.from('group_messages').select('*').eq('id', body.message_id).eq('group_id', id).maybeSingle();
  const m = msg as any; if (!m) return fail('Message not found.', 404);
  if (m.user_id === user.id) return fail('That is your own message. You can delete it instead.', 400);
  const { data: g } = await db.from('study_groups').select('owner_id').eq('id', id).maybeSingle();
  if ((g as any)?.owner_id === m.user_id) return fail('That message is from the person who started the group, so there is nobody here to review it. Leave the group, or use Send feedback in Settings to tell us.', 400);

  const { data: dup } = await db.from('group_reports').select('id').eq('message_id', m.id).eq('reporter_id', user.id).maybeSingle();
  if (dup) return NextResponse.json({ ok: true, already: true });
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const { count } = await db.from('group_reports').select('id', { count: 'exact', head: true }).eq('reporter_id', user.id).gte('created_at', since);
  if ((count ?? 0) >= REPORTS_PER_HOUR) return fail('You have sent a lot of reports. Please wait a while.', 429);

  const { error } = await db.from('group_reports').insert({ group_id: id, message_id: m.id, reporter_id: user.id, reported_user_id: m.user_id, reported_name: m.display_name, snapshot: m.kind === 'voice' ? VOICE_LABEL : String(m.content).slice(0, 2000), reason: cleanReason(body?.reason) });
  if (error) return fail('The report could not be sent. Please try again.', 500);
  return NextResponse.json({ ok: true }, { status: 201 });
}

/** Owner only. Act on one report (?rid=<id>): dismiss it, delete the message, or remove and block the person. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  const { user, db } = a;
  const rid = new URL(req.url).searchParams.get('rid');
  if (!isUuid(id) || !isUuid(rid)) return fail('Report not found.', 404);
  const me = await membership(db, id, user.id); if (!me) return fail('Group not found.', 404);
  if (me.role !== 'owner') return fail('Only the person who started the group can review reports.', 403);
  const action = (await parseJson(req))?.action;
  if (!['dismiss', 'delete', 'block'].includes(action)) return fail('Choose dismiss, delete or block.', 400);

  const { data: r } = await db.from('group_reports').select('*').eq('id', rid).eq('group_id', id).maybeSingle();
  const rep = r as any; if (!rep) return fail('Report not found.', 404);

  if (action === 'block') {
    if (rep.reported_user_id === user.id) return fail('You cannot block yourself.', 400);
    const them = await membership(db, id, rep.reported_user_id);
    const voice = await voicePathsForUser(db, id, rep.reported_user_id);
    await db.from('group_bans').upsert({ group_id: id, user_id: rep.reported_user_id, display_name: rep.reported_name }, { onConflict: 'group_id,user_id' });
    if (them) {
      await db.from('group_members').delete().eq('group_id', id).eq('user_id', rep.reported_user_id);
      if (them.project_id) await db.from('projects').update({ group_id: null }).eq('id', them.project_id).eq('user_id', rep.reported_user_id);
    }
    await db.from('group_messages').delete().eq('group_id', id).eq('user_id', rep.reported_user_id);
    await db.from('group_reports').update({ status: 'resolved' }).eq('group_id', id).eq('reported_user_id', rep.reported_user_id);
    await removeVoiceObjects(voice);
  } else if (action === 'delete') {
    // Resolve every report on this message first: deleting it detaches them from it.
    if (rep.message_id) {
      const voice = await voicePathForMessage(db, id, rep.message_id);
      await db.from('group_reports').update({ status: 'resolved' }).eq('group_id', id).eq('message_id', rep.message_id);
      await db.from('group_messages').delete().eq('id', rep.message_id).eq('group_id', id);
      await removeVoiceObjects([voice]);
    } else await db.from('group_reports').update({ status: 'resolved' }).eq('id', rid).eq('group_id', id);
  } else {
    await db.from('group_reports').update({ status: 'resolved' }).eq('id', rid).eq('group_id', id);
  }
  return NextResponse.json({ ok: true, action });
}
