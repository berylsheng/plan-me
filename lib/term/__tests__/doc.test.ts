import {
  emptyDoc,
  isEditable,
  isTermPlanDoc,
  nextColour,
  place,
  placedSessionIds,
  removeChild,
  removeGroup,
  replace,
  sessionById,
  unplace,
  upsertChild,
  upsertGroup,
} from '../doc';
import type { Group, TermPlanDoc, TermPlanRecord } from '../types';

const ballet: Group = {
  id: 'g1',
  childId: 'c1',
  name: 'Ballet',
  priority: 'high',
  pick: 1,
  sessions: [
    { id: 's1', weekday: 2, start: '16:00', end: '17:00', location: 'Hall' },
    { id: 's2', weekday: 4, start: '17:00', end: '18:00' },
  ],
};

const swimming: Group = {
  id: 'g2',
  childId: 'c2',
  name: 'Swimming',
  priority: 'medium',
  pick: null,
  sessions: [{ id: 's3', weekday: 6, start: '09:00', end: '09:30' }],
};

function fullDoc(): TermPlanDoc {
  return {
    ...emptyDoc(2027, 2),
    started: true,
    children: [
      { id: 'c1', name: 'Mia', tag: 'MIA', colour: 0 },
      { id: 'c2', name: 'Leo', tag: 'LEO', colour: 1 },
    ],
    groups: [ballet, swimming],
    placements: [
      { id: 'p1', sessionId: 's1' },
      { id: 'p3', sessionId: 's3' },
    ],
    confirmed: [
      { level: 'high', childId: 'c1' },
      { level: 'medium', childId: 'c2' },
    ],
    childOrder: ['c1', 'c2'],
    synced: { p1: { seriesId: 'e1', fingerprint: 'f1' } },
  };
}

const record = (doc: unknown): TermPlanRecord => ({
  id: 'r1',
  ownerId: null,
  visibility: 'shared',
  year: 2027,
  term: 2,
  doc,
  updatedAt: null,
});

describe('emptyDoc', () => {
  it('fills dates from the built-in table', () => {
    const doc = emptyDoc(2027, 2);
    expect(doc).toMatchObject({ v: 1, startDate: '2027-04-27', endDate: '2027-07-02', mode: 'together', allowApart: false, started: false });
    expect(doc.children).toEqual([]);
    expect(doc.synced).toEqual({});
  });

  it('leaves dates blank for a year not in the table', () => {
    expect(emptyDoc(2035, 1)).toMatchObject({ startDate: '', endDate: '' });
  });
});

describe('isTermPlanDoc', () => {
  it('accepts an empty doc', () => {
    expect(isTermPlanDoc(emptyDoc(2027, 2))).toBe(true);
  });

  it('accepts a JSON round trip of a full doc', () => {
    expect(isTermPlanDoc(JSON.parse(JSON.stringify(fullDoc())))).toBe(true);
  });

  it('rejects another version', () => {
    expect(isTermPlanDoc({ v: 2 })).toBe(false);
    expect(isTermPlanDoc({ ...fullDoc(), v: 2 })).toBe(false);
  });

  it('rejects a missing field', () => {
    const { childOrder: _, ...doc } = fullDoc();
    expect(isTermPlanDoc(doc)).toBe(false);
  });

  it('rejects a bad weekday', () => {
    const doc = fullDoc();
    doc.groups[0] = { ...ballet, sessions: [{ ...ballet.sessions[0], weekday: 8 as never }] };
    expect(isTermPlanDoc(doc)).toBe(false);
  });

  it('rejects a time that is not HH:mm', () => {
    const doc = fullDoc();
    doc.groups[0] = { ...ballet, sessions: [{ ...ballet.sessions[0], start: '9:00' }] };
    expect(isTermPlanDoc(doc)).toBe(false);
  });

  it('rejects a pick that is not an integer', () => {
    const doc = fullDoc();
    doc.groups[0] = { ...ballet, pick: 1.5 };
    expect(isTermPlanDoc(doc)).toBe(false);
  });

  it('rejects null and non-objects', () => {
    expect(isTermPlanDoc(null)).toBe(false);
    expect(isTermPlanDoc('doc')).toBe(false);
  });
});

describe('isEditable', () => {
  it('unknown version is kept read-only', () => {
    expect(isEditable(record({ v: 2 }))).toBe(false);
  });

  it('a valid doc is editable', () => {
    expect(isEditable(record(fullDoc()))).toBe(true);
  });
});

describe('lookups', () => {
  it('sessionById maps each session to its group and child', () => {
    const map = sessionById(fullDoc());
    expect(map.size).toBe(3);
    expect(map.get('s2')).toMatchObject({ session: { id: 's2' }, group: { id: 'g1' }, child: { id: 'c1' } });
  });

  it('placedSessionIds lists placed sessions', () => {
    expect(placedSessionIds(fullDoc())).toEqual(new Set(['s1', 's3']));
  });
});

describe('children', () => {
  it('upsertChild adds a new child and replaces an existing one', () => {
    const added = upsertChild(emptyDoc(2027, 2), { id: 'c1', name: 'Mia', tag: 'MIA', colour: 0 });
    expect(added.children).toHaveLength(1);
    const renamed = upsertChild(added, { id: 'c1', name: 'Amelia', tag: 'MIA', colour: 0 });
    expect(renamed.children).toEqual([{ id: 'c1', name: 'Amelia', tag: 'MIA', colour: 0 }]);
  });

  it('removeChild removes its groups, placements, confirmations and childOrder entry', () => {
    const doc = removeChild(fullDoc(), 'c1');
    expect(doc.children.map((c) => c.id)).toEqual(['c2']);
    expect(doc.groups.map((g) => g.id)).toEqual(['g2']);
    expect(doc.placements).toEqual([{ id: 'p3', sessionId: 's3' }]);
    expect(doc.confirmed).toEqual([{ level: 'medium', childId: 'c2' }]);
    expect(doc.childOrder).toEqual(['c2']);
  });

  it('nextColour picks the smallest colour not in use', () => {
    expect(nextColour(emptyDoc(2027, 2))).toBe(0);
    expect(nextColour(fullDoc())).toBe(2);
    expect(nextColour(removeChild(fullDoc(), 'c1'))).toBe(0);
  });
});

describe('groups', () => {
  it('removing a group drops its placements', () => {
    const doc = removeGroup(fullDoc(), 'g1');
    expect(doc.groups.map((g) => g.id)).toEqual(['g2']);
    expect(doc.placements).toEqual([{ id: 'p3', sessionId: 's3' }]);
  });

  it('editing a session keeps its placement', () => {
    const edited = { ...ballet, sessions: [{ ...ballet.sessions[0], start: '15:30' }, ballet.sessions[1]] };
    const doc = upsertGroup(fullDoc(), edited);
    expect(doc.groups[0].sessions[0].start).toBe('15:30');
    expect(doc.placements).toContainEqual({ id: 'p1', sessionId: 's1' });
  });

  it('removing a session from a group drops its placement', () => {
    const doc = upsertGroup(fullDoc(), { ...ballet, sessions: [ballet.sessions[1]] });
    expect(doc.placements).toEqual([{ id: 'p3', sessionId: 's3' }]);
  });

  it('upsertGroup adds a new group', () => {
    const doc = upsertGroup(emptyDoc(2027, 2), ballet);
    expect(doc.groups).toEqual([ballet]);
  });
});

describe('placements', () => {
  it('place adds a placement', () => {
    const doc = place(fullDoc(), 's2', 'p2');
    expect(doc.placements).toContainEqual({ id: 'p2', sessionId: 's2' });
  });

  it('place twice is a no-op', () => {
    const once = place(fullDoc(), 's2', 'p2');
    const twice = place(once, 's2', 'p9');
    expect(twice).toBe(once);
    expect(twice.placements.filter((p) => p.sessionId === 's2')).toEqual([{ id: 'p2', sessionId: 's2' }]);
  });

  it('unplace removes a placement', () => {
    expect(unplace(fullDoc(), 'p1').placements).toEqual([{ id: 'p3', sessionId: 's3' }]);
  });

  it('replace removes the target and adds the new one', () => {
    const doc = replace(fullDoc(), 'p1', 's2', 'p2');
    expect(doc.placements).toEqual([
      { id: 'p3', sessionId: 's3' },
      { id: 'p2', sessionId: 's2' },
    ]);
  });

  it('helpers do not mutate the input', () => {
    const doc = fullDoc();
    const copy = JSON.parse(JSON.stringify(doc));
    removeChild(doc, 'c1');
    removeGroup(doc, 'g2');
    replace(doc, 'p1', 's2', 'p2');
    expect(doc).toEqual(copy);
  });
});
