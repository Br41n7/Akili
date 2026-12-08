import { NextRequest, NextResponse } from 'next/server';
import { fail, isUuid, membership, parseJson, requireUser } from '@/lib/groups-server';
import { cleanGroupName, makeInviteCode } from '@/lib/groups';
import { removeVoiceObjects, voicePathsForGroup } from '@/lib/group-voice';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** Owner only: rename, open or close invites, or replace the invite code (the old code stops working). */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  if (!isUuid(id)) return fail('Group not found.', 404);
  const m = await membership(a.db, id, a.user.id); if (!m) return fail('Group not found.', 404);
  if (m.role !== 'owner') return fail('Only the person who started the group can change this.', 403);
  const body = (await parseJson(req)) || {}; const patch: Record<string, unknown> = {};
  if (typeof body.invites_open === 'boolean') patch.invites_open = body.invites_open;
  if (body.regenerate_code === true) patch.invite_code = makeInviteCode();
  if (body.name !== undefined) { const n = cleanGroupName(body.name); if (!n) return fail('Give the group a name of 2 to 60 characters.', 400); patch.name = n; }
  if (!Object.keys(patch).length) return fail('Nothing to change.', 400);
  await a.db.from('study_groups').update(patch).eq('id', id);
  const { data } = await a.db.from('study_groups').select('*').eq('id', id).maybeSingle();
  return NextResponse.json({ group: data });
}

/** Owner only: end the group. Everyone keeps their own copy of the project; the discussion is deleted. */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  if (!isUuid(id)) return fail('Group not found.', 404);
  const m = await membership(a.db, id, a.user.id); if (!m) return fail('Group not found.', 404);
  if (m.role !== 'owner') return fail('Only the person who started the group can end it.', 403);
  const voice = await voicePathsForGroup(a.db, id);
  await a.db.from('projects').update({ group_id: null }).eq('group_id', id);
  await a.db.from('study_groups').delete().eq('id', id);
  await removeVoiceObjects(voice);
  return NextResponse.json({ ok: true });
}
