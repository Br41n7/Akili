'use client';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Check, CheckCheck, Flag, Loader2, Mic, Pause, Play, Send, Square, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { IconButton, TextArea } from '@/components/ui';
import { MAX_MESSAGE, MAX_VOICE_MS, REPORT_LABELS, REPORT_REASONS, audioExtension, firstUnreadIndex, formatDuration, pickRecorderMime, seenCount, seenLabel, threadOf, type ReportReason } from '@/lib/groups';
import { watchGroup } from '@/lib/group-live';
import { READ_EVENT } from '@/lib/use-group-unread';
import { cn } from '@/lib/utils';
import VoiceNote from '@/components/VoiceNote';

export interface GroupMessage {
  id: string; user_id: string; display_name: string; content: string; created_at: string; lesson_id?: string | null;
  kind?: 'text' | 'voice' | null; audio_path?: string | null; audio_duration_ms?: number | null; audio_mime?: string | null;
}
const POLL_MS = 8000;          // while live messages are not connected
const POLL_LIVE_MS = 30000;    // when they are: only to catch deletions and missed messages
const MARK_DELAY_MS = 1200;

export const timeLabel = (iso: string, now = Date.now()) => {
  const d = new Date(iso); if (Number.isNaN(+d)) return '';
  const mins = Math.round((now - +d) / 60000);
  if (mins < 1) return 'now'; if (mins < 60) return `${mins} min ago`; if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

interface Preview { blob: Blob; url: string; ms: number; mime: string }

/**
 * The group's discussion: the general thread (no lessonId) or the thread under one lesson.
 * Reads go straight to the database (members only, enforced by row security). New messages arrive live through Realtime when it is
 * connected; otherwise the thread refreshes every few seconds. Posting, deleting, reporting, voice notes and read markers go through the server.
 * `ownerId` is the group's owner (their messages cannot be reported: nobody could review them).
 */
export default function GroupChat({ groupId, userId, isOwner, ownerId, lessonId, compact }: { groupId: string; userId: string; isOwner: boolean; ownerId?: string; lessonId?: string; compact?: boolean }) {
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const bottom = useRef<HTMLDivElement>(null); const stick = useRef(true);
  const [live, setLive] = useState(false); const [reporting, setReporting] = useState<string | null>(null);
  const markTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Seen receipts: other members' read cursors for this thread, plus how many other people are in the group.
  const [seenCursors, setSeenCursors] = useState<string[]>([]);
  const [otherMembers, setOtherMembers] = useState(0);
  // The marker as it was when this thread opened, so the "New messages" line stays put for this visit.
  const [readBefore, setReadBefore] = useState<string | null>(null);
  const [readReady, setReadReady] = useState(false);
  const [markingUnread, setMarkingUnread] = useState(false);

  // Voice note recorder and preview.
  const [recording, setRecording] = useState(false);
  const [recordingMs, setRecordingMs] = useState(0);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const discardRef = useRef(false);
  const previewAudio = useRef<HTMLAudioElement | null>(null);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    try {
      let q = supabase.from('group_messages').select('*').eq('group_id', groupId);
      q = lessonId ? q.eq('lesson_id', lessonId) : q.is('lesson_id', null);
      const { data, error: e } = await q.order('created_at', { ascending: false }).limit(100);
      if (e || !Array.isArray(data)) return;
      setMessages(prev => { const fresh = (data as GroupMessage[]).slice().reverse(); const have = new Set(fresh.map(m => m.id)); return [...fresh, ...prev.filter(m => !have.has(m.id) && m.created_at > (fresh.at(-1)?.created_at || ''))]; });
    } catch { /* keep what is on screen */ } finally { setLoaded(true); }
  }, [groupId, lessonId]);

  // Seen receipts. The function returns only timestamps, never names, and only to a member of this group.
  const refreshSeen = useCallback(async () => {
    const client: any = supabase;
    if (typeof client?.rpc !== 'function') return;
    try {
      const { data } = await client.rpc('group_seen', { gid: groupId, thread_id: threadOf(lessonId) });
      if (Array.isArray(data)) setSeenCursors(data.map(String));
    } catch { /* no seen labels until the latest database update is applied */ }
  }, [groupId, lessonId]);

  // Capture the marker before the first mark-read call, so the "New messages" line is not erased by our own visit.
  useEffect(() => {
    let alive = true;
    setReadReady(false); setReadBefore(null); setSeenCursors([]); setOtherMembers(0);
    (async () => {
      try {
        const [mem, own, members] = await Promise.all([
          supabase.from('group_members').select('joined_at').eq('group_id', groupId).eq('user_id', userId).maybeSingle(),
          supabase.from('group_reads').select('last_read_at').eq('group_id', groupId).eq('user_id', userId).eq('thread', threadOf(lessonId)).maybeSingle(),
          supabase.from('group_members').select('user_id').eq('group_id', groupId),
        ]);
        if (!alive) return;
        setReadBefore((own as any)?.data?.last_read_at || (mem as any)?.data?.joined_at || null);
        setOtherMembers(((members as any)?.data || []).filter((x: any) => x.user_id !== userId).length);
      } catch { /* no divider or "everyone" count */ }
      finally { if (alive) setReadReady(true); }
    })();
    void refreshSeen();
    return () => { alive = false; };
  }, [groupId, lessonId, userId, refreshSeen]);

  useEffect(() => { setMessages([]); setLoaded(false); void load(); }, [load]);
  useEffect(() => {
    const tick = () => { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') { void load(); void refreshSeen(); } };
    const id = setInterval(tick, live ? POLL_LIVE_MS : POLL_MS); return () => clearInterval(id);
  }, [load, live, refreshSeen]);
  // Live messages. A message for another thread of this group is ignored here (it still counts toward the unread badge).
  useEffect(() => watchGroup(groupId, {
    onStatus: setLive,
    onInsert: m => {
      if ((lessonId ? m.lesson_id !== lessonId : !!m.lesson_id)) return;
      setMessages(p => (p.some(x => x.id === m.id) ? p : [...p, m]));
      void refreshSeen();
    },
  }), [groupId, lessonId, refreshSeen]);

  // Tell the server this thread is read, only while the page is visible, and not more than once per new message.
  const markRead = useCallback(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (markTimer.current) clearTimeout(markTimer.current);
    markTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/groups/${groupId}/read`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lesson_id: lessonId || undefined }) });
        if (res.ok) { window.dispatchEvent(new Event(READ_EVENT)); void refreshSeen(); }
      } catch { /* the next message or a revisit will try again */ }
    }, MARK_DELAY_MS);
  }, [groupId, lessonId, refreshSeen]);
  const newest = messages.length ? messages[messages.length - 1].id : '';
  const lastMarkedFor = useRef('');
  useEffect(() => { lastMarkedFor.current = ''; }, [groupId, lessonId]);
  useEffect(() => { if (readReady && loaded && newest && newest !== lastMarkedFor.current) { lastMarkedFor.current = newest; markRead(); } }, [readReady, loaded, newest, markRead]);
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') { void load(); void refreshSeen(); if (newest) markRead(); } };
    document.addEventListener('visibilitychange', onVisible);
    const onRead = () => { void refreshSeen(); };
    window.addEventListener(READ_EVENT, onRead);
    return () => { document.removeEventListener('visibilitychange', onVisible); window.removeEventListener(READ_EVENT, onRead); };
  }, [load, markRead, newest, refreshSeen]);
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

  /** Move this thread's marker to just before the newest message from someone else, so it shows one unread. */
  const markUnread = async () => {
    if (markingUnread) return;
    // A read that is already queued (the thread was just opened) would undo this immediately.
    if (markTimer.current) { clearTimeout(markTimer.current); markTimer.current = null; }
    setMarkingUnread(true); setError('');
    try {
      const res = await fetch(`/api/groups/${groupId}/read`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lesson_id: lessonId || undefined, mark_unread: true }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not mark this unread.');
      if (j.last_read_at) setReadBefore(String(j.last_read_at));
      window.dispatchEvent(new Event(READ_EVENT));
    } catch (e: any) { setError(e?.message || 'Could not mark this unread.'); }
    finally { setMarkingUnread(false); }
  };

  // ── Voice notes ─────────────────────────────────────────────────────────────
  function stopTracks() {
    try { streamRef.current?.getTracks().forEach(t => t.stop()); } catch { /* already stopped */ }
    streamRef.current = null;
  }
  function clearRecordingTimers() {
    if (tickRef.current) { clearInterval(tickRef.current); tickRef.current = null; }
    if (autoStopRef.current) { clearTimeout(autoStopRef.current); autoStopRef.current = null; }
  }
  function stopRecording() {
    clearRecordingTimers();
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch { /* already stopping */ } }
  }
  function cancelRecording() {
    discardRef.current = true;
    stopRecording();
    stopTracks();
    setRecording(false); setRecordingMs(0);
  }
  async function startRecording() {
    setVoiceError('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError('Voice notes are not supported in this browser.'); return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = pickRecorderMime(t => MediaRecorder.isTypeSupported(t));
      // A modest bitrate keeps two minutes well inside the 3 MB the server accepts. If a browser rejects the
      // options (some older Safari builds do), fall back to the plain constructor rather than losing the recording.
      let rec: MediaRecorder;
      try {
        rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64_000 });
      } catch {
        try { rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); }
        catch { rec = new MediaRecorder(stream); }
      }
      chunksRef.current = []; discardRef.current = false;
      rec.ondataavailable = e => { if (e.data && e.data.size) chunksRef.current.push(e.data); };
      rec.onstop = () => {
        clearRecordingTimers();
        if (!mounted.current) { chunksRef.current = []; return; }
        const ms = Math.max(1, Date.now() - startedAt.current);
        const type = rec.mimeType || mime || 'audio/webm';
        stopTracks();
        setRecording(false); setRecordingMs(0);
        if (discardRef.current) { discardRef.current = false; chunksRef.current = []; return; }
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];
        setPreview({ blob, url: URL.createObjectURL(blob), ms, mime: type });
      };
      recorderRef.current = rec; streamRef.current = stream;
      startedAt.current = Date.now(); setRecordingMs(0); setRecording(true);
      rec.start(250);
      tickRef.current = setInterval(() => setRecordingMs(Date.now() - startedAt.current), 250);
      autoStopRef.current = setTimeout(() => stopRecording(), MAX_VOICE_MS);
    } catch (e: any) {
      clearRecordingTimers();
      stopTracks();
      recorderRef.current = null;
      setRecording(false); setRecordingMs(0);
      setVoiceError(e?.name === 'NotAllowedError' || e?.name === 'SecurityError'
        ? 'Allow the microphone to record a voice note.'
        : 'The microphone could not be opened.');
    }
  }
  function discardPreview() {
    try { previewAudio.current?.pause(); } catch { /* not playing */ }
    if (preview) URL.revokeObjectURL(preview.url);
    setPreview(null); setPreviewPlaying(false);
  }
  async function togglePreview() {
    const el = previewAudio.current; if (!el) return;
    if (previewPlaying) { el.pause(); setPreviewPlaying(false); return; }
    try { await el.play(); setPreviewPlaying(true); } catch { setVoiceError('That recording could not be played.'); }
  }
  async function sendVoice() {
    if (!preview || voiceBusy) return;
    setVoiceBusy(true); setVoiceError('');
    try {
      const form = new FormData();
      form.append('audio', preview.blob, `voice-note.${audioExtension(preview.mime)}`);
      form.append('duration_ms', String(Math.round(preview.ms)));
      if (lessonId) form.append('lesson_id', lessonId);
      const res = await fetch(`/api/groups/${groupId}/voice`, { method: 'POST', body: form });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'The voice note could not be sent.');
      stick.current = true;
      setMessages(p => (p.some(m => m.id === j.message.id) ? p : [...p, j.message]));
      URL.revokeObjectURL(preview.url); setPreview(null); setPreviewPlaying(false);
      void refreshSeen();
    } catch (e: any) { setVoiceError(e?.message || 'The voice note could not be sent.'); }
    finally { setVoiceBusy(false); }
  }

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; discardRef.current = true; stopRecording(); stopTracks(); };
  }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  const unreadAt = firstUnreadIndex(messages, userId, readBefore);

  return (
    <div className="flex flex-col">
      {messages.length > 0 && (
        <div className="flex justify-end px-4 pt-2">
          <button type="button" onClick={markUnread} disabled={markingUnread}
            className="rounded-full px-2 py-1 text-[11px] font-semibold text-muted hover:bg-ink/5 hover:text-ink disabled:opacity-50">
            {markingUnread ? 'Marking…' : 'Mark unread'}
          </button>
        </div>
      )}
      <div className={cn('space-y-3 overflow-y-auto p-4', compact ? 'max-h-80' : 'max-h-[28rem]')} aria-live="polite">
        {!loaded && <p className="text-sm text-muted">Loading…</p>}
        {loaded && messages.length === 0 && <p className="py-4 text-center text-sm text-muted">{lessonId ? 'No one has asked about this lesson yet. Start the discussion.' : 'No messages yet. Say hello to your group.'}</p>}
        {messages.map((m, i) => {
          const mine = m.user_id === userId;
          const seen = mine ? seenCount(seenCursors, m.created_at) : 0;
          return (
            <Fragment key={m.id}>
              {i === unreadAt && (
                <div role="separator" aria-label="New messages" className="flex items-center gap-2 py-0.5">
                  <span className="h-px flex-1 bg-rule" />
                  <span className="rounded-full bg-marker-wash px-2 py-0.5 text-[11px] font-bold text-ink">New messages</span>
                  <span className="h-px flex-1 bg-rule" />
                </div>
              )}
              <div className={cn('flex flex-col', mine ? 'items-end' : 'items-start')}>
                <p className="mb-0.5 text-xs text-muted"><b className="text-ink">{mine ? 'You' : m.display_name}</b> · {timeLabel(m.created_at)}</p>
                <div className="flex max-w-[92%] items-start gap-1">
                  {m.kind === 'voice' || m.audio_path ? (
                    <div className={cn('rounded-2xl px-3 py-2 text-sm', mine ? 'bg-biro-wash text-ink' : 'bg-chalk text-ink')}>
                      <VoiceNote groupId={groupId} messageId={m.id} durationMs={Number(m.audio_duration_ms) || 0} mine={mine} />
                    </div>
                  ) : (
                    <p className={cn('whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm', mine ? 'bg-biro-wash text-ink' : 'bg-chalk text-ink')}>{m.content}</p>
                  )}
                  {(mine || isOwner) && <IconButton label="Delete message" onClick={() => remove(m.id)} className="h-9 w-9 shrink-0 text-muted"><Trash2 size={14} /></IconButton>}
                  {!mine && m.user_id !== ownerId && <IconButton label="Report message" onClick={() => setReporting(r => (r === m.id ? null : m.id))} aria-expanded={reporting === m.id} className="h-9 w-9 shrink-0 text-muted"><Flag size={14} /></IconButton>}
                </div>
                {mine && (
                  <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-muted" aria-label={seenLabel(seen, otherMembers)}>
                    {seen ? <CheckCheck size={12} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
                    {seenLabel(seen, otherMembers)}
                  </p>
                )}
                {reporting === m.id && (
                  <div role="group" aria-label="Why are you reporting this?" className="mt-1 flex max-w-[92%] flex-wrap gap-1.5">
                    {REPORT_REASONS.map(r => <button key={r} type="button" onClick={() => report(m.id, r)} className="min-h-9 rounded-full border border-rule bg-paper px-3 text-xs font-semibold hover:bg-chalk">{REPORT_LABELS[r]}</button>)}
                  </div>
                )}
              </div>
            </Fragment>
          );
        })}
        <div ref={bottom} />
      </div>
      {recording && (
        <div role="status" className="flex items-center gap-3 border-t border-rule bg-redpen-wash/40 px-3 py-2">
          <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-redpen" aria-hidden="true" />
          <span className="flex-1 text-xs font-semibold text-ink">Recording {formatDuration(recordingMs)} <span className="font-normal text-muted">of {formatDuration(MAX_VOICE_MS)}</span></span>
          <button type="button" onClick={stopRecording} className="inline-flex min-h-9 items-center gap-1 rounded-full bg-ink px-3 text-xs font-semibold text-white"><Square size={12} aria-hidden="true" /> Stop</button>
          <IconButton label="Cancel recording" onClick={cancelRecording} className="h-9 w-9 text-muted"><X size={16} /></IconButton>
        </div>
      )}
      {preview && (
        <div className="flex items-center gap-2 border-t border-rule px-3 py-2">
          <IconButton label={previewPlaying ? 'Pause recording' : 'Play recording'} onClick={togglePreview} className="h-9 w-9 bg-ink/5">{previewPlaying ? <Pause size={16} /> : <Play size={16} />}</IconButton>
          <span className="flex-1 text-xs font-semibold text-ink">Voice note · {formatDuration(preview.ms)}</span>
          <IconButton label="Delete recording" onClick={discardPreview} className="h-9 w-9 text-muted"><Trash2 size={16} /></IconButton>
          <button type="button" onClick={sendVoice} disabled={voiceBusy} className="inline-flex min-h-9 items-center gap-1 rounded-full bg-ink px-3 text-xs font-semibold text-white disabled:opacity-50">
            {voiceBusy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Send size={14} aria-hidden="true" />} Send
          </button>
          <audio ref={previewAudio} src={preview.url} preload="metadata" className="hidden" onEnded={() => setPreviewPlaying(false)} onPause={() => setPreviewPlaying(false)} onPlay={() => setPreviewPlaying(true)} />
        </div>
      )}
      {(error || voiceError) && <p className="px-4 pb-1 text-xs text-redpen" role="alert">{error || voiceError}</p>}
      <div className="flex items-end gap-2 border-t border-rule p-3">
        <TextArea rows={1} value={text} maxLength={MAX_MESSAGE} onChange={e => setText(e.target.value)} aria-label="Write a message"
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
          placeholder={lessonId ? 'Ask your group about this lesson…' : 'Message your group…'} className="min-h-11 flex-1 resize-none" />
        {text.trim() ? (
          <IconButton label="Send message" onClick={send} disabled={busy} className="bg-ink text-white hover:bg-ink/90"><Send size={18} /></IconButton>
        ) : (
          <IconButton label="Record a voice note" onClick={startRecording} disabled={recording || voiceBusy || !!preview}
            className="bg-ink text-white hover:bg-ink/90"><Mic size={18} /></IconButton>
        )}
      </div>
    </div>
  );
}
