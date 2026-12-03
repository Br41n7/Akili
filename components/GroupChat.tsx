'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Send, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { IconButton, TextArea } from '@/components/ui';
import { MAX_MESSAGE } from '@/lib/groups';
import { cn } from '@/lib/utils';

export interface GroupMessage { id: string; user_id: string; display_name: string; content: string; created_at: string; lesson_id?: string | null }
const POLL_MS = 8000;

export const timeLabel = (iso: string, now = Date.now()) => {
  const d = new Date(iso); if (Number.isNaN(+d)) return '';
  const mins = Math.round((now - +d) / 60000);
  if (mins < 1) return 'now'; if (mins < 60) return `${mins} min ago`; if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

/**
 * The group's discussion: the general thread (no lessonId) or the thread under one lesson.
 * Reads go straight to the database (members only, enforced by row security) and refresh every few seconds while the page is open.
 * Posting and deleting go through the server, which checks membership and limits.
 */
export default function GroupChat({ groupId, userId, isOwner, lessonId, compact }: { groupId: string; userId: string; isOwner: boolean; lessonId?: string; compact?: boolean }) {
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const bottom = useRef<HTMLDivElement>(null); const stick = useRef(true);

  const load = useCallback(async () => {
    try {
      let q = supabase.from('group_messages').select('id, user_id, display_name, content, created_at, lesson_id').eq('group_id', groupId);
      q = lessonId ? q.eq('lesson_id', lessonId) : q.is('lesson_id', null);
      const { data, error: e } = await q.order('created_at', { ascending: false }).limit(100);
      if (e || !Array.isArray(data)) return;
      setMessages(prev => { const fresh = (data as GroupMessage[]).slice().reverse(); const have = new Set(fresh.map(m => m.id)); return [...fresh, ...prev.filter(m => !have.has(m.id) && m.created_at > (fresh.at(-1)?.created_at || ''))]; });
    } catch { /* keep what is on screen */ } finally { setLoaded(true); }
  }, [groupId, lessonId]);

  useEffect(() => { setMessages([]); setLoaded(false); void load(); }, [load]);
  useEffect(() => {
    const tick = () => { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') void load(); };
    const id = setInterval(tick, POLL_MS); return () => clearInterval(id);
  }, [load]);
  useEffect(() => { if (stick.current) bottom.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }); }, [messages]);

  const send = async () => {
    const content = text.trim(); if (!content || busy) return;
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/groups/${groupId}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content, lesson_id: lessonId || undefined }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'The message could not be sent.');
      stick.current = true; setMessages(p => (p.some(m => m.id === j.message.id) ? p : [...p, j.message])); setText('');
    } catch (e: any) { setError(e?.message || 'The message could not be sent.'); } finally { setBusy(false); }
  };
  const remove = async (id: string) => {
    const keep = messages; setMessages(p => p.filter(m => m.id !== id));
    try { const res = await fetch(`/api/groups/${groupId}/messages?mid=${id}`, { method: 'DELETE' }); if (!res.ok) throw new Error('no'); }
    catch { setMessages(keep); setError('That message could not be deleted.'); }
  };

  return (
    <div className="flex flex-col">
      <div className={cn('space-y-3 overflow-y-auto p-4', compact ? 'max-h-80' : 'max-h-[28rem]')} aria-live="polite">
        {!loaded && <p className="text-sm text-muted">Loading…</p>}
        {loaded && messages.length === 0 && <p className="py-4 text-center text-sm text-muted">{lessonId ? 'No one has asked about this lesson yet. Start the discussion.' : 'No messages yet. Say hello to your group.'}</p>}
        {messages.map(m => {
          const mine = m.user_id === userId;
          return (
            <div key={m.id} className={cn('flex flex-col', mine ? 'items-end' : 'items-start')}>
              <p className="mb-0.5 text-xs text-muted"><b className="text-ink">{mine ? 'You' : m.display_name}</b> · {timeLabel(m.created_at)}</p>
              <div className="flex max-w-[92%] items-start gap-1">
                <p className={cn('whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm', mine ? 'bg-biro-wash text-ink' : 'bg-chalk text-ink')}>{m.content}</p>
                {(mine || isOwner) && <IconButton label="Delete message" onClick={() => remove(m.id)} className="h-9 w-9 shrink-0 text-muted"><Trash2 size={14} /></IconButton>}
              </div>
            </div>
          );
        })}
        <div ref={bottom} />
      </div>
      {error && <p className="px-4 pb-1 text-xs text-redpen" role="alert">{error}</p>}
      <div className="flex items-end gap-2 border-t border-rule p-3">
        <TextArea rows={1} value={text} maxLength={MAX_MESSAGE} onChange={e => setText(e.target.value)} aria-label="Write a message"
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
          placeholder={lessonId ? 'Ask your group about this lesson…' : 'Message your group…'} className="min-h-11 flex-1 resize-none" />
        <IconButton label="Send message" onClick={send} disabled={busy || !text.trim()} className="bg-ink text-white hover:bg-ink/90"><Send size={18} /></IconButton>
      </div>
    </div>
  );
}
