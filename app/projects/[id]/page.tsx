'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import {
  ArrowLeft, BarChart3, BookOpen, Brain, CalendarDays, Camera, FileText, Users, GraduationCap, HelpCircle, MessageSquare,
  MoreHorizontal, LayoutGrid, ShieldAlert, Sparkles, X, Zap, Image as ImageIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button, Chip, ErrorState, IconButton, Skeleton } from '@/components/ui';
import { levelLabel, levelOf, projectChips, projectSubject, type ProjectRecord } from '@/lib/project-context';
import CourseView from '@/components/CourseView';
import QuizMode from '@/components/QuizMode';
import ExamMode from '@/components/ExamMode';
import Flashcards from '@/components/Flashcards';
import StudyTools from '@/components/StudyTools';
import SnapSolve from '@/components/SnapSolve';
import AskAI from '@/components/AskAI';
import TopicAnalysis from '@/components/TopicAnalysis';
import Materials from '@/components/Materials';
import FiguresView from '@/components/FiguresView';
import LearningProgress from '@/components/LearningProgress';
import PlanView from '@/components/PlanView';
import ResearchLab from '@/components/ResearchLab';
import QuickNoteModal from '@/components/QuickNoteModal';
import ProjectSidebar from '@/components/ProjectSidebar';
import { useT } from '@/components/I18n';
import ProjectHome from '@/components/ProjectHome';
import type { MessageKey } from '@/lib/i18n/messages';
import GroupView from '@/components/GroupView';
import { FEATURES, enabled, primaryIds, resolveTab, type FeatureId } from '@/lib/features';
import NavBadge from '@/components/NavBadge';
import { UnreadContext, useGroupUnread } from '@/lib/use-group-unread';
import { groupsEnabled } from '@/lib/groups';

type Tab = FeatureId;

interface TabDef { id: Tab; label: string; icon: React.ComponentType<{ size?: number; strokeWidth?: number }>; desc: string }

/** Name, icon and one line for every feature. A Record, so TypeScript fails the build if a feature in lib/features.ts has no entry. */
const LOOK: Record<FeatureId, Omit<TabDef, 'id'>> = {
  home: { label: 'Home', icon: LayoutGrid, desc: 'Everything you can do in this project' },
  materials: { label: 'Materials', icon: FileText, desc: 'Notes and documents' },
  figures: { label: 'Figures', icon: ImageIcon, desc: 'Diagrams from your own materials' },
  course: { label: 'Course', icon: GraduationCap, desc: 'Lessons built from your materials' },
  quiz: { label: 'Quiz', icon: HelpCircle, desc: 'Practice that adapts to you' },
  exam: { label: 'Exam', icon: ShieldAlert, desc: 'Timed mock exam' },
  ask: { label: 'Ask AI', icon: MessageSquare, desc: 'Ask, get a simple explanation or a quick method' },
  flashcards: { label: 'Flashcards', icon: Sparkles, desc: 'Memory aids' },
  snap: { label: 'Snap & Solve', icon: Camera, desc: 'Photograph a question' },
  plan: { label: 'Plan', icon: CalendarDays, desc: 'Study timetable until your exam' },
  study: { label: 'Study', icon: BookOpen, desc: 'Study guides and infographics' },
  analysis: { label: 'Topic analysis', icon: BarChart3, desc: 'What comes up most' },
  progress: { label: 'Progress', icon: Brain, desc: 'Strong and weak concepts' },
  group: { label: 'Study group', icon: Users, desc: 'Study with classmates' },
  research: { label: 'Research', icon: Zap, desc: 'Editing and facts' },
};
const TABS: TabDef[] = enabled(FEATURES).map(f => ({ id: f.id, ...LOOK[f.id] }));

/** The tabs on the phone bottom bar (four slots plus "More"). Everything else lives under "More". */
const PRIMARY: Tab[] = primaryIds(FEATURES);

export default function ProjectPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.id as string;
  const { t: tr } = useT();

  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [user, setUser] = useState<{ id: string } | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [tab, setTab] = useState<Tab>('home');
  const [moreOpen, setMoreOpen] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [userGroqKey, setUserGroqKey] = useState<string | undefined>();

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const { data: { user: u } } = await supabase.auth.getUser();
      if (!u) { router.push('/auth/login'); return; }
      setUser(u);

      const [{ data: proj, error }, { data: prof }] = await Promise.all([
        supabase.from('projects').select('*').eq('id', projectId).eq('user_id', u.id).maybeSingle(),
        supabase.from('profiles').select('*').eq('id', u.id).maybeSingle(),
      ]);
      if (error) throw error;
      if (!proj) { router.push('/projects'); return; }
      setProject(proj as ProjectRecord);
      setProfile(prof);

      // Land on the course when there is one already (PastQ imports, or a course built earlier).
      const { data: course } = await supabase.from('courses').select('id').eq('project_id', projectId).limit(1).maybeSingle();
      // A link such as ?tab=flashcards (reminders, the import page) wins over the default landing tab.
      const wanted = new URLSearchParams(window.location.search).get('tab');
      const target = resolveTab(wanted);
      if (target) setTab(target);
      else if (course) setTab('course');
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [projectId, router]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    try { setUserGroqKey(JSON.parse(sessionStorage.getItem('akili_keys') || '{}').groqKey || undefined); } catch { /* ignore */ }
  }, []);

  useEffect(() => { window.scrollTo({ top: 0 }); }, [tab]);
  // Unread study-group messages (nothing when the project has no group or groups are switched off). Must stay above the early returns below.
  const unread = useGroupUnread(groupsEnabled() ? ((project as any)?.group_id ?? null) : null, user?.id ?? null);

  if (status === 'loading') {
    return (
      <div className="min-h-dvh">
        <div className="border-b border-rule bg-paper px-4 py-3"><Skeleton className="h-6 w-2/3" /></div>
        <div className="mx-auto max-w-3xl space-y-3 p-4"><Skeleton className="h-28 w-full" /><Skeleton className="h-28 w-full" /><Skeleton className="h-28 w-full" /></div>
      </div>
    );
  }

  if (status === 'error' || !project || !user) {
    return (
      <div className="mx-auto max-w-md p-4 pt-10">
        <ErrorState title="This project did not open" message="Check your connection, then try again." onRetry={load} />
        <Link href="/projects" className="mt-4 block text-center text-sm font-semibold text-biro">Back to projects</Link>
      </div>
    );
  }

  const region = profile?.region || 'Other';
  const persona = profile?.persona || 'friendly';
  const isPrimary = PRIMARY.includes(tab);
  const L = TABS.map(t => ({ ...t, label: tr(`tab.${t.id}` as MessageKey) === `tab.${t.id}` ? t.label : tr(`tab.${t.id}` as MessageKey), desc: tr(`tabdesc.${t.id}` as MessageKey) === `tabdesc.${t.id}` ? t.desc : tr(`tabdesc.${t.id}` as MessageKey) }));
  // A count per section (only 'group' has one today). Any section can get one by adding it here: the bars, sheet, sidebar and Home tiles all read it.
  const badges: Partial<Record<FeatureId, number>> = unread.total > 0 ? { group: unread.total } : {};
  const moreBadge = L.filter(t => !PRIMARY.includes(t.id)).reduce((n, t) => n + (badges[t.id] ?? 0), 0);
  const go = (id: string) => setTab(resolveTab(id) ?? 'home');
  const active = L.find(t => t.id === tab) ?? L[0];
  const chips = projectChips(project);
  const subject = projectSubject(project);

  return (
    <UnreadContext.Provider value={unread}>
    <div className="flex min-h-dvh">
      <ProjectSidebar items={L.map(t => ({ ...t, badge: badges[t.id] }))} active={tab} onSelect={go} projectName={project.name} />
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
      <header className="pt-safe sticky top-0 z-40 border-b border-rule bg-paper">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-1 px-2">
          <Link href="/projects" aria-label="Back to projects" className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-ink/5 active:bg-ink/10">
            <ArrowLeft size={20} />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px] font-bold leading-tight">{project.name}</h1>
            <p className="truncate text-xs text-muted">
              {[subject && subject !== project.name ? subject : '', ...chips].filter(Boolean).join(' · ') || levelLabel(project)}
            </p>
          </div>
          <Chip tone={levelOf(project) === 'secondary' ? 'marker' : 'biro'} className="mr-2 hidden xs:inline-flex sm:inline-flex">{levelLabel(project)}</Chip>
        </div>

        {/* Tablet and desktop: every tab in one row */}
        <nav aria-label="Project sections" className="no-scrollbar mx-auto hidden max-w-3xl gap-1 overflow-x-auto px-3 pb-2 md:flex lg:hidden">
          {L.map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              aria-current={tab === t.id ? 'page' : undefined}
              className={cn('flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold', tab === t.id ? 'bg-ink text-white' : 'text-ink hover:bg-ink/5')}
            >
              <t.icon size={15} /> {t.label} <NavBadge n={badges[t.id]} />
            </button>
          ))}
        </nav>

        {/* Phone: name the section when it lives under "More" */}
        {!isPrimary && (
          <div className="mx-auto flex max-w-3xl items-center gap-2 border-t border-rule px-4 py-2 md:hidden">
            <active.icon size={16} />
            <span className="text-sm font-bold">{active.label}</span>
            <span className="truncate text-xs text-muted">{active.desc}</span>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 pb-28 md:pb-10">
        {tab === 'home' && <ProjectHome projectId={projectId} userId={user.id} onGoTo={go} tools={Object.fromEntries(L.map(x => [x.id, { label: x.label, icon: x.icon, desc: x.desc, badge: badges[x.id] }]))} />}
        {tab === 'materials' && <Materials projectId={projectId} userId={user.id} />}
        {tab === 'figures' && <FiguresView projectId={projectId} />}
        {tab === 'course' && <CourseView projectId={projectId} userId={user.id} region={region} persona={persona} userGroqKey={userGroqKey} onGoToMaterials={() => setTab('materials')} onGoTo={go} />}
        {tab === 'analysis' && <TopicAnalysis projectId={projectId} examType={project.exam_board || project.exam_type || undefined} isSecondary={levelOf(project) === 'secondary'} />}
        {tab === 'plan' && <PlanView projectId={projectId} userId={user.id} onGoTo={go} />}
        {tab === 'progress' && <LearningProgress projectId={projectId} userId={user.id} onGoTo={go} />}
        {tab === 'quiz' && <QuizMode projectId={projectId} userId={user.id} region={region} persona={persona} onGoToMaterials={() => setTab('materials')} onGoTo={go} />}
        {tab === 'exam' && <ExamMode projectId={projectId} userId={user.id} region={region} persona={persona} onGoToMaterials={() => setTab('materials')} onGoTo={go} />}
        {tab === 'snap' && <SnapSolve projectId={projectId} region={region} />}
        {tab === 'study' && <StudyTools projectId={projectId} userId={user.id} region={region} onGoToMaterials={() => setTab('materials')} />}
        {tab === 'flashcards' && <Flashcards projectId={projectId} userId={user.id} region={region} />}
        {tab === 'group' && <GroupView projectId={projectId} userId={user.id} groupId={(project as any).group_id ?? null} onGroupChange={gid => setProject(p => (p ? ({ ...p, group_id: gid } as any) : p))} />}
        {tab === 'ask' && <AskAI projectId={projectId} userId={user.id} region={region} persona={persona} onGoToMaterials={() => setTab('materials')} />}
        {tab === 'research' && <ResearchLab projectId={projectId} userId={user.id} region={region} persona={persona} />}
      </main>

      <QuickNoteModal projectId={projectId} userId={user.id} />
      </div>

      {/* Phone: bottom bar */}
      <nav aria-label="Project sections" className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-paper md:hidden">
        <ul className="mx-auto grid max-w-3xl" style={{ gridTemplateColumns: `repeat(${PRIMARY.length + 1}, minmax(0, 1fr))` }}>
          {PRIMARY.map(id => {
            const t = L.find(x => x.id === id)!;
            const on = tab === id;
            return (
              <li key={id}>
                <button onClick={() => setTab(id)} aria-current={on ? 'page' : undefined} className="flex min-h-[58px] w-full flex-col items-center justify-center gap-0.5">
                  <span className={cn('relative flex h-7 w-12 items-center justify-center rounded-full transition-colors', on && 'bg-marker')}>
                    <t.icon size={20} strokeWidth={on ? 2.5 : 2} />
                    <NavBadge n={badges[t.id]} className="absolute -right-0.5 -top-1" />
                  </span>
                  <span className={cn('text-[11px]', on ? 'font-bold text-ink' : 'font-medium text-muted')}>{t.label}</span>
                </button>
              </li>
            );
          })}
          <li>
            <button onClick={() => setMoreOpen(true)} aria-haspopup="dialog" className="flex min-h-[58px] w-full flex-col items-center justify-center gap-0.5">
              <span className={cn('relative flex h-7 w-12 items-center justify-center rounded-full', !isPrimary && 'bg-marker')}>
                <MoreHorizontal size={20} strokeWidth={!isPrimary ? 2.5 : 2} />
                <NavBadge n={moreBadge} className="absolute -right-0.5 -top-1" />
              </span>
              <span className={cn('text-[11px]', !isPrimary ? 'font-bold text-ink' : 'font-medium text-muted')}>{tr('common.more')}</span>
            </button>
          </li>
        </ul>
      </nav>

      {moreOpen && (
        <div className="fixed inset-0 z-[60] flex items-end bg-ink/50 animate-fade md:hidden" onClick={() => setMoreOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="More sections" onClick={e => e.stopPropagation()} className="pb-safe w-full animate-sheet rounded-t-3xl bg-paper p-3">
            <div className="flex items-center justify-between px-2 pb-1 pt-1">
              <h2 className="text-base font-bold">{tr('common.more')}</h2>
              <IconButton label="Close" onClick={() => setMoreOpen(false)}><X size={20} /></IconButton>
            </div>
            <ul>
              {L.filter(t => !PRIMARY.includes(t.id)).map(t => (
                <li key={t.id}>
                  <button onClick={() => { setTab(t.id); setMoreOpen(false); }} className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 text-left active:bg-chalk">
                    <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl', tab === t.id ? 'bg-marker' : 'bg-chalk')}><t.icon size={19} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold">{t.label}</span>
                      <span className="block text-xs text-muted">{t.desc}</span>
                    </span>
                    <NavBadge n={badges[t.id]} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
    </UnreadContext.Provider>
  );
}
