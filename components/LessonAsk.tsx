'use client';
import { useState } from 'react';
import { ChevronDown, MessageSquare } from 'lucide-react';
import ChatPanel from '@/components/ChatPanel';
import { Surface } from '@/components/ui';
import { useT } from '@/components/I18n';

interface Props { projectId: string; userId: string; region: string; persona: string; courseId?: string; lesson: { id: string; title: string; content: string } }

/** "Have a question?" under a lesson. Closed by default so the lesson stays clean; the history is kept per lesson. */
export default function LessonAsk({ projectId, userId, region, persona, courseId, lesson }: Props) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  return (
    <Surface className="overflow-hidden">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex min-h-14 w-full items-center gap-3 px-4 text-left">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-biro-wash text-biro-dark"><MessageSquare size={18} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold">{t('ask.lessonTitle')}</span>
          <span className="block truncate text-xs text-muted">{t('ask.lessonCta')}</span>
        </span>
        <ChevronDown size={18} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
      </button>
      {open && (
        <div className="border-t border-rule">
          <ChatPanel projectId={projectId} userId={userId} region={region} persona={persona} lesson={{ key: `${courseId || 'course'}:${lesson.id}`, title: lesson.title, content: lesson.content }} />
        </div>
      )}
    </Surface>
  );
}
