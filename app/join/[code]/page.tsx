'use client';
import { use, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, ErrorState, Skeleton, Surface, Wordmark } from '@/components/ui';
import { normaliseCode, validCode } from '@/lib/groups';

type Preview = { name: string; members: number; owner: string; already: boolean };

/** Where an invite link lands. Shows who is inviting, asks to confirm, then opens the learner's own copy of the project. */
export default function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = use(params);
  const code = normaliseCode(decodeURIComponent(raw));
  const router = useRouter();
  const [state, setState] = useState<'loading' | 'signin' | 'ready' | 'invalid' | 'off' | 'error'>('loading');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [joining, setJoining] = useState(false); const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!validCode(code)) { setState('invalid'); return; }
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { if (alive) setState('signin'); return; }
      try {
        const res = await fetch(`/api/groups?code=${code}`); const j = await res.json().catch(() => ({}));
        if (!alive) return;
        if (res.status === 404 && /switched off/i.test(j.error || '')) setState('off');
        else if (!res.ok) setState('invalid'); else { setPreview(j); setState('ready'); }
      } catch { if (alive) setState('error'); }
    })();
    return () => { alive = false; };
  }, [code]);

  const join = async () => {
    setJoining(true); setError('');
    try {
      const res = await fetch('/api/groups/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not join. Please try again.');
      router.push(`/projects/${j.project_id}?tab=group`);
    } catch (e: any) { setError(e?.message || 'Could not join. Please try again.'); setJoining(false); }
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 p-4">
      <div className="flex justify-center"><Wordmark /></div>
      {state === 'loading' && <Skeleton className="h-48 w-full" />}
      {state === 'error' && <ErrorState title="This invite did not load" message="Check your connection, then try again." onRetry={() => location.reload()} />}
      {(state === 'invalid' || state === 'off') && (
        <Surface className="space-y-3 p-6 text-center">
          <h1 className="text-xl font-extrabold">{state === 'off' ? 'Study groups are switched off' : 'This invite does not work'}</h1>
          <p className="text-sm text-muted">{state === 'off' ? 'Ask the site owner.' : 'The code may have been typed wrong, replaced by the group owner, or the group is not taking new members. Ask your classmate for a fresh link.'}</p>
          <Link href="/projects" className="inline-block text-sm font-semibold text-biro">Go to my projects</Link>
        </Surface>
      )}
      {state === 'signin' && (
        <Surface className="space-y-4 p-6 text-center">
          <h1 className="text-xl font-extrabold">You have been invited to a study group</h1>
          <p className="text-sm text-muted">Sign in or create a free account to join.</p>
          <Link href={`/auth/login?redirect=${encodeURIComponent(`/join/${code}`)}`} className="block"><Button block>Sign in</Button></Link>
          <Link href={`/auth/signup?redirect=${encodeURIComponent(`/join/${code}`)}`} className="block text-sm font-semibold text-biro">Create an account</Link>
        </Surface>
      )}
      {state === 'ready' && preview && (
        <Surface className="space-y-4 p-6 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-marker-wash"><Users size={22} /></span>
          <div>
            <h1 className="text-xl font-extrabold">{preview.already ? 'You are already in' : 'Join'} {preview.name}</h1>
            <p className="mt-1 text-sm text-muted">Started by {preview.owner} · {preview.members} member{preview.members === 1 ? '' : 's'}</p>
          </div>
          {!preview.already && <p className="text-sm text-muted">You get your own copy of the group&apos;s materials and course. Your quizzes, flashcards and progress stay private. The group sees your first name in the discussion.</p>}
          {error && <p className="text-sm text-redpen" role="alert">{error}</p>}
          <Button block onClick={join} loading={joining}>{preview.already ? 'Open my copy' : 'Join the group'}</Button>
        </Surface>
      )}
    </div>
  );
}
