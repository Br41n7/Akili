'use client';
import { useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';
import { formatDuration } from '@/lib/groups';
import { cn } from '@/lib/utils';

/**
 * Plays one recorded voice note. The actual audio is never public: the first press asks the server for a short-lived
 * signed link, then the hidden <audio> element plays it. If the link has expired, the next press asks again.
 */
export default function VoiceNote({ groupId, messageId, durationMs, mine }: { groupId: string; messageId: string; durationMs: number; mine?: boolean }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const wantPlay = useRef(false);

  // The element is rendered before a URL exists, so the first press can set the URL and play as soon as React updates it.
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !url || !wantPlay.current) return;
    wantPlay.current = false;
    el.play().then(() => setPlaying(true)).catch(() => { setPlaying(false); setError('That voice note could not be played.'); });
  }, [url]);

  useEffect(() => () => { try { audioRef.current?.pause(); } catch { /* already gone */ } }, []);

  const toggle = async () => {
    setError('');
    const el = audioRef.current;
    if (!el) return;
    if (playing) { el.pause(); setPlaying(false); return; }
    if (!url) {
      setBusy(true);
      try {
        const res = await fetch(`/api/groups/${groupId}/audio?mid=${encodeURIComponent(messageId)}`);
        const j = await res.json().catch(() => ({}));
        if (!res.ok || !j.url) throw new Error(j.error || 'That voice note could not be played.');
        wantPlay.current = true; setUrl(j.url);
      } catch (e: any) {
        setError(e?.message || 'That voice note could not be played.');
      } finally { setBusy(false); }
      return;
    }
    try { await el.play(); setPlaying(true); } catch { setUrl(''); setError('That voice note could not be played.'); }
  };

  return (
    <div className={cn('flex min-w-[9rem] items-center gap-2', mine ? 'text-ink' : 'text-ink')}>
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink/10 text-ink hover:bg-ink/15 active:bg-ink/20 disabled:opacity-50"
      >
        {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="h-1.5 overflow-hidden rounded-full bg-ink/15" role="progressbar" aria-label="Voice note progress" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-ink/60 transition-[width]" style={{ width: `${progress}%` }} />
        </div>
        <p className={cn('mt-1 text-[11px]', error ? 'text-redpen' : 'text-muted')}>{error || `Voice note · ${formatDuration(durationMs)}`}</p>
      </div>
      <audio
        ref={audioRef}
        src={url || undefined}
        preload="none"
        className="hidden"
        onEnded={() => { setPlaying(false); setProgress(0); }}
        onPause={() => setPlaying(false)}
        onPlay={() => setPlaying(true)}
        onTimeUpdate={e => {
          const el = e.currentTarget;
          const total = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Math.max(0.001, durationMs / 1000);
          setProgress(Math.min(100, (el.currentTime / total) * 100));
        }}
        onError={() => { setPlaying(false); setUrl(''); setError('That voice note could not be played.'); }}
      />
    </div>
  );
}
