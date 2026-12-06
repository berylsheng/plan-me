import { act, renderHook, waitFor } from '@testing-library/react-native';
import React from 'react';

import { type FamilyValue, FamilyContext } from '@/context/FamilyProvider';
import type { EventChanges, SyncEngineLike, SyncEngineOptions, SyncStatus } from '@/lib/events/syncEngine';
import { SyncEngine } from '@/lib/events/syncEngine';
import { planCalendar } from '@/lib/term/calendarSync';
import { emptyDoc } from '@/lib/term/doc';
import type { TermPlanRow } from '@/lib/term/rows';
import type { TermPlanDoc, TermPlanRecord } from '@/lib/term/types';
import { fakeAuthClient, fakeSession } from '@/test-utils/fakeAuthClient';
import { createFakeEngine, FakeEngine } from '@/test-utils/fakeEngine';
import { fakeFamilyValue } from '@/test-utils/fakeFamily';
import { memoryStorage } from '@/test-utils/memoryStorage';

import { AuthProvider } from '../AuthProvider';
import { EventsProvider, useEvents } from '../EventsProvider';
import { TermPlansProvider, useTermPlans } from '../TermPlansProvider';

type TermOptions = SyncEngineOptions<TermPlanRecord, TermPlanRow>;
type TermChanges = EventChanges<TermPlanRecord>;

class FakeTermEngine implements SyncEngineLike<TermPlanRecord> {
  static instances: FakeTermEngine[] = [];
  created: TermPlanRecord[][] = [];
  applied: TermChanges[] = [];
  cleared = false;
  pending = 0;
  records: Record<string, TermPlanRecord> = {};
  constructor(public options: TermOptions) {
    FakeTermEngine.instances.push(this);
  }
  async start() {
    this.emit();
  }
  stop() {}
  syncs: boolean[] = [];
  async sync(refresh = false) {
    this.syncs.push(refresh);
  }
  setCanSync() {}
  emit() {
    const status: SyncStatus = { state: 'idle', pending: 0, lastSyncedAt: null };
    this.options.onChange({ ...this.records }, status);
  }
  async create(records: TermPlanRecord[]) {
    this.created.push(records);
    for (const r of records) this.records[r.id] = r;
    this.emit();
    return true;
  }
  async update() {}
  async remove() {}
  async apply(changes: TermChanges) {
    this.applied.push(changes);
    for (const id of changes.remove) delete this.records[id];
    for (const r of [...changes.update, ...changes.create]) this.records[r.id] = r;
    this.emit();
    return true;
  }
  async clearLocalData() {
    this.cleared = true;
  }
}
const createTermEngine = (options: TermOptions) => new FakeTermEngine(options);

const PLAN_ID = '3f1c8a52-7b0e-4c1d-9a6f-2e5b8d4c7a10';

/** A started 2027 term 1 plan with one weekly swim placed, so Add to calendar makes events. */
function plannedDoc(): TermPlanDoc {
  return {
    ...emptyDoc(2027, 1),
    started: true,
    children: [{ id: 'c1', name: 'Ava', tag: 'AV', colour: 0 }],
    groups: [
      { id: 'g1', childId: 'c1', name: 'Swim', priority: 'high', pick: null, sessions: [{ id: 's1', weekday: 2, start: '16:00', end: '17:00', location: 'Pool' }] },
    ],
    placements: [{ id: 'p1', sessionId: 's1' }],
  };
}

const record = (doc: unknown): TermPlanRecord => ({
  id: PLAN_ID,
  ownerId: 'user-1',
  visibility: 'shared',
  year: 2027,
  term: 1,
  doc,
  updatedAt: '2026-12-01T00:00:00Z',
});

function setup({
  family = fakeFamilyValue(),
  storage = memoryStorage(),
  termEngine = createTermEngine as (o: TermOptions) => SyncEngineLike<TermPlanRecord>,
} = {}) {
  const fake = fakeAuthClient(fakeSession());
  const current: { family: FamilyValue } = { family };
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <AuthProvider client={fake.client}>
      <EventsProvider storage={storage} createEngine={createFakeEngine}>
        <FamilyContext.Provider value={current.family}>
          <TermPlansProvider storage={storage} createEngine={termEngine}>
            {children}
          </TermPlansProvider>
        </FamilyContext.Provider>
      </EventsProvider>
    </AuthProvider>
  );
  const hook = renderHook(() => ({ plans: useTermPlans(), events: useEvents() }), { wrapper });
  /** Show the app a different family (or none), as FamilyProvider would after joining or leaving. */
  const setFamily = (next: FamilyValue) => {
    current.family = next;
    hook.rerender({});
  };
  return { fake, storage, setFamily, ...hook };
}

const termEngine = () => FakeTermEngine.instances[FakeTermEngine.instances.length - 1];
const eventsEngine = () => FakeEngine.instances[FakeEngine.instances.length - 1];

beforeEach(() => {
  FakeTermEngine.instances = [];
  FakeEngine.reset();
});

describe('TermPlansProvider', () => {
  it('createPlan is shared in a family and personal outside one', async () => {
    const { result } = setup();
    await waitFor(() => expect(termEngine()).toBeDefined());
    let id: string | null = null;
    await act(async () => {
      id = await result.current.plans.createPlan(2027, 2);
    });
    expect(id).toEqual(expect.any(String));
    const created = termEngine().created[0][0];
    expect(created).toEqual({ id, ownerId: 'user-1', visibility: 'shared', year: 2027, term: 2, doc: emptyDoc(2027, 2), updatedAt: null });
    await waitFor(() => expect(result.current.plans.plans.map(p => p.id)).toEqual([id]));
  });

  it('createPlan is personal without a family', async () => {
    const { result } = setup({ family: fakeFamilyValue({ family: null }) });
    await waitFor(() => expect(termEngine()).toBeDefined());
    await act(async () => {
      await result.current.plans.createPlan(2027, 1);
    });
    expect(termEngine().created[0][0].visibility).toBe('personal');
  });

  it('lists plans newest year and term first', async () => {
    const { result } = setup();
    await waitFor(() => expect(termEngine()).toBeDefined());
    await act(async () => {
      await result.current.plans.createPlan(2027, 1);
      await result.current.plans.createPlan(2028, 1);
      await result.current.plans.createPlan(2027, 3);
    });
    expect(result.current.plans.plans.map(p => [p.year, p.term])).toEqual([[2028, 1], [2027, 3], [2027, 1]]);
  });

  it('a newer plan is not editable: savePlan returns false and stores nothing', async () => {
    const { result } = setup();
    await waitFor(() => expect(termEngine()).toBeDefined());
    act(() => {
      termEngine().records[PLAN_ID] = record({ v: 2 });
      termEngine().emit();
    });
    let saved = true;
    await act(async () => {
      saved = await result.current.plans.savePlan(PLAN_ID, emptyDoc(2027, 1));
    });
    expect(saved).toBe(false);
    expect(termEngine().applied).toEqual([]);
  });

  it('savePlan and deletePlan store through one apply', async () => {
    const { result } = setup();
    await waitFor(() => expect(termEngine()).toBeDefined());
    act(() => {
      termEngine().records[PLAN_ID] = record(emptyDoc(2027, 1));
      termEngine().emit();
    });
    const doc = { ...emptyDoc(2027, 1), started: true };
    await act(async () => {
      expect(await result.current.plans.savePlan(PLAN_ID, doc)).toBe(true);
    });
    expect(termEngine().applied[0]).toEqual({ remove: [], update: [{ ...record(emptyDoc(2027, 1)), doc }], create: [] });
    await act(async () => {
      expect(await result.current.plans.deletePlan(PLAN_ID)).toBe(true);
    });
    expect(termEngine().applied[1]).toEqual({ remove: [PLAN_ID], update: [], create: [] });
    expect(result.current.plans.plans).toEqual([]);
  });

  it('addToCalendar saves synced only after the events are stored', async () => {
    const { result } = setup();
    await waitFor(() => expect(termEngine()).toBeDefined());
    act(() => {
      termEngine().records[PLAN_ID] = record(plannedDoc());
      termEngine().emit();
    });
    let release!: (ok: boolean) => void;
    eventsEngine().applyImpl = () => new Promise<boolean>(res => (release = res));

    let outcome: Awaited<ReturnType<typeof result.current.plans.addToCalendar>> | null = null;
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.plans.addToCalendar(PLAN_ID).then(o => {
        outcome = o;
      });
    });
    await waitFor(() => expect(eventsEngine().applied).toHaveLength(1));
    expect(termEngine().applied).toEqual([]);

    const changes = eventsEngine().applied[0];
    expect(changes.remove).toEqual([]);
    expect(changes.update).toEqual([]);
    // 2027 term 1 runs 03/02–09/04: nine Tuesdays.
    expect(changes.create).toHaveLength(9);
    const first = changes.create[0];
    expect(first).toMatchObject({ name: 'Swim · Pool', startTime: '16:00', endTime: '17:00', people: ['AV'], visibility: 'shared', memberIds: [], ownerId: 'user-1' });
    expect(first.occurrenceId).toEqual(expect.any(String));
    expect(first.repeat).toEqual({ every: 1, unit: 'week', until: plannedDoc().endDate });
    // The deterministic ids reach the events store unchanged (R3), so two phones write the same rows.
    const planned = planCalendar(record(plannedDoc()) as TermPlanRecord & { doc: TermPlanDoc }, {}, 'user-1', true);
    expect(changes.create.map(r => r.id)).toEqual(planned.changes.create.map(r => r.id));

    await act(async () => {
      release(true);
      await pending;
    });
    expect(outcome).toEqual({ ok: true, added: 9, removed: 0 });
    expect(termEngine().applied).toHaveLength(1);
    const savedDoc = termEngine().applied[0].update[0].doc as TermPlanDoc;
    expect(savedDoc.synced.p1).toEqual({ seriesId: first.occurrenceId, fingerprint: expect.any(String) });
  });

  it("addToCalendar keeps a removed placement's link while its events are not on this phone yet", async () => {
    const { result } = setup();
    await waitFor(() => expect(termEngine()).toBeDefined());
    const made = planCalendar(record(plannedDoc()) as TermPlanRecord & { doc: TermPlanDoc }, {}, 'user-1', true);
    act(() => {
      // Placed and added on another phone, then unplaced; this phone hasn't loaded the events.
      termEngine().records[PLAN_ID] = record({ ...plannedDoc(), placements: [], synced: made.synced });
      termEngine().emit();
    });
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.plans.addToCalendar(PLAN_ID);
    });
    expect(outcome).toEqual({ ok: true, added: 0, removed: 0 });
    const savedDoc = termEngine().applied[0].update[0].doc as TermPlanDoc;
    expect(Object.values(savedDoc.synced)).toEqual([made.synced.p1]);
  });

  it('addToCalendar keeps the plan unchanged when the events could not be stored', async () => {
    const { result } = setup();
    await waitFor(() => expect(termEngine()).toBeDefined());
    act(() => {
      termEngine().records[PLAN_ID] = record(plannedDoc());
      termEngine().emit();
    });
    eventsEngine().applyResult = false;
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.plans.addToCalendar(PLAN_ID);
    });
    expect(outcome).toEqual({ ok: false, message: "Couldn't save. Try again." });
    expect(termEngine().applied).toEqual([]);
  });

  it('addToCalendar on a plan that is gone or newer says so', async () => {
    const { result } = setup();
    await waitFor(() => expect(termEngine()).toBeDefined());
    await act(async () => {
      expect(await result.current.plans.addToCalendar(PLAN_ID)).toEqual({ ok: false, message: 'This plan was deleted.' });
    });
    act(() => {
      termEngine().records[PLAN_ID] = record({ v: 2 });
      termEngine().emit();
    });
    await act(async () => {
      expect(await result.current.plans.addToCalendar(PLAN_ID)).toEqual({ ok: false, message: 'Update Plan-Me to open this plan.' });
    });
    expect(eventsEngine().applied).toEqual([]);
  });

  it('fetches every plan again when the family changes, but not on first render', async () => {
    const { setFamily } = setup();
    await waitFor(() => expect(termEngine()).toBeDefined());
    expect(termEngine().syncs).toEqual([]);

    const base = fakeFamilyValue();
    act(() => setFamily(fakeFamilyValue({ family: null })));
    expect(termEngine().syncs).toEqual([true]);

    act(() => setFamily(fakeFamilyValue({ family: { ...base.family!, id: 'fam-2' } })));
    expect(termEngine().syncs).toEqual([true, true]);

    // Same family, new value object: no extra fetch.
    act(() => setFamily(fakeFamilyValue({ family: { ...base.family!, id: 'fam-2', name: 'Renamed' } })));
    expect(termEngine().syncs).toEqual([true, true]);
  });

  it('sign-out clears the term plan storage', async () => {
    const storage = memoryStorage();
    const realEngine = (options: TermOptions) => new SyncEngine<TermPlanRecord, TermPlanRow>({ ...options, canSync: false, realtime: false });
    const { result } = setup({ storage, termEngine: realEngine });
    await waitFor(() => expect(result.current.plans.status.state).toBe('offline'));
    await act(async () => {
      expect(await result.current.plans.createPlan(2027, 1)).toEqual(expect.any(String));
    });
    expect(storage.dump()['planme:termplans:user-1']).toBeDefined();
    await act(async () => {
      expect(await result.current.events.signOutAndForget()).toEqual({ ok: true });
    });
    const left = Object.keys(storage.dump()).filter(k => k.startsWith('planme:term'));
    expect(left).toEqual([]);
    expect(eventsEngine().cleared).toBe(true);
  });

  it('sign-out still completes when clearing term plans fails', async () => {
    const failing = (options: TermOptions) => {
      const engine = new FakeTermEngine(options);
      engine.clearLocalData = async () => {
        throw new Error('storage gone');
      };
      return engine;
    };
    const { result } = setup({ termEngine: failing });
    await waitFor(() => expect(termEngine()).toBeDefined());
    await act(async () => {
      expect(await result.current.events.signOutAndForget()).toEqual({ ok: true });
    });
    expect(eventsEngine().cleared).toBe(true);
  });
});
