import { NextRequest, NextResponse } from 'next/server';
import { fail, isUuid, membership, requireUser } from '@/lib/groups-server';
import { copyCourseRow, copyDocRow, docsToAdd } from '@/lib/groups';

export const dynamic = 'force-dynamic';

/**
 * A classmate pulls the owner's latest work into their own copy: new materials are added (nothing is removed),
 * and the course is replaced by the owner's current one. Their progress, quizzes and flashcards are not touched.
 */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const a = await requireUser(); if ('refusal' in a) return a.refusal;
  const { user, db } = a;
  if (!isUuid(id)) return fail('Group not found.', 404);
  const m = await membership(db, id, user.id); if (!m) return fail('Group not found.', 404);
  if (m.role === 'owner' || !m.project_id) return fail('You already have the original.', 400);
  const { data: g } = await db.from('study_groups').select('*').eq('id', id).maybeSingle(); const group = g as any;
  if (!group) return fail('Group not found.', 404);

  const [{ data: ownerDocs }, { data: myDocs }] = await Promise.all([
    db.from('documents').select('name, content, chunks, source_type').eq('project_id', group.project_id).eq('user_id', group.owner_id),
    db.from('documents').select('name').eq('project_id', m.project_id).eq('user_id', user.id),
  ]);
  const add = docsToAdd((ownerDocs as any[]) || [], (myDocs as any[]) || []);
  if (add.length) { const r = await db.from('documents').insert(add.map(d => copyDocRow(d, user.id, m.project_id))); if ((r as any)?.error) return fail('We could not add the new materials. Please try again.', 500); }

  let course: 'updated' | 'same' | 'none' = 'none';
  const { data: oc } = await db.from('courses').select('*').eq('project_id', group.project_id).eq('user_id', group.owner_id).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (oc) {
    const { data: mc } = await db.from('courses').select('id, modules').eq('project_id', m.project_id).eq('user_id', user.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
    const row = copyCourseRow(oc as any, user.id, m.project_id);
    if (!mc) { await db.from('courses').insert(row); course = 'updated'; }
    else if (JSON.stringify((mc as any).modules) === JSON.stringify(row.modules)) course = 'same';
    else { await db.from('courses').update({ title: row.title, description: row.description, modules: row.modules, topic_frequency: row.topic_frequency, predicted_topics: row.predicted_topics }).eq('id', (mc as any).id).eq('user_id', user.id); course = 'updated'; }
  }
  return NextResponse.json({ added_documents: add.length, course });
}
