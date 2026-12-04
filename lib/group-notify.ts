import { supabaseAdmin } from '@/lib/supabase/admin';
import { pushConfigured, sendPush } from '@/lib/push';
import { pushRecipients, pushText, threadOf } from '@/lib/groups';

/**
 * Server-only. Push an alert to group members about a new message. Best effort: it never throws and never blocks the sender.
 * Rules (lib/groups.ts, tested): not the sender, not anyone who muted the group, at most one per person per group every
 * 10 minutes, nobody who read this thread in the last 2 minutes. The alert names the group and the sender, never the message text.
 * Only people who already turned on push in Settings have a device on file, so nobody is alerted without having opted in.
 */
export async function notifyGroup(
  db: typeof supabaseAdmin, group: { id: string; name: string }, sender: { id: string; display_name: string }, lessonId: string | null, now = Date.now(),
): Promise<{ recipients: number; sent: number }> {
  const none = { recipients: 0, sent: 0 };
  try {
    if (!pushConfigured()) return none;
    const [ms, prefs, reads] = await Promise.all([
      db.from('group_members').select('user_id, project_id').eq('group_id', group.id),
      db.from('group_notify').select('user_id, muted, last_pushed_at').eq('group_id', group.id),
      db.from('group_reads').select('user_id, last_read_at').eq('group_id', group.id).eq('thread', threadOf(lessonId)),
    ]);
    const to = pushRecipients((ms.data as any[]) || [], sender.id, (prefs.data as any[]) || [], (reads.data as any[]) || [], now);
    if (!to.length) return none;
    const { data: subs } = await db.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', to.map(t => t.user_id));
    const byUser = new Map<string, any[]>(); for (const s of (subs as any[]) || []) byUser.set(s.user_id, [...(byUser.get(s.user_id) || []), s]);
    const text = pushText(group.name, sender.display_name, !!lessonId);
    let sent = 0;
    for (const r of to) {
      const devices = byUser.get(r.user_id) || []; if (!devices.length) continue;
      const url = r.project_id ? `/projects/${r.project_id}?tab=${lessonId ? 'course' : 'group'}` : '/projects';
      let delivered = false;
      for (const d of devices) {
        const res = await sendPush(d, { ...text, url, tag: `g-${group.id}` });
        if (res === 'ok') delivered = true;
        if (res === 'gone') await db.from('push_subscriptions').delete().eq('id', d.id);
      }
      if (delivered) { sent++; await db.from('group_notify').upsert({ group_id: group.id, user_id: r.user_id, last_pushed_at: new Date(now).toISOString() }, { onConflict: 'group_id,user_id' }); }
    }
    return { recipients: to.length, sent };
  } catch (e: any) { console.warn('[group-notify] failed:', e?.message || e); return none; }
}
