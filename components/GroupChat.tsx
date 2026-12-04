'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Flag, Send, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { IconButton, TextArea } from '@/components/ui';
import { MAX_MESSAGE, REPORT_LABELS, REPORT_REASONS, type ReportReason } from '@/lib/groups';
import { watchGroup } from '@/lib/group-live';
import { READ_EVENT } from '@/lib/use-group-unread';
import { cn } from '@/lib/utils';

export interface GroupMessage { id: string; user_id: string; display_name: string; content: string; created_at: string; lesson_id?: string | null }
const POLL_MS = 8000;          // while live messages are not connected
const POLL_LIVE_MS = 30000;    // when they are: only to catch deletions and missed messages
const MARK_DELAY_MS = 1200;

export const timeLabel = (iso: string, now = Date.now()) => {
  const d = new Date(iso); if (Number.isNaN(+d)) return '';
  const mins = Math.round((now - +d) / 60000);
  if (mins < 1) return 'now'; if (mins < 60) return `${mins} min ago`; if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

/**
 * The group's discussion: the general thread (no lessonId) or the thread under one lesson.
 * Reads go straight to the database (members only, enforced by row security). New messages arrive live through Realtime when it is
 * connected; otherwise the thread refreshes every few seconds. Posting, deleting, reporting and "I have read this" go through the server.
 * `ownerId` is the group's owner (their messages cannot be reported: nobody could review them).
 */
export default function GroupChat({ groupId, userId, isOwner, ownerId, lessonId, compact }: { groupId: string; userId: string; isOwner: boolean; ownerId?: string; lessonId?: string; compact?: boolean }) {
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const bottom = useRef<HTMLDivElement>(null); const stick = useRef(true);
  const [live, setLive] = useState(false); const [reporting, setReporting] = useState<string | null>(null);
  const markTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    const id = setInterval(tick, live ? POLL_LIVE_MS : POLL_MS); return () => clearInterval(id);
  }, [load, live]);
  // Live messages. A message for another thread of this group is ignored here (it still counts toward the unread badge).
  useEffect(() => watchGroup(groupId, {
    onStatus: setLive,
    onInsert: m => {
      if ((lessonId ? m.lesson_id !== lessonId : !!m.lesson_id)) return;
      setMessages(p => (p.some(x => x.id === m.id) ? p : [...p, m]));
    },
  }), [groupId, lessonId]);

  // Tell the server this thread is read, only while the page is visible, and not more than once per new message.
  const markRead = useCallback(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (markTimer.current) clearTimeout(markTimer.current);
    markTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/groups/${groupId}/read`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lesson_id: lessonId || undefined }) });
        if (res.ok) { window.dispatchEvent(new Event(READ_EVENT)); }
      } catch { /* the next message or a revisit will try again */ }
    }, MARK_DELAY_MS);
  }, [groupId, lessonId]);
  const newest = messages.length ? messages[messages.length - 1].id : '';
  const lastMarkedFor = useRef('');
  useEffect(() => { if (loaded && newest && newest !== lastMarkedFor.current) { lastMarkedFor.current = newest; markRead(); } }, [loaded, newest, markRead]);
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') { void load(); if (newest) markRead(); } };
    document.addEventListener('visibilitychange', onVisible); return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load, markRead, newest]);
  useEffect(() => () => { if (markTimer.current) clearTimeout(markTimer.current); }, []);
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
  const report = async (id: string, reason: ReportReason) => {
    setReporting(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/reports`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message_id: id, reason }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'The report could not be sent.');
      toast.success(j.already ? 'You already reported this message.' : 'Reported. The person who started the group will review it.');
    } catch (e: any) { toast.error(e?.message || 'The report could not be sent.'); }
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
                {!mine && m.user_id !== ownerId && <IconButton label="Report message" onClick={() => setReporting(r => (r === m.id ? null : m.id))} aria-expanded={reporting === m.id} className="h-9 w-9 shrink-0 text-muted"><Flag size={14} /></IconButton>}
              </div>
              {reporting === m.id && (
                <div role="group" aria-label="Why are you reporting this?" className="mt-1 flex max-w-[92%] flex-wrap gap-1.5">
                  {REPORT_REASONS.map(r => <button key={r} type="button" onClick={() => report(m.id, r)} className="min-h-9 rounded-full border border-rule bg-paper px-3 text-xs font-semibold hover:bg-chalk">{REPORT_LABELS[r]}</button>)}
                </div>
              )}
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
