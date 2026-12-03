import { NextRequest, NextResponse } from 'next/server';
import { fail, isUuid, parseJson, requireUser } from '@/lib/groups-server';
import { MAX_GROUPS_PER_OWNER, cleanGroupName, firstName, makeInviteCode, normaliseCode, validCode } from '@/lib/groups';

export const dynamic = 'force-dynamic';

/** Start a study group from one of your own projects. */
export async function POST(req: NextRequest) {
  const a = await requireUser(); if ('refusal' in a) return a.refusal;
  const { user, db } = a;
  const body = await parseJson(req);
  const name = cleanGroupName(body?.name);
  if (!isUuid(body?.project_id)) return fail('Choose a project first.', 400);
  if (!name) return fail('Give the group a name of 2 to 60 characters.', 400);

  const { data: project } = await db.from('projects').select('id, group_id').eq('id', body.project_id).eq('user_id', user.id).maybeSingle();
  if (!project) return fail('That project was not found.', 404);
  if ((project as any).group_id) return fail('This project is already in a study group.', 409);

  const { count } = await db.from('study_groups').select('id', { count: 'exact', head: true }).eq('owner_id', user.id);
  if ((count ?? 0) >= MAX_GROUPS_PER_OWNER) return fail(`You can run up to ${MAX_GROUPS_PER_OWNER} study groups.`, 403);

  const { data: prof } = await db.from('profiles').select('full_name').eq('id', user.id).maybeSingle();
  let group: any = null;
  for (let i = 0; i < 4 && !group; i++) {
    const { data, error } = await db.from('study_groups').insert({ owner_id: user.id, project_id: body.project_id, name, invite_code: makeInviteCode() }).select().single();
    if (!error && data) group = data; else if (error && (error as any).code !== '23505') break; // 23505 = that code already exists: draw another
  }
  if (!group) return fail('The group could not be created. Please try again.', 500);

  await db.from('group_members').insert({ group_id: group.id, user_id: user.id, project_id: body.project_id, role: 'owner', display_name: firstName((prof as any)?.full_name) });
  await db.from('projects').update({ group_id: group.id }).eq('id', body.project_id).eq('user_id', user.id);
  return NextResponse.json({ group }, { status: 201 });
}

/** What a code points at, so the join page can ask "Join <name>?". Shows no ids and no one's full name. */
export async function GET(req: NextRequest) {
  const a = await requireUser(); if ('refusal' in a) return a.refusal;
  const code = normaliseCode(new URL(req.url).searchParams.get('code'));
  const none = () => fail('That code is not valid, or the group is not taking new members.', 404);
  if (!validCode(code)) return none();
  const { data: g } = await a.db.from('study_groups').select('id, name, invites_open').eq('invite_code', code).maybeSingle();
  if (!g || !(g as any).invites_open) return none();
  const { data: members } = await a.db.from('group_members').select('user_id, role, display_name').eq('group_id', (g as any).id);
  const list = (members as any[]) || [];
  return NextResponse.json({ name: (g as any).name, members: list.length, owner: list.find(m => m.role === 'owner')?.display_name || 'Student', already: list.some(m => m.user_id === a.user.id) });
}
