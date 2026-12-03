'use client';
import { useT } from '@/components/I18n';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { BookOpen, ChevronRight, LogOut, Plus, Settings, Trash2, Upload, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import NewProjectSheet from '@/components/NewProjectSheet';
import { Button, Chip, ConfirmDialog, EmptyState, ErrorState, IconButton, ListSkeleton, Surface, TextInput, Wordmark } from '@/components/ui';
import { levelLabel, levelOf, projectChips, projectSubject, type ProjectRecord } from '@/lib/project-context';
import { formatDate } from '@/lib/utils';
import { normaliseCode, validCode } from '@/lib/groups';

/** For a classmate's code, typed or pasted (a full invite link works too). */
function JoinWithCode() {
  const router = useRouter();
  const [open, setOpen] = useState(false); const [value, setValue] = useState('');
  if (process.env.NEXT_PUBLIC_EDVANCE_GROUPS === 'false') return null;
  const code = normaliseCode(value.split('/').pop() || '');
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-biro"><Users size={16} /> Have a study group code?</button>;
  return (
    <Surface className="flex items-center gap-2 p-3">
      <TextInput value={value} onChange={e => setValue(e.target.value)} placeholder="Paste the invite link or code" aria-label="Study group code" className="flex-1" />
      <Button onClick={() => router.push(`/join/${code}`)} disabled={!validCode(code)}>Join</Button>
    </Surface>
  );
}

export default function ProjectsPage() {
  const { t } = useT();
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [showNew, setShowNew] = useState(false);
  const [toDelete, setToDelete] = useState<ProjectRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push('/auth/login'); return; }
      const { data, error } = await supabase.from('projects').select('*').eq('user_id', user.id).order('created_at', { ascending: false });
      if (error) throw error;
      setProjects((data as ProjectRecord[]) || []);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [router]);

  useEffect(() => { load(); }, [load]);

  const confirmDelete = async () => {
    if (!toDelete?.id) return;
    setDeleting(true);
    const { error } = await supabase.from('projects').delete().eq('id', toDelete.id);
    setDeleting(false);
    if (error) { toast.error('Could not delete the project. Try again.'); return; }
    setProjects(p => p.filter(x => x.id !== toDelete.id));
    setToDelete(null);
    toast.success('Project deleted');
  };

  const signOut = async () => { await supabase.auth.signOut(); router.push('/'); };

  return (
    <div className="min-h-dvh pb-28 sm:pb-12">
      <header className="pt-safe sticky top-0 z-40 border-b border-rule bg-chalk/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <Wordmark />
          <div className="flex items-center gap-1">
            <Button className="hidden sm:inline-flex" size="sm" onClick={() => setShowNew(true)}><Plus size={16} /> {t('projects.new')}</Button>
            <Link href="/settings" aria-label={t('common.settings')} className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-ink/5 active:bg-ink/10"><Settings size={19} /></Link>
            <IconButton label={t('projects.signOut')} onClick={signOut}><LogOut size={19} /></IconButton>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 px-4 pt-6">
        <div>
          <h1 className="text-[1.75rem] font-extrabold leading-tight tracking-tight">{t('projects.title')}</h1>
          <p className="mt-1 text-sm text-muted">One project for each subject or course you are working on.</p>
        </div>

        <JoinWithCode />

        {status === 'loading' && <ListSkeleton rows={3} />}

        {status === 'error' && <ErrorState title="Your projects did not load" message="Check your connection, then try again." onRetry={load} />}

        {status === 'ready' && projects.length === 0 && (
          <EmptyState
            icon={<BookOpen size={22} />}
            title="Start your first project"
            action={<Button onClick={() => setShowNew(true)}><Plus size={17} /> {t('projects.new')}</Button>}
          >
            Pick your level, add your notes, and Edvance builds lessons, quizzes and mock exams from them.
          </EmptyState>
        )}

        {status === 'ready' && projects.length > 0 && (
          <ul className="space-y-3">
            {projects.map(p => {
              const chips = projectChips(p);
              const subject = projectSubject(p);
              return (
                <li key={p.id}>
                  <Surface className="flex items-stretch overflow-hidden">
                    <Link href={`/projects/${p.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-4 active:bg-chalk">
                      <div className="min-w-0 flex-1">
                        <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                          <Chip tone={levelOf(p) === 'secondary' ? 'marker' : 'biro'}>{levelLabel(p)}</Chip>
                          {p.source === 'pastq' && <Chip tone="tick">PastQ</Chip>}
                          {(p as any).group_id && <Chip tone="marker">Study group</Chip>}
                        </div>
                        <h2 className="truncate text-lg font-bold leading-snug">{p.name}</h2>
                        <p className="mt-0.5 truncate text-sm text-muted">
                          {[subject && subject !== p.name ? subject : '', ...chips].filter(Boolean).join(' · ') || `Added ${p.created_at ? formatDate(p.created_at) : ''}`}
                        </p>
                      </div>
                      <ChevronRight size={20} className="shrink-0 text-muted" aria-hidden="true" />
                    </Link>
                    <button
                      onClick={() => setToDelete(p)}
                      aria-label={`Delete ${p.name}`}
                      className="flex w-12 shrink-0 items-center justify-center border-l border-rule text-muted hover:text-redpen active:bg-redpen-wash"
                    >
                      <Trash2 size={17} />
                    </button>
                  </Surface>
                </li>
              );
            })}
          </ul>
        )}

        {status !== 'loading' && (
          <Surface className="flex flex-col gap-3 border-tick/30 bg-tick-wash p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-bold text-ink">Past questions for your exam</p>
              <p className="text-sm text-ink/70">Browse PastQ question banks here. Free ones import in one tap; paid ones you buy on PastQ and import here. Edvance then builds a course and topic analysis from them.</p>
            </div>
            <Link href="/pastq" className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-tick px-4 text-sm font-semibold text-white">
              <Upload size={16} /> Browse past questions
            </Link>
          </Surface>
        )}
      </main>

      {status === 'ready' && projects.length > 0 && (
        <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-chalk/95 p-3 backdrop-blur sm:hidden">
          <Button block onClick={() => setShowNew(true)}><Plus size={18} /> {t('projects.new')}</Button>
        </div>
      )}

      <NewProjectSheet
        open={showNew}
        onClose={() => setShowNew(false)}
        onCreated={p => { setShowNew(false); router.push(`/projects/${p.id}`); }}
      />

      <ConfirmDialog
        open={!!toDelete}
        title="Delete this project?"
        body={<>“{toDelete?.name}” and everything in it, including materials, lessons and results, will be removed. This cannot be undone.</>}
        confirmLabel="Delete project"
        danger
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}
