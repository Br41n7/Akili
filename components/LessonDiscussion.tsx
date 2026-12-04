'use client';
import { useEffect, useState } from 'react';
import { ChevronDown, Users } from 'lucide-react';
import GroupChat from '@/components/GroupChat';
import NavBadge from '@/components/NavBadge';
import { Surface } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useUnread } from '@/lib/use-group-unread';

/**
 * "Discuss with your group" under a lesson. Closed by default; only shown when the project belongs to a study group.
 * Who owns the GROUP is read from the group itself: a classmate owns their own copy of the project, so the project's owner is not the group's.
 */
export default function LessonDiscussion({ groupId, userId, lessonId, lessonTitle }: { groupId: string; userId: string; lessonId: string; lessonTitle: string }) {
  const [open, setOpen] = useState(false);
  const [ownerId, setOwnerId] = useState<string | undefined>();
  const unread = useUnread().lessons[lessonId] ?? 0;
  useEffect(() => {
    let live = true;
    (async () => { try { const { data } = await supabase.from('study_groups').select('owner_id').eq('id', groupId).maybeSingle(); if (live) setOwnerId((data as any)?.owner_id); } catch { /* owner controls stay hidden */ } })();
    return () => { live = false; };
  }, [groupId]);
  return (
    <Surface className="overflow-hidden">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex min-h-14 w-full items-center gap-3 px-4 text-left">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-marker-wash text-ink"><Users size={18} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold">Discuss with your group</span>
          <span className="block truncate text-xs text-muted">Visible to everyone in the group · {lessonTitle}</span>
        </span>
        {!open && <NavBadge n={unread} />}
        <ChevronDown size={18} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
      </button>
      {open && <div className="border-t border-rule"><GroupChat groupId={groupId} userId={userId} isOwner={!!ownerId && ownerId === userId} ownerId={ownerId} lessonId={lessonId} compact /></div>}
    </Surface>
  );
}
