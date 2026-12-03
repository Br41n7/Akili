'use client';
import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { callAIJSON, errorMessage, formatDate } from '@/lib/utils';
import { BookOpen, Download, LayoutTemplate, Trash2, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button, ConfirmDialog, EmptyState, ErrorState, Field, GeneratingPanel, ListSkeleton, Prose, Segmented, TextInput } from '@/components/ui';
import TeX from '@/components/Math';
import InfographicView from '@/components/InfographicView';
import { findFigure } from '@/lib/infographic-figure';
import { buildInfographicPrompt, infographicToMarkdown, type Infographic } from '@/lib/infographic';
import { ARTIFACT_KINDS, buildStudyGuidePrompt, fileNameFor, guideToMarkdown, type ArtifactKind, type StoredArtifact, type StudyGuide } from '@/lib/study-artifacts';

interface Props { projectId: string; userId: string; region: string; onGoToMaterials?: () => void }

import { DOC_COLUMNS, materialContext, materialSources } from '@/lib/material-context';
const MAX_CONTEXT = 14000;
/** One row per kind. Add a kind here (and in lib/study-artifacts.ts) and the picker, the empty state and the saved list all follow. */
const KINDS: Record<ArtifactKind, { label: string; make: string; busy: string; icon: React.ReactNode }> = {
  study_guide: { label: 'Study guide', make: 'Generate study guide', busy: 'Writing your study guide', icon: <BookOpen size={22} /> },
  infographic: { label: 'Infographic', make: 'Generate infographic', busy: 'Designing your infographic', icon: <LayoutTemplate size={22} /> },
};

function toMarkdown(x: StoredArtifact): string {
  return x.kind === 'study_guide' ? guideToMarkdown(x.content as StudyGuide) : infographicToMarkdown(x.content as Infographic);
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function GuideView({ g }: { g: StudyGuide }) {
  return (
    <article className="space-y-5">
      <header><h3 className="font-read text-xl font-bold">{g.title}</h3>{g.overview && <p className="mt-1 text-sm text-muted">{g.overview}</p>}</header>
      {g.sections.map((s, i) => (
        <section key={i} className="space-y-2 rounded-2xl border border-rule bg-paper p-4">
          <h4 className="font-bold">{s.heading}</h4>
          {s.summary && <Prose>{s.summary}</Prose>}
          {s.key_points.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm">{s.key_points.map((p, k) => <li key={k}>{p}</li>)}</ul>}
          {s.definitions.length > 0 && <dl className="space-y-1 text-sm">{s.definitions.map((d, k) => <div key={k}><dt className="inline font-bold">{d.term}: </dt><dd className="inline">{d.meaning}</dd></div>)}</dl>}
          {s.formulas.map((f, k) => (
            <div key={k} className="rounded-xl bg-chalk p-3 text-sm">
              {f.name && <p className="font-bold">{f.name}</p>}
              <TeX tex={f.latex} block />
              {f.explanation && <p className="text-muted">{f.explanation}</p>}
            </div>
          ))}
          {s.examples.length > 0 && <div className="text-sm"><p className="font-bold">Examples</p><ul className="list-disc pl-5">{s.examples.map((e, k) => <li key={k}>{e}</li>)}</ul></div>}
          {s.exam_tips.length > 0 && <div className="rounded-xl border border-marker/40 bg-marker/10 p-3 text-sm"><p className="font-bold">Exam tips</p><ul className="list-disc pl-5">{s.exam_tips.map((e, k) => <li key={k}>{e}</li>)}</ul></div>}
        </section>
      ))}
      {g.common_mistakes.length > 0 && <section className="rounded-2xl border border-redpen/30 p-4 text-sm"><h4 className="font-bold text-redpen">Common mistakes</h4><ul className="list-disc pl-5">{g.common_mistakes.map((e, k) => <li key={k}>{e}</li>)}</ul></section>}
      {g.quick_revision.length > 0 && <section className="rounded-2xl border border-tick/40 p-4 text-sm"><h4 className="font-bold">Quick revision</h4><ul className="list-disc pl-5">{g.quick_revision.map((e, k) => <li key={k}>{e}</li>)}</ul></section>}
    </article>
  );
}

export function StudyTools({ projectId, userId, region, onGoToMaterials }: Props) {
  const [kind, setKind] = useState<ArtifactKind>('study_guide');
  const [topic, setTopic] = useState('');
  const [withFigure, setWithFigure] = useState(true);
  const [items, setItems] = useState<StoredArtifact[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<StoredArtifact | null>(null);

  const load = () => {
    setStatus('loading');
    supabase.from('study_artifacts').select('id, kind, title, content, created_at')
      .eq('project_id', projectId).eq('user_id', userId).in('kind', ARTIFACT_KINDS).order('created_at', { ascending: false })
      .then(({ data, error }) => { if (error) { setStatus('error'); return; } setItems((data || []) as StoredArtifact[]); setStatus('ready'); });
  };
  useEffect(load, [projectId, userId]);

  const loadContext = async (): Promise<string> => {
    const { data } = await supabase.from('documents').select(DOC_COLUMNS).eq('project_id', projectId).eq('user_id', userId).order('created_at', { ascending: true }).limit(30);
    // The topic picks the matching parts from ALL the uploaded files; with no topic, a sample from across them.
    return materialContext(materialSources(data as any), topic, MAX_CONTEXT);
  };

  const generate = async () => {
    setGenerating(true); setGenError('');
    try {
      const context = await loadContext();
      const t = topic.trim();
      const prompt = kind === 'study_guide' ? buildStudyGuidePrompt({ topic: t, context }) : buildInfographicPrompt({ topic: t, context });
      const content = await callAIJSON<{ title: string }>({ task: kind, prompt, region, projectId, validationType: kind, persona: 'friendly' });
      let figureNote = '';
      if (kind === 'infographic' && withFigure) {
        const f = await findFigure(content as unknown as Infographic, { projectId, region });
        (content as unknown as Infographic).figure = f.figure; figureNote = f.note;
      }
      const { data: row, error } = await supabase.from('study_artifacts')
        .insert({ project_id: projectId, user_id: userId, kind, title: content.title, content })
        .select('id, kind, title, content, created_at').single();
      if (error || !row) throw new Error('It was made but could not be saved. Please try again.');
      setItems(p => [row as StoredArtifact, ...p]);
      setOpenId((row as StoredArtifact).id);
      toast.success(`${KINDS[kind].label} ready`);
      if (figureNote) toast(figureNote);
    } catch (err) {
      setGenError(errorMessage(err, 'Could not generate that. Please try again.'));
    } finally { setGenerating(false); }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    const { error } = await supabase.from('study_artifacts').delete().eq('id', toDelete.id);
    if (error) { toast.error('Could not delete it.'); return; }
    setItems(p => p.filter(x => x.id !== toDelete.id));
    if (openId === toDelete.id) setOpenId(null);
    setToDelete(null);
  };

  const open = items.find(x => x.id === openId) || null;
  const shown = items.filter(x => x.kind === kind);

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <div className="space-y-3 rounded-2xl border border-rule bg-paper p-4">
        <Segmented<ArtifactKind> label="What to make" value={kind} onChange={k => { setKind(k); setOpenId(null); }} options={ARTIFACT_KINDS.map(k => ({ value: k, label: KINDS[k].label }))} />
        <Field label="Topic (optional)" htmlFor="st-topic">
          <TextInput id="st-topic" value={topic} onChange={e => setTopic(e.target.value)} placeholder="Leave blank to cover all your materials" maxLength={120} />
        </Field>
        {kind === 'infographic' && (
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={withFigure} onChange={e => setWithFigure(e.target.checked)} className="h-5 w-5" /> Add a figure when the topic suits one (uses one more AI request)</label>
        )}
        <Button block loading={generating} onClick={generate}><Sparkles size={16} /> {KINDS[kind].make}</Button>
        {genError && <p role="alert" className="text-sm text-redpen">{genError}</p>}
        {onGoToMaterials && <button className="text-xs text-muted underline" onClick={onGoToMaterials}>Add or change materials</button>}
      </div>

      {generating && <GeneratingPanel title={KINDS[kind].busy} steps={['Reading your materials', 'Organising the key ideas', 'Writing it out', 'Checking the result']} />}

      {open && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button className="text-sm font-bold text-biro" onClick={() => setOpenId(null)}>Close</button>
            <Button variant="quiet" onClick={() => download(fileNameFor(open.title), toMarkdown(open))}><Download size={16} /> Download</Button>
          </div>
          {open.kind === 'study_guide' ? <GuideView g={open.content as StudyGuide} /> : <InfographicView g={open.content as Infographic} />}
        </div>
      )}

      {!open && status === 'loading' && <ListSkeleton rows={2} />}
      {!open && status === 'error' && <ErrorState message="Your saved study material did not load." onRetry={load} />}
      {!open && status === 'ready' && shown.length === 0 && (
        <EmptyState icon={KINDS[kind].icon} title={`No ${KINDS[kind].label.toLowerCase()}s yet`}>
          Generate one above. It is saved here so you can come back to it.
        </EmptyState>
      )}
      {!open && status === 'ready' && shown.map(x => (
        <div key={x.id} className="flex items-center gap-2 rounded-2xl border border-rule bg-paper p-3">
          <button className="min-w-0 flex-1 text-left" onClick={() => setOpenId(x.id)}>
            <p className="truncate font-bold">{x.title}</p>
            <p className="text-xs text-muted">{formatDate(x.created_at)}</p>
          </button>
          <button aria-label={`Delete ${x.title}`} onClick={() => setToDelete(x)} className="flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:text-redpen"><Trash2 size={16} /></button>
        </div>
      ))}

      <ConfirmDialog open={!!toDelete} title="Delete this?" confirmLabel="Delete" danger onConfirm={confirmDelete} onCancel={() => setToDelete(null)} />
    </div>
  );
}

export default StudyTools;
