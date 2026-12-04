'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { tallyUnread, type Unread } from '@/lib/groups';
import { watchGroup } from '@/lib/group-live';

export const EMPTY_UNREAD: Unread = { general: 0, lessons: {}, total: 0 };
/** The project page provides this so deep screens (a lesson's discussion) can show their own count without asking again. */
export const UnreadContext = createContext<Unread>(EMPTY_UNREAD);
export const useUnread = () => useContext(UnreadContext);
/** Fired by a chat after it marks a thread read, so the badge drops straight away. */
export const READ_EVENT = 'edvance:group-read';
const REFRESH_MS = 60_000;

/** Unread counts for one group, kept fresh by live messages, a slow refresh, and the read event. Null group = nothing to count. */
export function useGroupUnread(groupId: string | null | undefined, userId: string | null | undefined): Unread {
  const [unread, setUnread] = useState<Unread>(EMPTY_UNREAD);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async () => {
    if (!groupId || !userId) { setUnread(EMPTY_UNREAD); return; }
    try {
      const [mem, reads] = await Promise.all([
        supabase.from('group_members').select('joined_at').eq('group_id', groupId).eq('user_id', userId).maybeSingle(),
        supabase.from('group_reads').select('thread, last_read_at').eq('group_id', groupId).eq('user_id', userId),
      ]);
      const joined = (mem.data as any)?.joined_at;
      if (!joined) { setUnread(EMPTY_UNREAD); return; }
      const { data } = await supabase.from('group_messages').select('user_id, lesson_id, created_at').eq('group_id', groupId).neq('user_id', userId).gt('created_at', joined).order('created_at', { ascending: false }).limit(300);
      setUnread(tallyUnread((data as any[]) || [], (reads.data as any[]) || [], joined, userId));
    } catch { /* keep the last count */ }
  }, [groupId, userId]);

  // Several events can arrive together; refresh once.
  const soon = useCallback(() => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => { void refresh(); }, 600); }, [refresh]);

  useEffect(() => {
    void refresh();
    if (!groupId || !userId) return;
    const poll = setInterval(() => { if (document.visibilityState !== 'hidden') void refresh(); }, REFRESH_MS);
    const stop = watchGroup(groupId, { onInsert: m => { if (m.user_id !== userId) soon(); } });
    window.addEventListener(READ_EVENT, soon);
    return () => { clearInterval(poll); stop(); window.removeEventListener(READ_EVENT, soon); if (timer.current) clearTimeout(timer.current); };
  }, [groupId, userId, refresh, soon]);

  return unread;
}
