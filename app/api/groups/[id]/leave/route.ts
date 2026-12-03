import { NextRequest, NextResponse } from 'next/server';
import { fail, isUuid, membership, requireUser } from '@/lib/groups-server';

export const dynamic = 'force-dynamic';

/** Leave a group. You keep your copy of the project; it just stops being linked to the group. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  if (!isUuid(id)) return fail('Group not found.', 404);
  const m = await membership(a.db, id, a.user.id); if (!m) return fail('Group not found.', 404);
  if (m.role === 'owner') return fail('You started this group, so you end it instead of leaving.', 400);
  await a.db.from('group_members').delete().eq('group_id', id).eq('user_id', a.user.id);
  if (m.project_id) await a.db.from('projects').update({ group_id: null }).eq('id', m.project_id).eq('user_id', a.user.id);
  return NextResponse.json({ ok: true });
}
