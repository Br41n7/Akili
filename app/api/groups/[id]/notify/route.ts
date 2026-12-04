import { NextRequest, NextResponse } from 'next/server';
import { fail, isUuid, membership, parseJson, requireUser } from '@/lib/groups-server';

export const dynamic = 'force-dynamic';

/** Mute or unmute push alerts for this group. Body: { muted: boolean }. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  if (!isUuid(id)) return fail('Group not found.', 404);
  const m = await membership(a.db, id, a.user.id); if (!m) return fail('Group not found.', 404);
  const muted = (await parseJson(req))?.muted;
  if (typeof muted !== 'boolean') return fail('Say whether to mute.', 400);
  const { error } = await a.db.from('group_notify').upsert({ group_id: id, user_id: a.user.id, muted }, { onConflict: 'group_id,user_id' });
  if (error) return fail('Could not save that.', 500);
  return NextResponse.json({ ok: true, muted });
}
