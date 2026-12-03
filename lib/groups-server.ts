import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { groupsEnabled } from '@/lib/groups';

export const fail = (error: string, status: number, extra: Record<string, unknown> = {}) => NextResponse.json({ error, ...extra }, { status });
export const parseJson = async (req: Request): Promise<any> => { try { return await req.json(); } catch { return null; } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID.test(s);

/** Signed-in user, or a ready-made refusal (switched off, or not signed in). */
export async function requireUser(): Promise<{ user: { id: string }; db: typeof supabaseAdmin } | { refusal: NextResponse }> {
  if (!groupsEnabled()) return { refusal: fail('Study groups are switched off.', 404) };
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { refusal: fail('Please sign in again.', 401) };
  return { user, db: supabaseAdmin };
}

/** The caller's membership row in a group, or null. */
export async function membership(db: typeof supabaseAdmin, groupId: string, userId: string) {
  const { data } = await db.from('group_members').select('*').eq('group_id', groupId).eq('user_id', userId).maybeSingle();
  return (data as any) || null;
}
