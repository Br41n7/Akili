'use client';
import { useEffect, useRef, useState } from 'react';
import { Download, Flag, ImageIcon } from 'lucide-react';
import { Button, Skeleton } from '@/components/ui';
import { errorMessage } from '@/lib/utils';
import { matchCurated } from '@/lib/visual/curated';
import { readStoredVisual, type StoredVisual } from '@/lib/visual/lesson';
import { requestLessonVisual, shouldConsiderVisual } from '@/lib/visual/planner';
import { recordVisualAnswer, weakConceptsForLesson } from '@/lib/visual/adaptive';
import VisualRenderer from './VisualRenderer';
import ReportDiagram, { reportBody } from '@/components/ReportDiagram';
import { sendFeedback } from '@/components/FeedbackForm';
import { FigureCard, useMatchingFigures } from '@/components/LessonFigures';
import { StaticVisual } from './VisualRenderer';
import { pictureName, saveBlob } from '@/lib/download';

interface Props {
  lesson: any;
  projectId: string; userId: string; region: string; persona: string; userGroqKey?: string; level?: string;
  /** Saves the result into the lesson (courses.modules). Failure to save is not an error for the learner. */
  onPersist: (lessonId: string, visual: StoredVisual) => void | Promise<void>;
}

// Set NEXT_PUBLIC_AKILI_AUTO_VISUALS=false to ask learners before spending an AI request.
const AUTO = process.env.NEXT_PUBLIC_AKILI_AUTO_VISUALS !== 'false';

/**
 * Sits between the lesson explanation and the rest of the lesson. Renders nothing at all unless a
 * valid diagram exists, so lessons without a visual, and any failure here, look exactly like before.
 */
export default function LessonVisual({ lesson, projectId, userId, region, persona, userGroqKey, level, onPersist }: Props) {
  const stored = readStoredVisual(lesson);
  const [phase, setPhase] = useState<'idle' | 'loading' | 'failed' | 'declined'>('idle');
  const [reported, setReported] = useState<'no' | 'sending' | 'sent' | 'error'>('no');
  const [capturing, setCapturing] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const captureRef = useRef<HTMLDivElement>(null);
  const matching = useMatchingFigures(projectId, lesson.content || '');
  const [error, setError] = useState('');
  const [simplifying, setSimplifying] = useState(false);
  const attempted = useRef<string | null>(null);

  const gate = shouldConsiderVisual(`${lesson.title}\n${(lesson.key_concepts || []).join(' ')}\n${lesson.content || ''}`);
  // A built-in diagram for a core topic beats an AI request: free, identical every time, flagged for review.
  const curated = stored?.status === 'ready' ? null : matchCurated(lesson.title, lesson.key_concepts || []);
  const eligible = !stored && !curated && gate.consider;

  const plan = async (simplify = false) => {
    const weak = await weakConceptsForLesson(projectId, userId, [lesson.title, ...(lesson.key_concepts || [])]);
    const decision = await requestLessonVisual({
      title: lesson.title, content: lesson.content || '', objectives: lesson.learning_objectives, keyConcepts: lesson.key_concepts,
      level, subjectHint: gate.subject, simplify: simplify || weak.length > 0, weakConcepts: weak,
      region, projectId, userGroqKey,
    });
    const created_at = new Date().toISOString();
    setPhase(decision.needs_visual ? 'idle' : 'declined');
    await onPersist(lesson.id, decision.needs_visual
      ? { status: 'ready', spec: decision.spec, created_at, simplified: simplify || weak.length > 0 }
      : { status: 'none', reason: decision.visual_reason, created_at });
  };

  const run = async () => {
    setPhase('loading'); setError('');
    try { await plan(); setPhase(p => (p === 'declined' ? p : 'idle')); setReported('no'); }
    catch (e) { setError(errorMessage(e, 'Could not prepare a diagram.')); setPhase('failed'); }
  };

  useEffect(() => {
    if (!curated || attempted.current === lesson.id) return;
    attempted.current = lesson.id;
    void onPersist(lesson.id, { status: 'ready', spec: curated, created_at: new Date().toISOString() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id, !!curated]);

  useEffect(() => {
    if (!AUTO || !eligible || attempted.current === lesson.id) return;
    attempted.current = lesson.id;
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id, eligible]);

  // Draws the diagram alone (no buttons or quiz) off-screen, then saves it as a picture.
  const download = async () => {
    setSaveErr(''); setCapturing(true);
    try {
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const node = captureRef.current; if (!node) throw new Error('not drawn');
      const { toBlob } = await import('html-to-image');
      const blob = await toBlob(node, { pixelRatio: 2, backgroundColor: '#FBFAF6', cacheBust: true }); if (!blob) throw new Error('empty');
      saveBlob(blob, pictureName(lesson.title));
    } catch { setSaveErr('Could not save the diagram as a picture on this device. Try a screenshot instead.'); }
    setCapturing(false);
  };
  const report = async () => {
    setReported('sending');
    const err = await sendFeedback(reportBody({ lessonId: lesson.id, title: lesson.title, type: 'could not be created', note: `Error shown to the learner: ${error || 'none'}`, page: typeof window !== 'undefined' ? window.location.pathname : undefined }));
    setReported(err ? 'error' : 'sent');
  };

  const shown = stored?.status === 'ready' ? stored.spec : curated;
  if (shown) {
    return (
      <>
      <VisualRenderer
        visualSpec={shown}
        ai={{ projectId, region, persona, userGroqKey }}
        onAnswer={(question, chosen, correct) => { void recordVisualAnswer({ userId, projectId, spec: shown, question, chosen, correct }); }}
        simplifying={simplifying}
        onSimplify={async () => {
          setSimplifying(true);
          try {
            const d = await requestLessonVisual({ title: lesson.title, content: lesson.content || '', objectives: lesson.learning_objectives, keyConcepts: lesson.key_concepts, level, subjectHint: gate.subject, simplify: true, weakConcepts: [shown.topic], region, projectId, userGroqKey });
            if (d.needs_visual) await onPersist(lesson.id, { status: 'ready', spec: d.spec, created_at: new Date().toISOString(), simplified: true });
          } catch { /* keep the current diagram */ }
          setSimplifying(false);
        }}
      />
      <div className="mt-2 flex flex-wrap items-center gap-x-4">
        <button type="button" onClick={download} disabled={capturing} className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-biro disabled:opacity-60"><Download size={14} /> {capturing ? 'Saving…' : 'Download this diagram'}</button>
        <ReportDiagram lessonId={lesson.id} lessonTitle={lesson.title} diagramType={(shown as any)?.visual_type} />
      </div>
      {saveErr && <p className="text-xs text-redpen" role="alert">{saveErr}</p>}
      {capturing && <div aria-hidden="true" style={{ position: 'fixed', left: -10000, top: 0, width: 720 }}><div ref={captureRef} className="bg-paper p-4"><p className="mb-2 text-sm font-bold">{lesson.title}</p><StaticVisual visualSpec={shown} /></div></div>}
      </>
    );
  }

  // The gate is a cheap guess. A lesson it misses can still be drawn on request, at the cost of one AI request.
  const manualOnly = !stored && !curated && !gate.consider;
  if (!eligible && !manualOnly && stored?.status !== 'none') return null;
  if (phase === 'loading') return <div aria-busy="true" aria-label="Preparing a diagram"><Skeleton className="h-40 w-full" /></div>;
  if (phase === 'failed' || phase === 'declined' || (stored?.status === 'none' && phase === 'idle')) {
    const failed = phase === 'failed';
    return (
      <div className="space-y-3 rounded-xl bg-chalk p-3 text-sm" role="status" data-testid="visual-fallback">
        <p className="text-muted">{failed ? `${error || 'No diagram this time.'} The lesson is unaffected.` : 'Edvance did not draw a diagram for this lesson because the text explains it well. You can still ask for one.'}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="quiet" onClick={run}><ImageIcon size={16} /> {failed ? 'Try again' : 'Draw one anyway'}</Button>
          {failed && (reported === 'sent'
            ? <span className="text-xs text-tick">Thank you. We got your report.</span>
            : <Button variant="ghost" onClick={report} loading={reported === 'sending'}><Flag size={15} /> Report this problem</Button>)}
        </div>
        {failed && reported === 'error' && <p className="text-xs text-redpen" role="alert">The report could not be sent. Check your connection and tap again.</p>}
        {matching.length > 0
          ? <div><p className="text-xs font-bold text-muted">A picture from your own materials that fits this lesson:</p>{matching.slice(0, 3).map(f => <FigureCard key={f.id} fig={f} />)}</div>
          : failed && <p className="text-xs text-muted">No picture in your uploaded files matched this lesson. Pictures are found when a PDF, PowerPoint or Word file is uploaded.</p>}
      </div>
    );
  }
  if (manualOnly || !AUTO) return <Button variant="quiet" block onClick={run}><ImageIcon size={17} /> Draw a diagram for this lesson</Button>;
  return null;
}
