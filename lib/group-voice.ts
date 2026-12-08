import { supabaseAdmin } from '@/lib/supabase/admin';
import { audioExtension } from '@/lib/groups';

/** Private bucket for recorded voice notes. Created by migration 0023. Never exposed directly to the browser. */
export const VOICE_BUCKET = 'group-voice';

/** Where one recording lives: inside the group's folder, then the sender's, then a random id. */
export const voicePath = (groupId: string, userId: string, id: string, mime: string): string =>
  `${groupId}/${userId}/${id}.${audioExtension(mime)}`;

const usable = (path: unknown): path is string =>
  typeof path === 'string' && path.length > 3 && !path.includes('..');

/** Deletes stored recordings. Best effort: a missing bucket or a storage hiccup must never fail the request. */
export async function removeVoiceObjects(paths: unknown[]): Promise<void> {
  const clean = [...new Set(paths.filter(usable))];
  if (!clean.length) return;
  try { await supabaseAdmin.storage.from(VOICE_BUCKET).remove(clean); } catch { /* orphaned audio is harmless */ }
}

/** The audio paths attached to one member's messages in a group, before those messages are deleted. */
export async function voicePathsForUser(db: typeof supabaseAdmin, groupId: string, userId: string): Promise<string[]> {
  try {
    const { data } = await db.from('group_messages').select('audio_path').eq('group_id', groupId).eq('user_id', userId);
    return ((data as any[]) || []).map(row => row.audio_path).filter(usable);
  } catch { return []; }
}

/** Every recording in a group, before the group (and its messages) are deleted. */
export async function voicePathsForGroup(db: typeof supabaseAdmin, groupId: string): Promise<string[]> {
  try {
    const { data } = await db.from('group_messages').select('audio_path').eq('group_id', groupId);
    return ((data as any[]) || []).map(row => row.audio_path).filter(usable);
  } catch { return []; }
}

/** The audio path attached to one message, before deleting it. */
export async function voicePathForMessage(db: typeof supabaseAdmin, groupId: string, messageId: string): Promise<string | null> {
  try {
    const { data } = await db.from('group_messages').select('audio_path').eq('id', messageId).eq('group_id', groupId).maybeSingle();
    const path = (data as any)?.audio_path;
    return usable(path) ? path : null;
  } catch { return null; }
}
