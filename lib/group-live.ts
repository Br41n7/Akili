import { supabase } from '@/lib/supabase';

export interface LiveMessage { id: string; group_id: string; user_id: string; display_name: string; content: string; created_at: string; lesson_id?: string | null; kind?: 'text' | 'voice'; audio_path?: string | null; audio_duration_ms?: number | null; audio_mime?: string | null }

/**
 * Live messages through Supabase Realtime. Members only: Realtime applies the same read rule as the table, so a person
 * outside the group never receives a row. Calls onInsert for each new message and onStatus(true/false) as the connection
 * comes and goes. If Realtime is unavailable (not switched on, offline, blocked, or an old client) it calls onStatus(false)
 * and the screens keep polling, so nothing depends on it. Returns a function that stops listening.
 * DELETE events are deliberately not used: Realtime cannot filter them by group, so deletions arrive with the next refresh.
 */
export function watchGroup(groupId: string, h: { onInsert: (m: LiveMessage) => void; onStatus?: (live: boolean) => void }): () => void {
  const client: any = supabase;
  if (!groupId || typeof client?.channel !== 'function') { h.onStatus?.(false); return () => {}; }
  let channel: any;
  try {
    // A unique name per listener: supabase-js reuses a channel with the same name, and a reused channel cannot take new handlers.
    channel = client.channel(`group:${groupId}:${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages', filter: `group_id=eq.${groupId}` }, (p: any) => { if (p?.new?.id) h.onInsert(p.new as LiveMessage); })
      .subscribe((status: string) => h.onStatus?.(status === 'SUBSCRIBED'));
  } catch { h.onStatus?.(false); return () => {}; }
  return () => { try { client.removeChannel(channel); } catch { /* already closed */ } };
}
