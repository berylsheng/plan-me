import { randomUUID } from 'node:crypto';

import { SyncEngine, type SyncStatus } from '@/lib/events/syncEngine';
import { memoryStorage } from '@/test-utils/memoryStorage';
import { signedInPhone, type TestPhone } from '@/test-utils/supabaseTestKit';

import { termPlansAdapter } from '../adapter';
import { emptyDoc } from '../doc';
import type { TermPlanRow } from '../rows';
import type { TermPlanRecord } from '../types';

type Phone = TestPhone & { userId: string };
const engines: SyncEngine<TermPlanRecord, TermPlanRow>[] = [];

function startEngine(phone: Phone) {
  let latest: { records: Record<string, TermPlanRecord>; status: SyncStatus | null } = { records: {}, status: null };
  const engine = new SyncEngine<TermPlanRecord, TermPlanRow>({
    client: phone.client,
    userId: phone.userId,
    storage: memoryStorage(),
    canSync: true,
    realtime: false,
    adapter: termPlansAdapter,
    onChange: (records, status) => {
      latest = { records, status };
    },
  });
  engines.push(engine);
  return { engine, latest: () => latest };
}

async function family(alice: Phone, bob: Phone) {
  await alice.client.rpc('create_family', { p_name: 'Test family' });
  const { data } = await alice.client.from('families').select('invite_code').single();
  await bob.client.rpc('join_family', { p_code: data?.invite_code });
}

afterEach(() => {
  for (const engine of engines.splice(0)) engine.stop();
});

describe('Syncing term plans', () => {
  it('round-trips a shared plan between two people in one family', async () => {
    const alice = await signedInPhone('termplan');
    const bob = await signedInPhone('termplan');
    await family(alice, bob);
    const a = startEngine(alice);
    const b = startEngine(bob);
    await a.engine.start();
    await b.engine.start();

    const plan: TermPlanRecord = {
      id: randomUUID(),
      ownerId: alice.userId,
      visibility: 'shared',
      year: 2027,
      term: 1,
      doc: emptyDoc(2027, 1),
      updatedAt: null,
    };
    await a.engine.create([plan]);
    await a.engine.sync();
    expect(a.latest().status?.pending).toBe(0);
    expect(a.latest().status?.refused).toBeUndefined();

    await b.engine.sync(true);
    const seen = b.latest().records[plan.id];
    expect(seen).toMatchObject({ ownerId: alice.userId, visibility: 'shared', year: 2027, term: 1, doc: plan.doc });
    expect(seen.updatedAt).toEqual(expect.any(String));

    // Bob edits it; Alice sees the edit.
    const doc = { ...emptyDoc(2027, 1), started: true };
    await b.engine.update({ ...seen, doc });
    await b.engine.sync();
    expect(b.latest().status?.refused).toBeUndefined();
    await a.engine.sync(true);
    expect(a.latest().records[plan.id]?.doc).toEqual(doc);

    // Alice deletes it; it's gone for Bob too.
    await a.engine.remove([plan.id]);
    await a.engine.sync();
    await b.engine.sync(true);
    expect(b.latest().records[plan.id]).toBeUndefined();
  });

  it('keeps a personal plan to its creator', async () => {
    const alice = await signedInPhone('termplan');
    const bob = await signedInPhone('termplan');
    await family(alice, bob);
    const a = startEngine(alice);
    const b = startEngine(bob);
    await a.engine.start();
    await b.engine.start();

    const plan: TermPlanRecord = {
      id: randomUUID(),
      ownerId: alice.userId,
      visibility: 'personal',
      year: 2027,
      term: 2,
      doc: emptyDoc(2027, 2),
      updatedAt: null,
    };
    await a.engine.create([plan]);
    await a.engine.sync();
    await b.engine.sync(true);
    expect(b.latest().records[plan.id]).toBeUndefined();
  });
});
