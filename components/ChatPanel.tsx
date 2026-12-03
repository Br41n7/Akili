'use client';
import { useT } from '@/components/I18n';
import type { MessageKey } from '@/lib/i18n/messages';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { callAI, callAIJSON, cn, errorMessage } from '@/lib/utils';
import { DOC_COLUMNS, materialContext, materialSources } from '@/lib/material-context';
import ConceptVisual from '@/components/visual/ConceptVisual';
import { compactLearnerContext, getLearnerContext, recordEvidence } from '@/lib/adaptive';
import { Brain, MessageSquare, Send, Trash2 } from 'lucide-react';
import { clearChat, loadChat, saveChatMessage } from '@/lib/chat-history';
import { Button, IconButton, OptionRow, Prose, Surface, TextArea, splitOption, type OptionState } from '@/components/ui';

/** Set when the panel sits under a lesson: its history is kept apart from Ask AI, and the lesson text leads the context. */
export interface LessonScope { key: string; title: string; content: string }
type Mode = 'ask' | 'simple' | 'shortcut';
interface Props { projectId: string; userId: string; region: string; persona: string; onGoToMaterials?: () => void; lesson?: LessonScope }

/** How each mode changes the answer. 'ask' adds nothing. */
export const MODE_RULES: Record<Mode, string> = {
  ask: '',
  simple: '\nANSWER STYLE: the student is stuck. Explain in the simplest everyday words, name the likely thing they are mixing up, give one short analogy, then end with ONE quick check question (no answer).',
  shortcut: '\nANSWER STYLE: the student wants a fast method. Give the quickest reliable method or memory trick, say when it works and when it does NOT, and show one short worked example. Never offer a shortcut that can give a wrong answer.',
};
interface Message { role: 'user' | 'ai'; text: string; failed?: boolean }
interface QuickQuestion { id: string; question: string; options: string[]; correct_answer: string; explanation: string; concept: string; cognitive_level: string }

export default function ChatPanel({ projectId, userId, region, persona, onGoToMaterials, lesson }: Props) {
  const lessonKey = lesson?.key;
  const [mode, setMode] = useState<Mode>('ask');
  const { t } = useT();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [noMaterials, setNoMaterials] = useState(false);
  const [practiceFor, setPracticeFor] = useState<number | null>(null);
  const [practice, setPractice] = useState<QuickQuestion[]>([]);
  const [practiceError, setPracticeError] = useState('');
  const [practiceAnswers, setPracticeAnswers] = useState<Record<string, string>>({});
  const [practiceChecked, setPracticeChecked] = useState<Record<string, boolean>>({});
  const [practiceSubmitted, setPracticeSubmitted] = useState(false);
  const [practiceLoading, setPracticeLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, practice]);

  // Bring back the saved conversation after a refresh. Anything typed while it loads stays after the old messages.
  useEffect(() => {
    let alive = true;
    setMessages([]); setPracticeFor(null); setPractice([]);
    loadChat(supabase, projectId, userId, lessonKey).then(old => { if (alive && old.length) setMessages(cur => [...old, ...cur]); });
    return () => { alive = false; };
  }, [projectId, userId, lessonKey]);

  const clear = async () => {
    if (!window.confirm(t('ask.clearConfirm'))) return;
    setMessages([]); setPracticeFor(null); setPractice([]);
    await clearChat(supabase, projectId, userId, lessonKey);
  };

  useEffect(() => {
    supabase.from('documents').select('id', { count: 'exact', head: true }).eq('project_id', projectId).eq('user_id', userId)
      .then(({ count }) => setNoMaterials(!count));
  }, [projectId, userId]);

  const send = async () => {
    const text = input.trim();
    if (!text || loading) return;
    const history = [...messages, { role: 'user' as const, text }];
    setMessages(history);
    void saveChatMessage(supabase, projectId, userId, { role: 'user', text }, lessonKey);
    setInput('');
    setLoading(true);

    try {
      const [{ data: docs }, { data: notes }, learner] = await Promise.all([
        supabase.from('documents').select(DOC_COLUMNS).eq('project_id', projectId).eq('user_id', userId).order('created_at', { ascending: false }).limit(30),
        supabase.from('notes').select('content, title').eq('project_id', projectId).eq('user_id', userId).order('created_at', { ascending: false }).limit(8),
        getLearnerContext(projectId, userId),
      ]);
      // The question picks the relevant parts from ALL the uploaded files (not just the first few pages of the newest ones).
      const fromFiles = materialContext(materialSources(docs as any), `${text} ${messages.slice(-2).map(m => m.text).join(' ')}`, lesson ? 4500 : 7500);
      const context = [
        lesson ? `[THE LESSON THE STUDENT IS READING: ${lesson.title}]\n${lesson.content.slice(0, 6000)}` : '',
        fromFiles,
        ...(notes || []).map(n => `[STUDENT NOTE: ${n.title || 'Untitled note'}]\n${n.content}`),
      ].filter(Boolean).join('\n\n').slice(0, 10500);
      const adaptive = compactLearnerContext(learner);
      const historyText = messages.slice(-6).map(m => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.text.slice(0, 1200)}`).join('\n');

      const prompt = `You are Edvance, an adaptive AI tutor. Answer the student's question using the project materials and the learner context below.

Project materials (the source of truth for this project):
${context || 'No materials or saved notes are available yet. Do not guess the course syllabus. Ask the learner to upload material or add a note; you may explain what information is needed, but do not generate course-specific claims or assessment questions.'}

Learner context (evidence, not absolute truth): ${JSON.stringify(adaptive)}

Conversation so far:
${historyText || 'No previous conversation.'}

Student question: ${text}
${lesson ? `\nThe student is reading the lesson "${lesson.title}" and is asking about it. Answer from the lesson first, then the other materials.\n` : ''}${MODE_RULES[mode]}

STRICT SCOPE AND LEVEL RULES:
- Answer from the project materials and saved notes first. Do not present facts beyond them as if they were taught in this course.
- If the answer requires information not covered by the supplied sources, say that the sources do not cover it and ask whether the learner wants a clearly labelled general explanation.
- Match vocabulary, depth, and examples to the learner's education level and class/year. Never give a Grade 8/JSS-level learner an advanced secondary or university-level answer or question.
- If a prerequisite is needed, explain only the minimum prerequisite in a clearly labelled short section.
- Teach for understanding, not just completion. If confused, simplify or check the prerequisite instead of adding unrelated detail. Do not mention internal mastery scores. Answer in markdown, using short paragraphs.`;

      const result = await callAI({ task: 'adaptive_tutor', prompt, region, persona, projectId });
      setMessages(p => [...p, { role: 'ai', text: result }]);
      void saveChatMessage(supabase, projectId, userId, { role: 'ai', text: result }, lessonKey);
    } catch (err) {
      setMessages(p => [...p, { role: 'ai', text: errorMessage(err, t('ask.error')), failed: true }]);
    } finally {
      setLoading(false);
    }
  };

  const startQuickCheck = async (messageIndex: number) => {
    const aiMessage = messages[messageIndex];
    if (!aiMessage) return;
    const precedingUser = [...messages.slice(0, messageIndex)].reverse().find(m => m.role === 'user');
    setPracticeFor(messageIndex);
    setPractice([]); setPracticeAnswers({}); setPracticeChecked({}); setPracticeSubmitted(false); setPracticeLoading(true); setPracticeError('');

    try {
      const learner = await getLearnerContext(projectId, userId);
      const adaptive = compactLearnerContext(learner);
      const prompt = `Create a 3-question quick understanding check based on this tutoring exchange.
Student question: ${precedingUser?.text || 'General study discussion'}
Tutor explanation: ${aiMessage.text}

Learner context: ${JSON.stringify(adaptive)}

The questions must test understanding, not copying sentences from the explanation. Progress from understanding to application/transfer. Include concept and cognitive_level for each question.
Return JSON: { "questions": [{ "id": string, "question": string, "options": ["A) ...","B) ...","C) ...","D) ..."], "correct_answer": "A"|"B"|"C"|"D", "explanation": string, "concept": string, "cognitive_level": string }] }`;
      const data = await callAIJSON<any>({ task: 'adaptive_quiz', prompt, region, persona, projectId, validationType: 'quick_check' });
      const questions: QuickQuestion[] = (Array.isArray(data?.questions) ? data.questions : []).slice(0, 3).map((raw: any, index: number) => {
        const options = Array.isArray(raw?.options) ? raw.options.map((value: unknown) => String(value)) : [];
        const rawAnswer = String(raw?.correct_answer ?? '').trim();
        const answerMatch = rawAnswer.match(/^([A-D])(?:[).:\-]|$)/i);
        const answerText = rawAnswer.replace(/^[A-D][).:\-]\s*/i, '').trim().toLowerCase();
        const answerFromText = options.find((option: string) => {
          const { letter, text } = splitOption(option);
          return option.trim().toLowerCase() === rawAnswer.toLowerCase() || text.trim().toLowerCase() === answerText;
        });
        const answerLetter = answerMatch?.[1]?.toUpperCase() || (answerFromText ? splitOption(answerFromText).letter : '');
        return {
          id: String(raw?.id || `quick-${messageIndex}-${index}`),
          question: String(raw?.question || ''),
          options,
          correct_answer: answerLetter,
          explanation: String(raw?.explanation || ''),
          concept: String(raw?.concept || 'Understanding check'),
          cognitive_level: String(raw?.cognitive_level || 'understanding'),
        };
      }).filter((q: QuickQuestion) => q.question && q.options.length >= 2 && /^[A-D]$/.test(q.correct_answer));
      if (!questions.length) throw new Error('The quick check returned questions in an unsupported format. Please try again.');
      setPractice(questions);
    } catch (err) {
      setPracticeError(errorMessage(err, 'Could not build a quick check.'));
    } finally {
      setPracticeLoading(false);
    }
  };

  const chooseQuickAnswer = async (question: QuickQuestion, letter: string) => {
    if (practiceChecked[question.id]) return;
    const nextAnswers = { ...practiceAnswers, [question.id]: letter };
    const nextChecked = { ...practiceChecked, [question.id]: true };
    setPracticeAnswers(nextAnswers);
    setPracticeChecked(nextChecked);

    const allAnswered = practice.every(q => nextChecked[q.id]);
    if (!allAnswered) return;

    setPracticeSubmitted(true);
    for (const q of practice) {
      try {
        await recordEvidence({
          userId, projectId, concept: q.concept || 'General', sourceType: 'practice',
          interactionType: q.cognitive_level || 'quick_check', prompt: q.question,
          learnerResponse: nextAnswers[q.id] || '', correctness: nextAnswers[q.id] === q.correct_answer,
          difficulty: 'adaptive', evidence: q.explanation,
        });
      } catch { /* progress tracking must never block the chat */ }
    }
  };

  return (
    <div className={cn('flex flex-col', !lesson && 'min-h-[calc(100dvh-116px)] md:min-h-[calc(100dvh-180px)]')}>
      <div className={cn('space-y-4 p-4', lesson ? 'max-h-[28rem] overflow-y-auto' : 'flex-1 overflow-y-auto')}>
        {messages.length > 0 && (
          <div className="flex justify-end">
            <button onClick={clear} className="inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-muted hover:text-redpen"><Trash2 size={13} /> {t('ask.clear')}</button>
          </div>
        )}
        {messages.length === 0 && (
          <div className={cn('flex h-full flex-col items-center justify-center gap-2 text-center', lesson ? 'py-6' : 'py-14')}>
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-biro-wash text-biro-dark"><MessageSquare size={22} /></span>
            <p className="font-bold text-ink">{lesson ? t('ask.lessonTitle') : t('ask.title')}</p>
            <p className="max-w-xs text-sm text-muted">{lesson ? t('ask.lessonHint') : t('ask.desc')}</p>
            {noMaterials && onGoToMaterials && (
              <Button variant="quiet" size="sm" className="mt-2" onClick={onGoToMaterials}>{t('exam.addFirst')}</Button>
            )}
          </div>
        )}

        {messages.map((msg, i) => (
          <div key={i} className={cn('flex', msg.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div className={cn('max-w-[86%] space-y-1.5', msg.role === 'ai' && 'w-full')}>
              {msg.role === 'user' ? (
                <div className="rounded-2xl rounded-br-md bg-biro px-4 py-2.5 font-read text-[15px] leading-relaxed text-white">{msg.text}</div>
              ) : msg.failed ? (
                <p className="rounded-2xl rounded-bl-md bg-redpen-wash px-4 py-2.5 text-sm text-redpen">{msg.text}</p>
              ) : (
                <div className="rounded-2xl rounded-bl-md border border-rule bg-paper px-4 py-3"><Prose className="text-[15px]">{msg.text}</Prose></div>
              )}

              {msg.role === 'ai' && !msg.failed && (
                <button onClick={() => startQuickCheck(i)} className="ml-1 inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-biro">
                  <Brain size={13} /> Check my understanding
                </button>
              )}
              {msg.role === 'ai' && !msg.failed && (
                <ConceptVisual compact concept={([...messages.slice(0, i)].reverse().find(m => m.role === 'user')?.text || 'this explanation').slice(0, 80)} text={msg.text} projectId={projectId} userId={userId} region={region} persona={persona} />
              )}

              {practiceFor === i && (
                <div className="space-y-2.5 pt-1">
                  {practiceLoading && <Surface className="p-3 text-sm text-muted">{t('ask.quickBuilding')}</Surface>}
                  {practiceError && <Surface className="border-redpen/30 p-3 text-sm text-redpen">{practiceError}</Surface>}
                  {practice.map((q, qi) => (
                    <Surface key={q.id} className="space-y-2 p-3.5">
                      <p className="text-xs font-semibold text-biro">{q.concept}</p>
                      <p className="font-read text-[15px] font-semibold leading-snug">{qi + 1}. {q.question}</p>
                      {q.options.map(opt => {
                        const { letter, text } = splitOption(opt);
                        const picked = practiceAnswers[q.id] === letter;
                        const checked = !!practiceChecked[q.id];
                        let state: OptionState = picked ? 'selected' : 'idle';
                        if (checked) state = letter === q.correct_answer ? (picked ? 'correct' : 'missed') : picked ? 'wrong' : 'idle';
                        return <OptionRow key={letter} letter={letter} text={text} state={state} disabled={checked} onClick={() => chooseQuickAnswer(q, letter)} />;
                      })}
                      {practiceChecked[q.id] && (
                        <div role="status" className={`rounded-lg p-2.5 text-sm ${practiceAnswers[q.id] === q.correct_answer ? 'bg-tick-wash text-tick' : 'bg-redpen-wash text-redpen'}`}>
                          <p className="font-bold">{practiceAnswers[q.id] === q.correct_answer ? 'Correct!' : `Not quite. Correct answer: ${q.correct_answer}.`}</p>
                          {q.explanation && <p className="mt-1 leading-relaxed text-ink">{q.explanation}</p>}
                        </div>
                      )}
                    </Surface>
                  ))}
                  {practice.length > 0 && !practiceSubmitted && (
                    <p className="text-xs text-muted">Choose an option for each question. Edvance will mark it immediately.</p>
                  )}
                  {practiceSubmitted && <p className="text-xs font-semibold text-tick">All answers checked and added to your learning profile.</p>}
                </div>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex items-center gap-2">
            <div className="rounded-2xl rounded-bl-md border border-rule bg-paper px-4 py-3">
              <span className="flex gap-1">
                {[0, 150, 300].map(d => <span key={d} className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted" style={{ animationDelay: `${d}ms` }} />)}
              </span>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className={cn('border-t border-rule bg-paper', !lesson && 'pb-safe sticky bottom-[64px] md:static')}>
      <div className="flex gap-1.5 overflow-x-auto px-3 pt-2.5 no-scrollbar" role="group" aria-label={t('ask.modes')}>
        {(['ask', 'simple', 'shortcut'] as Mode[]).map(m => (
          <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m}
            className={cn('min-h-9 shrink-0 rounded-full border px-3 text-xs font-semibold', mode === m ? 'border-biro bg-biro-wash text-biro-dark' : 'border-rule text-muted')}>
            {t(`ask.mode${m === 'ask' ? 'Ask' : m === 'simple' ? 'Simple' : 'Shortcut'}` as MessageKey)}
          </button>
        ))}
      </div>
      <div className="flex items-end gap-2 p-3">
        <TextArea
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder={lesson ? t('ask.lessonPlaceholder') : t('ask.title')}
          rows={1}
          className="max-h-28 resize-none py-2.5"
        />
        <IconButton label={t('ask.send')} onClick={send} disabled={!input.trim() || loading} className="bg-biro text-white hover:bg-biro-dark disabled:opacity-40"><Send size={18} /></IconButton>
      </div>
      </div>
    </div>
  );
}
