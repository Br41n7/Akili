'use client';
import { useCallback, useEffect, useState } from 'react';
import { Ban, Bell, BellOff, Check, Copy, Flag, LogOut, RefreshCw, Share2, Trash2, UserMinus, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { Button, Chip, ConfirmDialog, EmptyState, ErrorState, TextInput, Skeleton, Surface } from '@/components/ui';
import GroupChat from '@/components/GroupChat';
import { MAX_MEMBERS, REPORT_LABELS, cleanReason, joinLink } from '@/lib/groups';

interface Group { id: string; name: string; invite_code: string; invites_open: boolean; project_id: string; owner_id: string }
interface Member { user_id: string; role: 'owner' | 'member'; display_name: string; joined_at: string }
interface Report { id: string; reported_user_id: string; reported_name: string; reason: string; snapshot: string; created_at: string }
interface Ban { user_id: string; display_name: string }
type Confirm = null | 'leave' | 'end' | 'code' | { remove: Member } | { block: Member };

async function api(path: string, method: string, body?: unknown): Promise<{ ok: boolean; data: any }> {
  try {
    const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { ok: res.ok, data: await res.json().catch(() => ({})) };
  } catch { return { ok: false, data: { error: 'No connection. Please try again.' } }; }
}

/** The "Study group" tab: start a group from this project, invite classmates, see who is in, and talk. */
export default function GroupView({ projectId, userId, groupId, onGroupChange }: { projectId: string; userId: string; groupId: string | null; onGroupChange: (id: string | null) => void }) {
  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reports, setReports] = useState<Report[]>([]); const [bans, setBans] = useState<Ban[]>([]); const [muted, setMuted] = useState(false);
  const [name, setName] = useState(''); const [busy, setBusy] = useState(''); const [confirm, setConfirm] = useState<Confirm>(null); const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!groupId) { setGroup(null); setMembers([]); setStatus('ready'); return; }
    setStatus('loading');
    try {
      const [g, m] = await Promise.all([
        supabase.from('study_groups').select('*').eq('id', groupId).maybeSingle(),
        supabase.from('group_members').select('user_id, role, display_name, joined_at').eq('group_id', groupId).order('joined_at', { ascending: true }),
      ]);
      if (g.error || m.error) throw new Error('read');
      setGroup((g.data as Group) || null); setMembers((m.data as Member[]) || []); setStatus('ready');
    } catch { setStatus('error'); }
  }, [groupId]);
  useEffect(() => { void load(); }, [load]);

  // Owner: open reports and the block list. Everyone: whether alerts are muted. All read straight from the database (row security limits who gets rows).
  const loadExtras = useCallback(async (g: Group | null) => {
    if (!g) return;
    try {
      const own = g.owner_id === userId;
      const [r, b, n] = await Promise.all([
        own ? supabase.from('group_reports').select('id, reported_user_id, reported_name, reason, snapshot, created_at').eq('group_id', g.id).eq('status', 'open').order('created_at', { ascending: false }).limit(50) : Promise.resolve({ data: [] as any[] }),
        own ? supabase.from('group_bans').select('user_id, display_name').eq('group_id', g.id) : Promise.resolve({ data: [] as any[] }),
        supabase.from('group_notify').select('muted').eq('group_id', g.id).eq('user_id', userId).maybeSingle(),
      ]);
      setReports(((r as any).data as Report[]) || []); setBans(((b as any).data as Ban[]) || []); setMuted(!!(n as any).data?.muted);
    } catch { /* the panels stay empty; the rest of the tab still works */ }
  }, [userId]);
  useEffect(() => { void loadExtras(group); }, [group, loadExtras]);

  const isOwner = !!group && group.owner_id === userId;
  const link = group && typeof window !== 'undefined' ? joinLink(window.location.origin, group.invite_code) : '';

  const run = async (key: string, fn: () => Promise<void>) => { setBusy(key); try { await fn(); } finally { setBusy(''); } };
  const fail = (data: any, fallback: string): void => { toast.error(data?.error || fallback); };

  const create = () => run('create', async () => {
    const r = await api('/api/groups', 'POST', { project_id: projectId, name });
    if (!r.ok) return fail(r.data, 'The group could not be created.');
    toast.success('Study group started'); onGroupChange(r.data.group.id);
  });
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { toast.error('Could not copy. Select the link and copy it by hand.'); } };
  const share = async () => { try { await navigator.share({ title: `Join ${group!.name} on Edvance`, text: `Join my study group "${group!.name}" on Edvance. Code: ${group!.invite_code}`, url: link }); } catch { /* cancelled */ } };
  const patch = (body: object, ok: string) => run('patch', async () => { const r = await api(`/api/groups/${group!.id}`, 'PATCH', body); if (!r.ok) return fail(r.data, 'That did not save.'); setGroup(r.data.group); toast.success(ok); });
  const sync = () => run('sync', async () => {
    const r = await api(`/api/groups/${group!.id}/sync`, 'POST'); if (!r.ok) return fail(r.data, 'Could not get the latest.');
    const { added_documents: d, course } = r.data; toast.success(d || course === 'updated' ? `Updated: ${d} new material${d === 1 ? '' : 's'}${course === 'updated' ? ', course refreshed' : ''}. Reopen Materials or Course to see it.` : 'You already have the latest.');
  });
  const toggleMute = () => run('mute', async () => {
    const r = await api(`/api/groups/${group!.id}/notify`, 'POST', { muted: !muted }); if (!r.ok) return fail(r.data, 'That did not save.');
    setMuted(r.data.muted); toast.success(r.data.muted ? 'Alerts muted for this group.' : 'Alerts are on. They reach you only if notifications are turned on in Settings.');
  });
  const act = (rep: Report, action: 'dismiss' | 'delete' | 'block') => run(`rep-${rep.id}`, async () => {
    const r = await api(`/api/groups/${group!.id}/reports?rid=${rep.id}`, 'PATCH', { action }); if (!r.ok) return fail(r.data, 'That did not work.');
    toast.success(action === 'dismiss' ? 'Report dismissed.' : action === 'delete' ? 'Message deleted.' : `${rep.reported_name} was removed and blocked.`);
    if (action === 'block') setMembers(p => p.filter(x => x.user_id !== rep.reported_user_id));
    await loadExtras(group);
  });
  const unblock = (b: Ban) => run(`ban-${b.user_id}`, async () => {
    const r = await api(`/api/groups/${group!.id}/bans?user=${b.user_id}`, 'DELETE'); if (!r.ok) return fail(r.data, 'Could not unblock.');
    setBans(p => p.filter(x => x.user_id !== b.user_id)); toast.success(`${b.display_name} can use the invite code again.`);
  });
  const doConfirm = () => run('confirm', async () => {
    const c = confirm; if (!c || !group) return;
    if (c === 'leave') { const r = await api(`/api/groups/${group.id}/leave`, 'POST'); if (!r.ok) return fail(r.data, 'Could not leave.'); toast.success('You left the group. Your copy of the project stays.'); onGroupChange(null); }
    else if (c === 'end') { const r = await api(`/api/groups/${group.id}`, 'DELETE'); if (!r.ok) return fail(r.data, 'Could not end the group.'); toast.success('Group ended. Everyone keeps their own copy.'); onGroupChange(null); }
    else if (c === 'code') { const r = await api(`/api/groups/${group.id}`, 'PATCH', { regenerate_code: true }); if (!r.ok) return fail(r.data, 'Could not change the code.'); setGroup(r.data.group); toast.success('New invite code. The old one no longer works.'); }
    else {
      const m = 'block' in c ? c.block : c.remove; const block = 'block' in c;
      const r = await api(`/api/groups/${group.id}/members?user=${m.user_id}${block ? '&block=1' : ''}`, 'DELETE'); if (!r.ok) return fail(r.data, 'Could not remove them.');
      setMembers(p => p.filter(x => x.user_id !== m.user_id)); toast.success(`${m.display_name} was ${block ? 'removed and blocked' : 'removed'}.`); if (block) await loadExtras(group);
    }
    setConfirm(null);
  });

  if (status === 'loading') return <div className="space-y-3"><Skeleton className="h-28 w-full" /><Skeleton className="h-40 w-full" /></div>;
  if (status === 'error') return <ErrorState title="The group did not open" message="Check your connection, then try again." onRetry={load} />;

  if (!group) {
    return (
      <div className="space-y-4">
        <EmptyState icon={<Users size={22} />} title="Study with classmates">
          Start a group, share a code, and your classmates get their own copy of this project&apos;s materials and course. Everyone&apos;s quizzes, flashcards and progress stay private. The group adds a members list and a discussion, in general and under each lesson.
        </EmptyState>
        <Surface className="space-y-3 p-4">
          <label htmlFor="group-name" className="text-sm font-bold">Group name</label>
          <TextInput id="group-name" value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder="For example: Biology 101 study crew" />
          <Button block onClick={create} loading={busy === 'create'} disabled={name.trim().length < 2}>Start study group</Button>
          <p className="text-xs text-muted">Classmates see only your first name. Up to {MAX_MEMBERS} people per group. Each copy counts toward their plan&apos;s project limit.</p>
        </Surface>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Surface className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><h2 className="truncate text-lg font-bold">{group.name}</h2><p className="text-sm text-muted">{members.length} of {MAX_MEMBERS} members</p></div>
          <Chip tone={isOwner ? 'biro' : 'neutral'}>{isOwner ? 'You started this' : 'Member'}</Chip>
        </div>
        {!isOwner && (
          <div className="mt-3 space-y-2 text-sm text-muted">
            <p>This is your own copy of the project. When the group&apos;s owner adds materials or rebuilds the course, pull the update into your copy. Your progress is kept.</p>
            <Button variant="quiet" onClick={sync} loading={busy === 'sync'}><RefreshCw size={16} /> Get the latest from the owner</Button>
          </div>
        )}
      </Surface>

      {isOwner && (
        <Surface className="space-y-3 p-4">
          <p className="text-sm font-bold">Invite classmates</p>
          <div className="rounded-xl bg-chalk p-3 text-center">
            <p className="text-xs text-muted">Invite code</p>
            <p className="select-all font-mono text-2xl font-extrabold tracking-[0.2em]" data-testid="invite-code">{group.invite_code}</p>
            <p className="mt-1 break-all text-xs text-muted">{link}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="quiet" onClick={copy}>{copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy link'}</Button>
            {typeof navigator !== 'undefined' && 'share' in navigator && <Button variant="quiet" onClick={share}><Share2 size={16} /> Share</Button>}
            <Button variant="ghost" onClick={() => patch({ invites_open: !group.invites_open }, group.invites_open ? 'Invites closed' : 'Invites open')} loading={busy === 'patch'}>{group.invites_open ? 'Close invites' : 'Open invites'}</Button>
            <Button variant="ghost" onClick={() => setConfirm('code')}>New code</Button>
          </div>
          {!group.invites_open && <p className="text-xs text-muted">Invites are closed: the code does not work until you open them again.</p>}
        </Surface>
      )}

      <Surface className="p-4">
        <p className="mb-2 text-sm font-bold">Members</p>
        <ul className="divide-y divide-rule">
          {members.map(m => (
            <li key={m.user_id} className="flex min-h-11 items-center justify-between gap-2 py-1.5 text-sm">
              <span className="min-w-0 truncate">{m.user_id === userId ? `${m.display_name} (you)` : m.display_name}</span>
              <span className="flex items-center gap-2">
                {m.role === 'owner' && <Chip tone="marker">Owner</Chip>}
                {isOwner && m.user_id !== userId && <Button variant="ghost" size="sm" onClick={() => setConfirm({ remove: m })} aria-label={`Remove ${m.display_name}`}><UserMinus size={15} /></Button>}
                {isOwner && m.user_id !== userId && <Button variant="ghost" size="sm" onClick={() => setConfirm({ block: m })} aria-label={`Remove and block ${m.display_name}`}><Ban size={15} /></Button>}
              </span>
            </li>
          ))}
        </ul>
      </Surface>

      {isOwner && reports.length > 0 && (
        <Surface className="space-y-3 border-redpen/30 p-4">
          <p className="flex items-center gap-2 text-sm font-bold"><Flag size={15} className="text-redpen" /> Reported messages ({reports.length})</p>
          <ul className="space-y-3">
            {reports.map(rep => (
              <li key={rep.id} className="rounded-xl bg-chalk p-3 text-sm">
                <p className="text-xs text-muted"><b className="text-ink">{rep.reported_name}</b> · {REPORT_LABELS[cleanReason(rep.reason)]}</p>
                <p className="mt-1 whitespace-pre-wrap break-words">{rep.snapshot}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="quiet" onClick={() => act(rep, 'dismiss')} loading={busy === `rep-${rep.id}`}>Dismiss</Button>
                  <Button size="sm" variant="quiet" onClick={() => act(rep, 'delete')} disabled={busy === `rep-${rep.id}`}>Delete message</Button>
                  <Button size="sm" variant="ghost" onClick={() => act(rep, 'block')} disabled={busy === `rep-${rep.id}`}>Remove and block</Button>
                </div>
              </li>
            ))}
          </ul>
        </Surface>
      )}
      {isOwner && bans.length > 0 && (
        <Surface className="p-4">
          <p className="mb-2 text-sm font-bold">Blocked people</p>
          <ul className="divide-y divide-rule">
            {bans.map(b => (
              <li key={b.user_id} className="flex min-h-11 items-center justify-between gap-2 py-1.5 text-sm">
                <span className="min-w-0 truncate">{b.display_name}</span>
                <Button size="sm" variant="ghost" onClick={() => unblock(b)} loading={busy === `ban-${b.user_id}`}>Unblock</Button>
              </li>
            ))}
          </ul>
        </Surface>
      )}

      <Surface className="overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-rule p-4">
          <p className="text-sm font-bold">Group discussion</p>
          <Button size="sm" variant="ghost" onClick={toggleMute} loading={busy === 'mute'} aria-pressed={muted}>{muted ? <BellOff size={15} /> : <Bell size={15} />} {muted ? 'Alerts muted' : 'Alerts on'}</Button>
        </div>
        <GroupChat groupId={group.id} userId={userId} isOwner={isOwner} ownerId={group.owner_id} />
      </Surface>

      <div className="flex justify-center pt-2">
        {isOwner
          ? <Button variant="ghost" onClick={() => setConfirm('end')}><Trash2 size={16} /> End this group</Button>
          : <Button variant="ghost" onClick={() => setConfirm('leave')}><LogOut size={16} /> Leave group</Button>}
      </div>

      <ConfirmDialog open={!!confirm} danger busy={busy === 'confirm'} onCancel={() => setConfirm(null)} onConfirm={doConfirm}
        title={confirm === 'leave' ? 'Leave this group?' : confirm === 'end' ? 'End this group?' : confirm === 'code' ? 'Replace the invite code?' : confirm && 'block' in confirm ? `Remove and block ${confirm.block.display_name}?` : confirm ? `Remove ${confirm.remove.display_name}?` : ''}
        body={confirm === 'leave' ? 'You keep your copy of the project and everything you did in it. You stop seeing the discussion.'
          : confirm === 'end' ? 'The discussion is deleted. Every member, including you, keeps their own copy of the project.'
          : confirm === 'code' ? 'The current code and link stop working. People already in the group stay.'
          : confirm && 'block' in confirm ? 'They keep their copy of the project but lose the discussion, their messages in this group are deleted, and the invite code will not work for them. You can unblock them later.'
          : confirm ? 'They keep their copy of the project but lose access to the discussion.' : ''}
        confirmLabel={confirm === 'leave' ? 'Leave' : confirm === 'end' ? 'End group' : confirm === 'code' ? 'New code' : confirm && 'block' in confirm ? 'Remove and block' : 'Remove'} />
    </div>
  );
}
