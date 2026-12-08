/** An in-memory database with the parts of the Supabase client the group routes use, including insert().select().single() and array inserts. */
export type Row = Record<string, any>;
let n = 0;
/** What the real tables' DEFAULTs fill in when a column is left out of an insert. */
const DEFAULTS: Record<string, Row> = { study_groups: { invites_open: true }, group_reports: { status: 'open' }, group_notify: { muted: false } };
export const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
export function makeDb(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = seed; const failNext: { table: string; op: string }[] = []; const log: string[] = [];
  // Storage stand-in: just enough for upload/remove/createSignedUrl used by the voice routes.
  const objects = new Map<string, { bucket: string; path: string; data: any; contentType?: string }>();
  let failStorage: 'upload' | 'remove' | 'sign' | null = null;
  const storage = {
    from(bucket: string) {
      return {
        upload: async (path: string, data: any, opts?: { contentType?: string }) => {
          if (failStorage === 'upload') { failStorage = null; return { data: null, error: { message: 'forced failure' } }; }
          objects.set(`${bucket}:${path}`, { bucket, path, data, contentType: opts?.contentType });
          return { data: { path }, error: null };
        },
        remove: async (paths: string[]) => {
          if (failStorage === 'remove') { failStorage = null; return { data: null, error: { message: 'forced failure' } }; }
          for (const p of paths) objects.delete(`${bucket}:${p}`);
          return { data: [], error: null };
        },
        createSignedUrl: async (path: string, expires: number) => {
          if (failStorage === 'sign') { failStorage = null; return { data: null, error: { message: 'forced failure' } }; }
          const hit = objects.get(`${bucket}:${path}`);
          return hit
            ? { data: { signedUrl: `https://storage.test/${bucket}/${path}?expires=${expires}` }, error: null }
            : { data: null, error: { message: 'not found' } };
        },
      };
    },
  };
  const client = {
    from(table: string) {
      tables[table] ||= [];
      const filters: ((r: Row) => boolean)[] = []; let mode: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select'; let conflict: string[] = ['id'];
      let payload: any; let head = false; let counted = false; let order: [string, boolean] | null = null; let max = Infinity;
      const match = () => tables[table].filter(r => filters.every(f => f(r)));
      const exec = (): { data: any; error: any; count?: number } => {
        const fi = failNext.findIndex(f => f.table === table && f.op === mode);
        if (fi >= 0) { failNext.splice(fi, 1); return { data: null, error: { message: 'forced failure' } }; }
        log.push(`${mode}:${table}`);
        if (mode === 'insert') {
          const defaults: Row = DEFAULTS[table] ?? {};
          const rows = (Array.isArray(payload) ? payload : [payload]).map(r => ({ id: uid(), created_at: new Date().toISOString(), ...defaults, ...r }));
          for (const r of rows) {
            const unique = ['invite_code'].find(k => k in r && tables[table].some(x => x[k] === r[k]));
            if (unique) return { data: null, error: { code: '23505', message: 'duplicate' } };
          }
          tables[table].push(...rows); return { data: rows, error: null };
        }
        if (mode === 'upsert') {
          const hit = tables[table].find(r => conflict.every(k => r[k] === payload[k]));
          if (hit) Object.assign(hit, payload); else tables[table].push({ id: uid(), created_at: new Date().toISOString(), ...(DEFAULTS[table] ?? {}), ...payload });
          return { data: null, error: null };
        }
        if (mode === 'update') { match().forEach(r => Object.assign(r, payload)); return { data: null, error: null }; }
        if (mode === 'delete') { const gone = match(); tables[table] = tables[table].filter(r => !gone.includes(r)); return { data: null, error: null }; }
        let rows = match(); if (order) { const [c, asc] = order; rows = [...rows].sort((a, b) => (a[c] > b[c] ? 1 : -1) * (asc ? 1 : -1)); }
        return counted ? { data: head ? null : rows.slice(0, max), count: rows.length, error: null } : { data: rows.slice(0, max), error: null };
      };
      const b: any = {
        select: (_c?: string, o?: { count?: string; head?: boolean }) => { counted = !!o?.count; head = !!o?.head; return b; },
        eq: (c: string, v: any) => { filters.push(r => r[c] === v); return b; }, neq: (c: string, v: any) => { filters.push(r => r[c] !== v); return b; },
        is: (c: string, v: any) => { filters.push(r => (r[c] ?? null) === v); return b; },
        in: (c: string, vs: any[]) => { filters.push(r => vs.includes(r[c])); return b; }, gt: (c: string, v: any) => { filters.push(r => r[c] > v); return b; },
        upsert: (p: Row, o?: { onConflict?: string }) => { mode = 'upsert'; payload = p; conflict = (o?.onConflict || 'id').split(','); return b; },
        gte: (c: string, v: any) => { filters.push(r => r[c] >= v); return b; },
        order: (c: string, o?: { ascending?: boolean }) => { order = [c, o?.ascending !== false]; return b; }, limit: (k: number) => { max = k; return b; },
        insert: (p: any) => { mode = 'insert'; payload = p; return b; }, update: (p: Row) => { mode = 'update'; payload = p; return b; }, delete: () => { mode = 'delete'; return b; },
        maybeSingle: async () => { const r = exec(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data }; },
        single: async () => { const r = exec(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data }; },
        then: (res: any, rej: any) => Promise.resolve(exec()).then(res, rej),
      };
      return b;
    },
  };
  return { client, tables, log, failNext, objects, storage, failStorage: (op: 'upload' | 'remove' | 'sign') => { failStorage = op; } };
}
