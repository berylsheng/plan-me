import { emptyDoc } from '../doc';
import { suggest } from '../suggest';
import type { Group, Priority, Session, TermPlanDoc, Weekday } from '../types';

const session = (id: string, weekday: Weekday, start: string, end: string, location?: string): Session => ({
  id,
  weekday,
  start,
  end,
  location,
});

const group = (id: string, name: string, priority: Priority, pick: number | null, sessions: Session[]): Group => ({
  id,
  childId: 'c1',
  name,
  priority,
  pick,
  sessions,
});

function doc(groups: Group[], placed: string[]): TermPlanDoc {
  return {
    ...emptyDoc(2027, 1),
    started: true,
    children: [{ id: 'c1', name: 'Mia', tag: 'MIA', colour: 0 }],
    groups,
    placements: placed.map((sessionId) => ({ id: `p-${sessionId}`, sessionId })),
  };
}

const swimming = group('swim', 'Swimming', 'medium', null, [session('swim-tue', 2, '16:30', '17:15', 'Pool')]);

const ballet = (alternatives: Session[]) =>
  group('ballet', 'Ballet', 'high', 1, [session('b-tue', 2, '16:00', '17:00', 'Hall'), ...alternatives]);

describe('suggest', () => {
  it('proposes moving High Ballet to its unplaced alternative to clear a clash with Medium Swimming', () => {
    const plan = doc([ballet([session('b-thu', 4, '17:00', '18:00', 'Hall')]), swimming], ['b-tue', 'swim-tue']);
    expect(suggest(plan, ['swim'], ['ballet'])).toEqual([
      {
        placementId: 'p-b-tue',
        toSessionId: 'b-thu',
        clash: { kind: 'clash', a: 'b-tue', b: 'swim-tue' },
        text: 'Move Ballet (Mia) from Tue 4:00 pm to Thu 5:00 pm so Swimming fits',
      },
    ]);
  });

  it('never proposes moving a group with no unplaced sessions', () => {
    const plan = doc([ballet([]), swimming], ['b-tue', 'swim-tue']);
    expect(suggest(plan, ['swim'], ['ballet'])).toEqual([]);
  });

  it('never proposes moving a group that is not movable', () => {
    const plan = doc([ballet([session('b-thu', 4, '17:00', '18:00', 'Hall')]), swimming], ['b-tue', 'swim-tue']);
    expect(suggest(plan, ['swim'], [])).toEqual([]);
  });

  it('never proposes a move that adds clashes overall', () => {
    const art = group('art', 'Art', 'high', null, [
      session('art-thu', 4, '17:00', '18:00', 'Studio'),
      session('art-thu-b', 4, '17:30', '18:30', 'Studio'),
    ]);
    const plan = doc(
      [ballet([session('b-thu', 4, '17:00', '18:00', 'Hall')]), swimming, art],
      ['b-tue', 'swim-tue', 'art-thu', 'art-thu-b'],
    );
    // Only the Ballet-Swimming clash involves Swimming; the Art pair clashes with each other already.
    expect(suggest(plan, ['swim'], ['ballet', 'art'])).toEqual([]);
  });

  it('never proposes a move that swaps the target clash for a different one', () => {
    const art = group('art', 'Art', 'high', null, [session('art-thu', 4, '17:00', '18:00', 'Studio')]);
    const plan = doc(
      [ballet([session('b-thu', 4, '17:00', '18:00', 'Hall')]), swimming, art],
      ['b-tue', 'swim-tue', 'art-thu'],
    );
    // Moving Ballet to Thu clears the Swimming clash but creates a Ballet-Art clash: total stays 1.
    expect(suggest(plan, ['swim'], ['ballet'])).toEqual([]);
  });

  it('never proposes a move that still clashes with the session it is meant to clear', () => {
    const plan = doc([ballet([session('b-tue-late', 2, '17:00', '17:30', 'Hall')]), swimming], ['b-tue', 'swim-tue']);
    expect(suggest(plan, ['swim'], ['ballet'])).toEqual([]);
  });

  it('gives at most one suggestion per clash, the best by score', () => {
    const plan = doc(
      [
        ballet([session('b-fri', 5, '17:00', '18:00', 'Hall'), session('b-thu', 4, '16:00', '17:00', 'Hall')]),
        swimming,
      ],
      ['b-tue', 'swim-tue'],
    );
    const found = suggest(plan, ['swim'], ['ballet']);
    expect(found).toHaveLength(1);
    expect(found[0].toSessionId).toBe('b-thu');
  });

  it('returns at most three, ordered by score', () => {
    const groups: Group[] = [];
    const placed: string[] = [];
    for (let i = 0; i < 4; i++) {
      const day = (i + 1) as Weekday;
      // Later i moves to a later Saturday slot, so its score is worse.
      groups.push(
        group(`m${i}`, `Move${i}`, 'high', 1, [
          session(`m${i}-a`, day, '16:00', '17:00'),
          session(`m${i}-b`, 6, `${10 + i * 2}:00`, `${10 + i * 2}:30`),
        ]),
      );
      groups.push(group(`t${i}`, `Target${i}`, 'medium', null, [session(`t${i}-a`, day, '16:30', '17:00')]));
      placed.push(`m${i}-a`, `t${i}-a`);
    }
    const found = suggest(doc(groups, placed), ['t3', 't2', 't1', 't0'], ['m0', 'm1', 'm2', 'm3']);
    expect(found.map((s) => s.toSessionId)).toEqual(['m0-b', 'm1-b', 'm2-b']);
  });
});
