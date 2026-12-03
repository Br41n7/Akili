import { NextRequest, NextResponse } from 'next/server';
import { fail, isUuid, membership, requireUser } from '@/lib/groups-server';

export const dynamic = 'force-dynamic';

/** Owner only: remove a member (?user=<id>). They keep their own copy of the project. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  const target = new URL(req.url).searchParams.get('user');
  if (!isUuid(id) || !isUuid(target)) return fail('Group not found.', 404);
  const me = await membership(a.db, id, a.user.id); if (!me) return fail('Group not found.', 404);
  if (me.role !== 'owner') return fail('Only the person who started the group can remove members.', 403);
  if (target === a.user.id) return fail('You cannot remove yourself. End the group instead.', 400);
  const them = await membership(a.db, id, target); if (!them) return fail('That person is not in the group.', 404);
  await a.db.from('group_members').delete().eq('group_id', id).eq('user_id', target);
  if (them.project_id) await a.db.from('projects').update({ group_id: null }).eq('id', them.project_id).eq('user_id', target);
  return NextResponse.json({ ok: true });
}
