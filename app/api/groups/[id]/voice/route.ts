import { NextRequest, NextResponse, after } from 'next/server';
import { fail, isUuid, membership, requireUser } from '@/lib/groups-server';
import { MESSAGES_PER_MINUTE, VOICE_LABEL, voiceProblem } from '@/lib/groups';
import { VOICE_BUCKET, voicePath } from '@/lib/group-voice';
import { notifyGroup } from '@/lib/group-notify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/**
 * Post a voice note. As with text, every check happens on the server: membership, rate, type, size and length.
 * The recording goes into the private group-voice bucket (never straight from the browser), then a normal
 * group_messages row points at it. A failed insert removes the uploaded object so nothing is left behind.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  const { user, db } = a;
  if (!isUuid(id)) return fail('Group not found.', 404);
  const m = await membership(db, id, user.id); if (!m) return fail('Group not found.', 404);

  let form: FormData;
  try { form = await req.formData(); } catch { return fail('That recording could not be read. Try again.', 400); }
  const file = form.get('audio');
  if (!(file instanceof File) || file.size === 0) return fail('Record a voice note first.', 400);

  const rawLesson = form.get('lesson_id');
  const lesson = typeof rawLesson === 'string' && rawLesson.length <= 100 && /^[\w.:-]+$/.test(rawLesson) ? rawLesson : null;
  if (rawLesson && !lesson) return fail('That lesson was not recognised.', 400);

  const duration = Number(form.get('duration_ms'));
  const problem = voiceProblem({ mime: file.type, size: file.size, duration_ms: duration });
  if (problem) return fail(problem, /over 3 MB/i.test(problem) ? 413 : 400);

  // One shared limit for text and voice, so a recording cannot be used to get around the message rate.
  const since = new Date(Date.now() - 60_000).toISOString();
  const { count } = await db.from('group_messages').select('id', { count: 'exact', head: true }).eq('group_id', id).eq('user_id', user.id).gte('created_at', since);
  if ((count ?? 0) >= MESSAGES_PER_MINUTE) return fail('You are sending messages very fast. Wait a moment.', 429);

  const bytes = Buffer.from(await file.arrayBuffer());
  const messageId = crypto.randomUUID();
  const path = voicePath(id, user.id, messageId, file.type);
  const upload = await db.storage.from(VOICE_BUCKET).upload(path, bytes, { contentType: file.type, upsert: false });
  if (upload.error) {
    console.error('[groups/voice]', upload.error.message);
    return fail(/bucket|not found/i.test(upload.error.message)
      ? 'Voice notes are not set up yet. Ask the site owner to run the latest database update.'
      : 'The recording could not be uploaded. Please try again.', 500);
  }

  const { data, error } = await db.from('group_messages').insert({
    id: messageId, group_id: id, lesson_id: lesson, user_id: user.id, display_name: m.display_name,
    content: VOICE_LABEL, kind: 'voice', audio_path: path, audio_duration_ms: Math.round(duration),
    audio_mime: file.type, audio_size: bytes.length,
  }).select().single();

  if (error || !data) {
    try { await db.storage.from(VOICE_BUCKET).remove([path]); } catch { /* orphaned audio is harmless */ }
    return fail('The voice note could not be sent. Please try again.', 500);
  }

  const { data: g } = await db.from('study_groups').select('name').eq('id', id).maybeSingle();
  const alert = () => notifyGroup(db, { id, name: (g as any)?.name || 'Study group' }, { id: user.id, display_name: m.display_name }, lesson);
  try { after(alert); } catch { await alert(); }
  return NextResponse.json({ message: data }, { status: 201 });
}
