'use client';
import { useState } from 'react';
import { ChevronDown, Users } from 'lucide-react';
import GroupChat from '@/components/GroupChat';
import { Surface } from '@/components/ui';

/** "Discuss with your group" under a lesson. Closed by default; only shown when the project belongs to a study group. */
export default function LessonDiscussion({ groupId, userId, isOwner, lessonId, lessonTitle }: { groupId: string; userId: string; isOwner: boolean; lessonId: string; lessonTitle: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Surface className="overflow-hidden">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex min-h-14 w-full items-center gap-3 px-4 text-left">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-marker-wash text-ink"><Users size={18} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold">Discuss with your group</span>
          <span className="block truncate text-xs text-muted">Visible to everyone in the group · {lessonTitle}</span>
        </span>
        <ChevronDown size={18} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
      </button>
      {open && <div className="border-t border-rule"><GroupChat groupId={groupId} userId={userId} isOwner={isOwner} lessonId={lessonId} compact /></div>}
    </Surface>
  );
}
