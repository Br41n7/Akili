import { NextRequest, NextResponse } from 'next/server';
import { fail, isUuid, membership, requireUser } from '@/lib/groups-server';
import { VOICE_BUCKET } from '@/lib/group-voice';

export const dynamic = 'force-dynamic';

/**
 * A short-lived signed link to one voice note. Only a member of the group can ask for it, and the private bucket
 * is never exposed directly. The browser fetches this when the play button is pressed, not for every message.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  if (!isUuid(id)) return fail('Group not found.', 404);
  const m = await membership(a.db, id, a.user.id); if (!m) return fail('Group not found.', 404);

  const mid = new URL(req.url).searchParams.get('mid');
  if (!isUuid(mid)) return fail('Voice note not found.', 404);
  const { data } = await a.db.from('group_messages').select('id, audio_path').eq('id', mid).eq('group_id', id).maybeSingle();
  const path = (data as any)?.audio_path;
  if (typeof path !== 'string' || path.length < 4) return fail('Voice note not found.', 404);

  const { data: signed, error } = await a.db.storage.from(VOICE_BUCKET).createSignedUrl(path, 3600);
  if (error || !signed?.signedUrl) {
    console.error('[groups/audio]', error?.message);
    return fail('That voice note could not be played. Please try again.', 404);
  }
  return NextResponse.json({ url: signed.signedUrl, expires_in: 3600 }, { headers: { 'Cache-Control': 'private, no-store' } });
}
