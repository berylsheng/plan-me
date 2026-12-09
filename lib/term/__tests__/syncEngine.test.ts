import { randomUUID } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import { SyncEngine, type SyncStatus } from '@/lib/events/syncEngine';
import { memoryStorage } from '@/test-utils/memoryStorage';

import { termPlansAdapter } from '../adapter';
import { emptyDoc } from '../doc';
import type { TermPlanRow } from '../rows';
import type { TermPlanRecord } from '../types';

type Response = { error: { code?: string } | null; status: number };
type Sent = { table: string; kind: 'insert' | 'update'; payload: Record<string, unknown>; id?: string };
type LiveHandler = (payload: { eventType: 'INSERT' | 'UPDATE' | 'DELETE'; new: Record<string, unknown>; old: Record<string, unknown> }) => void;

/** A fake Supabase client: records sends, serves `rows` to full fetches, and captures the Realtime handler. */
function fakeClient(respond: (sent: Sent) => Response = () => ({ error: null, status: 201 }), rows: TermPlanRow[] = []) {
  const sent: Sent[] = [];
  const channels: string[] = [];
  const tables: string[] = [];
  let live: LiveHandler | null = null;
  const client = {
    from: (table: string) => {
      tables.push(table);
      return {
        insert: async (payload: Record<string, unknown>) => {
          const s: Sent = { table, kind: 'insert', payload };
          sent.push(s);
          return respond(s);
        },
        update: (payload: Record<string, unknown>) => ({
          eq: async (_col: string, id: string) => {
            const s: Sent = { table, kind: 'update', payload, id };
            sent.push(s);
            return respond(s);
          },
        }),
        select: () => ({
          is: () => ({ order: () => ({ range: async () => ({ data: rows, error: null, status: 200 }) }) }),
        }),
      };
    },
    channel: (name: string) => {
      channels.push(name);
      const channel = {
        on: (_type: string, filter: { table: string }, handler: LiveHandler) => {
          tables.push(`realtime:${filter.table}`);
          live = handler;
          return channel;
        },
        subscribe: () => channel,
      };
      return channel;
    },
    removeChannel: async () => 'ok',
  } as unknown as SupabaseClient;
  return { client, sent, channels, tables, live: () => live };
}

const UID = 'user-term';

const plan = (overrides: Partial<TermPlanRecord> = {}): TermPlanRecord => ({
  id: randomUUID(),
  ownerId: UID,
  visibility: 'personal',
  year: 2027,
  term: 1,
  doc: emptyDoc(2027, 1),
  updatedAt: null,
  ...overrides,
});

const rowOf = (r: TermPlanRecord, updatedAt: string): TermPlanRow => ({
  id: r.id,
  owner_id: r.ownerId,
  family_id: null,
  visibility: r.visibility,
  year: r.year,
  term: r.term,
  doc: r.doc,
  updated_at: updatedAt,
  deleted_at: null,
});

const engines: SyncEngine<TermPlanRecord, TermPlanRow>[] = [];
afterEach(() => {
  for (const e of engines.splice(0)) e.stop();
});

function makeEngine(client: SupabaseClient, opts: { canSync?: boolean; realtime?: boolean; storage?: ReturnType<typeof memoryStorage> } = {}) {
  const storage = opts.storage ?? memoryStorage();
  let records: Record<string, TermPlanRecord> = {};
  let status: SyncStatus = { state: 'loading', pending: 0, lastSyncedAt: null };
  const engine = new SyncEngine<TermPlanRecord, TermPlanRow>({
    client,
    userId: UID,
    storage,
    canSync: opts.canSync ?? true,
    realtime: opts.realtime ?? false,
    adapter: termPlansAdapter,
    onChange: (r, s) => {
      records = r;
      status = s;
    },
  });
  engines.push(engine);
  return { engine, storage, records: () => records, status: () => status };
}

describe('term plan sync engine', () => {
  it('creates a plan offline and queues it', async () => {
    const fake = fakeClient();
    const { engine, records, status } = makeEngine(fake.client, { canSync: false });
    await engine.start();
    const p = plan();
    expect(await engine.create([p])).toBe(true);
    expect(records()[p.id]).toEqual(p);
    expect(status().pending).toBe(1);
    expect(status().state).toBe('offline');
    expect(fake.sent).toHaveLength(0);
  });

  it('flushes inserts to the term_plans table', async () => {
    const fake = fakeClient();
    const { engine, status } = makeEngine(fake.client, { canSync: false });
    await engine.start();
    const p = plan();
    await engine.create([p]);
    engine.setCanSync(true);
    await engine.sync();
    expect(fake.sent).toEqual([
      { table: 'term_plans', kind: 'insert', payload: { id: p.id, owner_id: UID, visibility: 'personal', year: 2027, term: 1, doc: p.doc } },
    ]);
    expect(fake.tables.every(t => t === 'term_plans')).toBe(true);
    expect(status().pending).toBe(0);
  });

  it('sends an edit as an update of visibility, year, term and doc', async () => {
    const fake = fakeClient();
    const { engine } = makeEngine(fake.client);
    await engine.start();
    const p = plan({ updatedAt: '2026-12-01T00:00:00Z' });
    const doc = { ...emptyDoc(2027, 1), started: true };
    await engine.update({ ...p, doc });
    await engine.sync();
    expect(fake.sent).toEqual([{ table: 'term_plans', kind: 'update', id: p.id, payload: { visibility: 'personal', year: 2027, term: 1, doc } }]);
  });

  it('treats a duplicate insert as done', async () => {
    const fake = fakeClient(() => ({ error: { code: '23505' }, status: 409 }));
    const { engine, status } = makeEngine(fake.client);
    await engine.start();
    await engine.create([plan()]);
    await engine.sync();
    expect(fake.sent).toHaveLength(1);
    expect(status().pending).toBe(0);
    expect(status().refused).toBeUndefined();
  });

  it('pulls visible plans, skipping rows of the wrong shape', async () => {
    const p = plan();
    const bad = { ...rowOf(plan(), '2026-12-01T00:00:00Z'), term: 9 } as unknown as TermPlanRow;
    const fake = fakeClient(undefined, [rowOf(p, '2026-12-01T00:00:00Z'), bad]);
    const { engine, records } = makeEngine(fake.client);
    await engine.start();
    expect(Object.keys(records())).toEqual([p.id]);
    expect(records()[p.id].updatedAt).toBe('2026-12-01T00:00:00Z');
  });

  it('applies a Realtime update on channel term_plans-<userId> and ignores an older one', async () => {
    const p = plan();
    const fake = fakeClient(undefined, [rowOf(p, '2026-12-01T10:00:00Z')]);
    const { engine, records } = makeEngine(fake.client, { realtime: true });
    await engine.start();
    expect(fake.channels).toEqual([`term_plans-${UID}`]);
    expect(fake.tables).toContain('realtime:term_plans');

    const newer = { ...rowOf(p, '2026-12-01T11:00:00Z'), doc: { ...emptyDoc(2027, 1), started: true } };
    fake.live()!({ eventType: 'UPDATE', new: newer, old: {} });
    expect(records()[p.id].updatedAt).toBe('2026-12-01T11:00:00Z');
    expect((records()[p.id].doc as { started: boolean }).started).toBe(true);

    const older = { ...rowOf(p, '2026-12-01T10:30:00Z'), doc: emptyDoc(2027, 1) };
    fake.live()!({ eventType: 'UPDATE', new: older, old: {} });
    expect(records()[p.id].updatedAt).toBe('2026-12-01T11:00:00Z');
    expect((records()[p.id].doc as { started: boolean }).started).toBe(true);
  });

  it('stores under the planme:termplans keys and clears them', async () => {
    const fake = fakeClient();
    const { engine, storage } = makeEngine(fake.client, { canSync: false });
    await engine.start();
    const p = plan();
    await engine.create([p]);
    const keys = Object.keys(storage.dump()).sort();
    expect(keys).toEqual([`planme:termoutbox:${UID}`, `planme:termplans:${UID}`, `planme:termsync:${UID}`]);
    expect(Object.keys(JSON.parse(storage.dump()[`planme:termplans:${UID}`]))).toEqual([p.id]);

    // A fresh engine loads what was stored.
    const again = makeEngine(fake.client, { canSync: false, storage });
    await again.engine.start();
    expect(again.records()[p.id]).toEqual(p);
    expect(again.status().pending).toBe(1);

    await again.engine.clearLocalData();
    expect(storage.dump()).toEqual({});
  });
});
