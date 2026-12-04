import { NextRequest, NextResponse } from 'next/server';
import { fail, parseJson, requireUser } from '@/lib/groups-server';
import { MAX_MEMBERS, copyCourseRow, copyDocRow, copyProjectRow, firstName, normaliseCode, validCode } from '@/lib/groups';
import { loadUserPlan } from '@/lib/plans-db';

export const dynamic = 'force-dynamic';

/**
 * Join with a code. The classmate gets their own copy of the owner's project (materials + course), so what they practise,
 * score and remember is theirs alone. The copy counts toward their plan's project limit like any other project.
 */
export async function POST(req: NextRequest) {
  const a = await requireUser(); if ('refusal' in a) return a.refusal;
  const { user, db } = a;
  const code = normaliseCode((await parseJson(req))?.code);
  const none = () => fail('That code is not valid, or the group is not taking new members.', 404);
  if (!validCode(code)) return none();

  const { data: g } = await db.from('study_groups').select('*').eq('invite_code', code).maybeSingle();
  const group = g as any; if (!group || !group.invites_open) return none();

  // Blocked people get the same answer as a wrong code, so nobody learns they were blocked or who blocked them.
  const { data: ban } = await db.from('group_bans').select('user_id').eq('group_id', group.id).eq('user_id', user.id).maybeSingle();
  if (ban) return none();

  const { data: ms } = await db.from('group_members').select('user_id, project_id').eq('group_id', group.id);
  const members = (ms as any[]) || [];
  const mine = members.find(m => m.user_id === user.id);
  if (mine) return NextResponse.json({ project_id: mine.project_id, already: true });
  if (members.length >= MAX_MEMBERS) return fail(`This group is full (${MAX_MEMBERS} members).`, 403);

  const { plan } = await loadUserPlan(db, user.id);
  if (plan.limits.max_projects !== null) {
    const { count } = await db.from('projects').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
    if ((count ?? 0) >= plan.limits.max_projects) return fail(`Your ${plan.name} plan allows ${plan.limits.max_projects} projects. Delete one or upgrade, then use the code again.`, 403, { code: 'PLAN_LIMIT' });
  }

  const { data: src } = await db.from('projects').select('*').eq('id', group.project_id).maybeSingle();
  if (!src) return fail('This group no longer has a project.', 410);
  const { data: created, error } = await db.from('projects').insert(copyProjectRow(src as any, user.id, group.id)).select().single();
  if (error || !created) return fail('We could not copy the project. Please try again.', 500);
  const projectId = (created as any).id as string;
  const undo = async () => { await db.from('projects').delete().eq('id', projectId).eq('user_id', user.id); };

  try {
    const { data: docs } = await db.from('documents').select('name, content, chunks, source_type').eq('project_id', group.project_id).eq('user_id', group.owner_id);
    const rows = ((docs as any[]) || []).map(d => copyDocRow(d, user.id, projectId));
    if (rows.length) { const r = await db.from('documents').insert(rows); if ((r as any)?.error) throw new Error('docs'); }
    const { data: course } = await db.from('courses').select('*').eq('project_id', group.project_id).eq('user_id', group.owner_id).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (course) { const r = await db.from('courses').insert(copyCourseRow(course as any, user.id, projectId)); if ((r as any)?.error) throw new Error('course'); }
    const { data: prof } = await db.from('profiles').select('full_name').eq('id', user.id).maybeSingle();
    const m = await db.from('group_members').insert({ group_id: group.id, user_id: user.id, project_id: projectId, role: 'member', display_name: firstName((prof as any)?.full_name) });
    if ((m as any)?.error) throw new Error('member');
  } catch { await undo(); return fail('We could not copy the materials. Nothing was added. Please try again.', 500); }
  return NextResponse.json({ project_id: projectId, already: false }, { status: 201 });
}
