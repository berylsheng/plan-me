import type { EventRecord } from '../../events/rows';
import { isUuid } from '../../events/uuid';
import { eventTitle, fingerprint, firstDateOn, planCalendar } from '../calendarSync';
import { place, unplace } from '../doc';
import type { TermPlanDoc, TermPlanRecord } from '../types';

// Term 2 2027: Tue 27/04 to Fri 02/07.
function makeDoc(): TermPlanDoc {
  return {
    v: 1,
    startDate: '2027-04-27',
    endDate: '2027-07-02',
    mode: 'together',
    allowApart: false,
    children: [
      { id: 'c1', name: 'Ava', tag: 'AZ', colour: 0 },
      { id: 'c2', name: 'Ben', tag: 'BZ', colour: 1 },
    ],
    groups: [
      {
        id: 'g1',
        childId: 'c1',
        name: 'Ballet',
        priority: 'high',
        pick: 1,
        sessions: [
          { id: 's1', weekday: 1, start: '16:00', end: '17:00', location: 'Hall' },
          { id: 's2', weekday: 3, start: '17:00', end: '18:00' },
        ],
      },
      {
        id: 'g2',
        childId: 'c2',
        name: 'Swimming',
        priority: 'medium',
        pick: null,
        sessions: [{ id: 's3', weekday: 1, start: '16:30', end: '17:30', location: 'Pool' }],
      },
    ],
    placements: [{ id: 'p1', sessionId: 's1' }],
    started: true,
    confirmed: [],
    childOrder: [],
    synced: {},
  };
}

const plan = (doc: TermPlanDoc, id = 'plan-1'): TermPlanRecord & { doc: TermPlanDoc } => ({
  id,
  ownerId: 'u1',
  visibility: 'personal',
  year: 2027,
  term: 2,
  doc,
  updatedAt: null,
});

/** Runs planCalendar and returns the doc and records as they would be after applying it. */
function applied(doc: TermPlanDoc, records: Record<string, EventRecord> = {}, inFamily = false) {
  const result = planCalendar(plan(doc), records, 'u1', inFamily);
  const next = { ...records };
  for (const id of result.changes.remove) delete next[id];
  for (const r of result.changes.create) next[r.id] = r;
  return { result, doc: { ...doc, synced: result.synced }, records: next };
}

const userEvent: EventRecord = {
  id: '11111111-1111-4111-8111-111111111111',
  dateKey: '2027-05-03',
  name: 'Dentist',
  startTime: '09:00',
  endTime: '10:00',
  occurrenceId: '22222222-2222-4222-8222-222222222222',
  ownerId: 'u1',
  visibility: 'personal',
  memberIds: [],
  updatedAt: '2027-04-01T00:00:00Z',
};

describe('firstDateOn', () => {
  it('finds the first date on the weekday on or after the start', () => {
    expect(firstDateOn('2027-04-27', '2027-07-02', 1)).toBe('2027-05-03');
    expect(firstDateOn('2027-04-27', '2027-07-02', 2)).toBe('2027-04-27');
    expect(firstDateOn('2027-04-27', '2027-07-02', 7)).toBe('2027-05-02');
  });

  it('is null when no date in the term falls on the weekday', () => {
    expect(firstDateOn('2027-04-27', '2027-04-28', 5)).toBeNull();
  });

  it('is null when the term dates are missing', () => {
    expect(firstDateOn('', '2027-07-02', 1)).toBeNull();
    expect(firstDateOn('2027-04-27', '', 1)).toBeNull();
  });
});

describe('eventTitle', () => {
  it('is the activity, with the location when there is one', () => {
    expect(eventTitle('Ballet')).toBe('Ballet');
    expect(eventTitle('Ballet', '  ')).toBe('Ballet');
    expect(eventTitle('Ballet', 'Hall')).toBe('Ballet · Hall');
  });

  it('is at most 200 characters', () => {
    expect(Array.from(eventTitle('a'.repeat(150), 'b'.repeat(150)))).toHaveLength(200);
  });
});

describe('fingerprint', () => {
  const doc = makeDoc();
  const p = doc.placements[0];
  const base = fingerprint(doc, p, 'personal');

  it('is stable', () => {
    expect(fingerprint(makeDoc(), p, 'personal')).toBe(base);
  });

  it.each([
    ['weekday', (d: TermPlanDoc) => (d.groups[0].sessions[0].weekday = 2)],
    ['start', (d: TermPlanDoc) => (d.groups[0].sessions[0].start = '15:00')],
    ['end', (d: TermPlanDoc) => (d.groups[0].sessions[0].end = '18:00')],
    ['location', (d: TermPlanDoc) => (d.groups[0].sessions[0].location = 'Gym')],
    ['group name', (d: TermPlanDoc) => (d.groups[0].name = 'Tap')],
    ['child tag', (d: TermPlanDoc) => (d.children[0].tag = 'AX')],
    ['term start', (d: TermPlanDoc) => (d.startDate = '2027-04-26')],
    ['term end', (d: TermPlanDoc) => (d.endDate = '2027-07-03')],
  ])('changes with the %s', (_, change) => {
    const changed = makeDoc();
    change(changed);
    expect(fingerprint(changed, p, 'personal')).not.toBe(base);
  });

  it('changes with the visibility', () => {
    expect(fingerprint(doc, p, 'shared')).not.toBe(base);
  });
});

describe('planCalendar', () => {
  it('creates weekly events through the end date inclusive', () => {
    const doc = makeDoc();
    doc.endDate = '2027-06-28'; // a Monday
    const { result } = applied(doc);
    const created = result.changes.create;
    expect(created.map((r) => r.dateKey)).toEqual([
      '2027-05-03',
      '2027-05-10',
      '2027-05-17',
      '2027-05-24',
      '2027-05-31',
      '2027-06-07',
      '2027-06-14',
      '2027-06-21',
      '2027-06-28',
    ]);
    const seriesId = result.synced.p1.seriesId;
    expect(isUuid(seriesId)).toBe(true);
    for (const r of created) {
      expect(isUuid(r.id)).toBe(true);
      expect(r).toEqual({
        id: r.id,
        dateKey: r.dateKey,
        name: 'Ballet · Hall',
        startTime: '16:00',
        endTime: '17:00',
        people: ['AZ'],
        occurrenceId: seriesId,
        repeat: { every: 1, unit: 'week', until: '2027-06-28' },
        ownerId: 'u1',
        visibility: 'personal',
        memberIds: [],
        updatedAt: null,
      });
    }
    expect(new Set(created.map((r) => r.id)).size).toBe(created.length);
    expect(result.added).toBe(9);
    expect(result.removed).toBe(0);
    expect(result.changes.remove).toEqual([]);
    expect(result.changes.update).toEqual([]);
    expect(result.synced).toEqual({ p1: { seriesId, fingerprint: fingerprint(doc, doc.placements[0], 'personal') } });
  });

  it('makes the same ids on every call and on two phones with the same plan', () => {
    const one = planCalendar(plan(makeDoc()), {}, 'u1', false);
    const again = planCalendar(plan(makeDoc()), {}, 'u1', false);
    const otherPhone = planCalendar(plan(makeDoc()), { [userEvent.id]: userEvent }, 'u2', false);
    const ids = one.changes.create.map((r) => r.id);
    expect(again.changes.create.map((r) => r.id)).toEqual(ids);
    expect(otherPhone.changes.create.map((r) => r.id)).toEqual(ids);
    expect(otherPhone.synced).toEqual(one.synced);
  });

  it('makes different ids for a different plan', () => {
    const one = planCalendar(plan(makeDoc(), 'plan-1'), {}, 'u1', false);
    const two = planCalendar(plan(makeDoc(), 'plan-2'), {}, 'u1', false);
    expect(two.changes.create[0].id).not.toBe(one.changes.create[0].id);
  });

  it('no date in range makes no series', () => {
    const doc = makeDoc();
    doc.startDate = '2027-04-27'; // Tue
    doc.endDate = '2027-04-28'; // Wed
    doc.groups[0].sessions[0].weekday = 5;
    const { result } = applied(doc);
    expect(result.changes).toEqual({ remove: [], update: [], create: [] });
    expect(result.synced).toEqual({});
    expect(result.added).toBe(0);
  });

  it('deletes an old series when the session no longer has a date in the term', () => {
    const first = applied(makeDoc());
    const doc = { ...first.doc, endDate: '2027-05-02' }; // the Monday sessions now fall outside
    const { result } = applied(doc, first.records);
    expect([...result.changes.remove].sort()).toEqual(Object.keys(first.records).sort());
    expect(result.changes.create).toEqual([]);
    // The placement is still there: it keeps its series id (to chain from) but nothing made.
    expect(result.synced).toEqual({ p1: { seriesId: first.doc.synced.p1.seriesId, fingerprint: '' } });
  });

  it('a removed placement deletes its series', () => {
    const first = applied(makeDoc());
    const records = { ...first.records, [userEvent.id]: userEvent };
    const { result, records: after } = applied(unplace(first.doc, 'p1'), records);
    expect([...result.changes.remove].sort()).toEqual(Object.keys(first.records).sort());
    expect(result.changes.create).toEqual([]);
    expect(result.removed).toBe(first.result.added);
    expect(result.synced).toEqual({});
    expect(after).toEqual({ [userEvent.id]: userEvent });
  });

  it('leaves an occurrence that was edited out of the series', () => {
    const first = applied(makeDoc());
    const [editedId] = Object.keys(first.records);
    const { occurrenceId: _dropped, ...rest } = first.records[editedId];
    const edited: EventRecord = { ...rest, name: 'Ballet (moved)' };
    const { result } = applied(unplace(first.doc, 'p1'), { ...first.records, [editedId]: edited });
    expect(result.changes.remove).not.toContain(editedId);
    expect(result.removed).toBe(first.result.added - 1);
  });

  it.each([
    ['name', { name: 'Ballet (with Gran)' }],
    ['start time', { startTime: '16:15' }],
    ['end time', { endTime: '17:30' }],
    ['people', { people: ['AZ', 'BZ'] }],
    ['visibility', { visibility: 'shared' as const }],
    ['family members', { memberIds: ['u2'] }],
  ])('keeps an occurrence whose %s was edited on Home, even still in the series', (_, change) => {
    const first = applied(makeDoc());
    const [editedId] = Object.keys(first.records);
    // An edit with the date unchanged keeps the series id (lib/events/editForm.ts).
    const edited: EventRecord = { ...first.records[editedId], ...change };
    expect(edited.occurrenceId).toBe(first.doc.synced.p1.seriesId);
    const records = { ...first.records, [editedId]: edited };
    const { result, records: after } = applied(unplace(first.doc, 'p1'), records);
    expect(result.changes.remove).not.toContain(editedId);
    expect(result.removed).toBe(first.result.added - 1);
    expect(after[editedId]).toEqual(edited);
  });

  it('keeps an occurrence edited on Home when its session changes', () => {
    const first = applied(makeDoc());
    const [editedId] = Object.keys(first.records);
    const edited: EventRecord = { ...first.records[editedId], startTime: '16:15' };
    const doc = structuredClone(first.doc);
    doc.groups[0].sessions[0].start = '15:30';
    const { result } = applied(doc, { ...first.records, [editedId]: edited });
    expect(result.changes.remove).not.toContain(editedId);
    expect(result.removed).toBe(first.result.added - 1);
  });

  it('still removes an unedited occurrence, but not a lookalike with an id the plan did not make', () => {
    const first = applied(makeDoc());
    const [someId] = Object.keys(first.records);
    const otherId = '33333333-3333-4333-8333-333333333333';
    // Same contents and series, but an id the plan wouldn't make for that date.
    const lookalike: EventRecord = { ...first.records[someId], id: otherId };
    const records = { ...first.records, [otherId]: lookalike };
    const { result } = applied(unplace(first.doc, 'p1'), records);
    expect([...result.changes.remove].sort()).toEqual(Object.keys(first.records).sort());
    expect(result.changes.remove).not.toContain(otherId);
  });

  it('a changed session recreates its series', () => {
    const first = applied(makeDoc());
    const doc = structuredClone(first.doc);
    doc.groups[0].sessions[0].start = '15:30';
    const { result } = applied(doc, first.records);
    const oldIds = Object.keys(first.records).sort();
    expect([...result.changes.remove].sort()).toEqual(oldIds);
    expect(result.changes.create).toHaveLength(oldIds.length);
    for (const r of result.changes.create) {
      expect(oldIds).not.toContain(r.id);
      expect(r.startTime).toBe('15:30');
    }
    expect(result.synced.p1.seriesId).not.toBe(first.doc.synced.p1.seriesId);
    expect(result.changes.update).toEqual([]);
  });

  it('an unchanged plan gives empty changes', () => {
    const first = applied(makeDoc());
    const { result } = applied(first.doc, first.records);
    expect(result.changes).toEqual({ remove: [], update: [], create: [] });
    expect(result.synced).toEqual(first.doc.synced);
    expect(result.added).toBe(0);
    expect(result.removed).toBe(0);
  });

  it('keeps single occurrences the user deleted from an unchanged series deleted', () => {
    const first = applied(makeDoc());
    const records = { ...first.records };
    delete records[Object.keys(records)[0]];
    const { result } = applied(first.doc, records);
    expect(result.changes.create).toEqual([]);
  });

  it('re-adding a removed session makes new event ids', () => {
    const first = applied(makeDoc());
    const removed = applied(unplace(first.doc, 'p1'), first.records);
    const readded = applied(place(removed.doc, 's1', 'p9'), removed.records);
    const oldIds = Object.keys(first.records);
    expect(readded.result.changes.create).toHaveLength(oldIds.length);
    for (const r of readded.result.changes.create) expect(oldIds).not.toContain(r.id);
    expect(Object.keys(readded.result.synced)).toEqual(['p9']);
  });

  it('never reuses a series id when a session changes back (A to B to A)', () => {
    const a = applied(makeDoc());
    const toB = structuredClone(a.doc);
    toB.groups[0].sessions[0].start = '15:30';
    const b = applied(toB, a.records);
    const backToA = structuredClone(b.doc);
    backToA.groups[0].sessions[0].start = '16:00';
    const again = applied(backToA, b.records);
    const firstIds = a.result.changes.create.map((r) => r.id);
    expect(again.result.changes.create).toHaveLength(firstIds.length);
    for (const r of again.result.changes.create) expect(firstIds).not.toContain(r.id);
    expect(again.result.synced.p1.seriesId).not.toBe(a.result.synced.p1.seriesId);
    expect(again.result.synced.p1.fingerprint).toBe(a.result.synced.p1.fingerprint);
  });

  it('never reuses a series id when the visibility changes back (shared to personal to shared)', () => {
    const shared = applied(makeDoc(), {}, true);
    const personal = applied(shared.doc, shared.records, false);
    const sharedAgain = applied(personal.doc, personal.records, true);
    const firstIds = shared.result.changes.create.map((r) => r.id);
    expect(sharedAgain.result.changes.create).toHaveLength(firstIds.length);
    for (const r of sharedAgain.result.changes.create) expect(firstIds).not.toContain(r.id);
  });

  it('never reuses a series id when a session leaves the term and comes back', () => {
    const first = applied(makeDoc());
    const out = applied({ ...first.doc, endDate: '2027-05-02' }, first.records);
    expect(out.result.removed).toBe(first.result.added);
    const back = applied({ ...out.doc, endDate: first.doc.endDate }, out.records);
    const firstIds = first.result.changes.create.map((r) => r.id);
    expect(back.result.changes.create).toHaveLength(firstIds.length);
    for (const r of back.result.changes.create) expect(firstIds).not.toContain(r.id);
  });

  it('drops a cleared link once its placement is removed or its session comes back', () => {
    const first = applied(makeDoc());
    const out = applied({ ...first.doc, endDate: '2027-05-02' }, first.records);
    expect(out.doc.synced.p1.fingerprint).toBe('');
    expect(applied(unplace(out.doc, 'p1'), out.records).result.synced).toEqual({});
    const back = applied({ ...out.doc, endDate: first.doc.endDate }, out.records);
    expect(Object.keys(back.result.synced)).toEqual(['p1']);
  });

  it('two phones holding the same doc still make the same ids after a change', () => {
    const first = applied(makeDoc());
    const doc = structuredClone(first.doc);
    doc.groups[0].sessions[0].start = '15:30';
    const one = planCalendar(plan(doc), first.records, 'u1', false);
    const two = planCalendar(plan(structuredClone(doc)), first.records, 'u2', false);
    expect(two.changes.create.map((r) => r.id)).toEqual(one.changes.create.map((r) => r.id));
    expect(two.synced).toEqual(one.synced);
  });

  describe('a stale series with none of its events on this phone', () => {
    it("keeps a removed placement's link so the next run tries again", () => {
      const first = applied(makeDoc());
      // Events not loaded yet (a fresh or offline phone).
      const empty = applied(unplace(first.doc, 'p1'), {});
      expect(empty.result.changes.remove).toEqual([]);
      expect(Object.values(empty.result.synced)).toEqual([first.doc.synced.p1]);
      // Once the events arrive, the next run removes them and forgets the link.
      const later = applied(empty.doc, first.records);
      expect([...later.result.changes.remove].sort()).toEqual(Object.keys(first.records).sort());
      expect(later.result.synced).toEqual({});
    });

    it("keeps a changed placement's old link beside its new one", () => {
      const first = applied(makeDoc());
      const doc = structuredClone(first.doc);
      doc.groups[0].sessions[0].start = '15:30';
      const changed = applied(doc, {});
      expect(changed.result.changes.create.length).toBeGreaterThan(0);
      expect(Object.values(changed.result.synced)).toContainEqual(first.doc.synced.p1);
      expect(changed.result.synced.p1.seriesId).not.toBe(first.doc.synced.p1.seriesId);
      // Next run with the old events loaded: they go, the new series stays.
      const later = applied(changed.doc, { ...first.records, ...changed.records });
      expect([...later.result.changes.remove].sort()).toEqual(Object.keys(first.records).sort());
      expect(later.result.changes.create).toEqual([]);
      expect(later.result.synced).toEqual({ p1: changed.result.synced.p1 });
    });

    it('keeps the link of a session that left the term, and treats it as unchanged when it comes back', () => {
      const first = applied(makeDoc());
      const out = applied({ ...first.doc, endDate: '2027-05-02' }, {});
      expect(out.result.synced.p1).toEqual(first.doc.synced.p1);
      const back = applied({ ...out.doc, endDate: first.doc.endDate }, first.records);
      expect(back.result.changes).toEqual({ remove: [], update: [], create: [] });
    });

    it('drops the link once only events the user edited are left', () => {
      const first = applied(makeDoc());
      const [editedId] = Object.keys(first.records);
      const edited: EventRecord = { ...first.records[editedId], name: 'Ballet (with Gran)' };
      const { result } = applied(unplace(first.doc, 'p1'), { [editedId]: edited });
      expect(result.changes.remove).toEqual([]);
      expect(result.synced).toEqual({});
    });
  });

  it('visibility follows inFamily', () => {
    const personal = planCalendar(plan(makeDoc()), {}, 'u1', false);
    const shared = planCalendar(plan(makeDoc()), {}, 'u1', true);
    expect(personal.changes.create.every((r) => r.visibility === 'personal')).toBe(true);
    expect(shared.changes.create.every((r) => r.visibility === 'shared')).toBe(true);
    expect(shared.changes.create[0].id).not.toBe(personal.changes.create[0].id);
  });

  it('joining a family recreates the series as shared', () => {
    const first = applied(makeDoc(), {}, false);
    const { result } = applied(first.doc, first.records, true);
    expect(result.changes.remove).toHaveLength(first.result.added);
    expect(result.changes.create.every((r) => r.visibility === 'shared')).toBe(true);
  });

  it('leaving the family as its last member replaces the series once, with no duplicates', () => {
    const first = applied(makeDoc(), {}, true);
    // The server turns the last member's shared events personal when the family goes.
    const demoted: Record<string, EventRecord> = {};
    for (const [id, r] of Object.entries(first.records)) demoted[id] = { ...r, visibility: 'personal' };
    const { result, records: after } = applied(first.doc, demoted, false);
    expect([...result.changes.remove].sort()).toEqual(Object.keys(first.records).sort());
    expect(result.changes.create).toHaveLength(first.result.added);
    expect(Object.keys(after)).toHaveLength(first.result.added);
    expect(Object.values(after).every((r) => r.visibility === 'personal')).toBe(true);
  });

  it('clashes counts problems of kind clash', () => {
    const doc = makeDoc();
    expect(planCalendar(plan(doc), {}, 'u1', false).clashes).toBe(0);
    // s3 (Ben, Pool, Mon 16:30) overlaps s1 (Ava, Hall, Mon 16:00) at a different place.
    doc.placements.push({ id: 'p2', sessionId: 's3' });
    expect(planCalendar(plan(doc), {}, 'u1', false).clashes).toBe(1);
    expect(planCalendar(plan({ ...doc, allowApart: true }), {}, 'u1', false).clashes).toBe(0);
  });

  it('never removes or updates events the plan did not make', () => {
    const first = applied({
      ...makeDoc(),
      placements: [
        { id: 'p1', sessionId: 's1' },
        { id: 'p2', sessionId: 's2' },
      ],
    });
    const records = { ...first.records, [userEvent.id]: userEvent };
    const doc = structuredClone(first.doc);
    doc.groups[0].name = 'Tap';
    doc.placements = [{ id: 'p2', sessionId: 's2' }];
    const { result } = applied(doc, records);
    expect(result.changes.remove.length).toBeGreaterThan(0);
    expect(result.changes.remove).not.toContain(userEvent.id);
    expect(result.changes.update).toEqual([]);
  });
});
