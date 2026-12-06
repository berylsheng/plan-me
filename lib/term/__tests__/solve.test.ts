import { emptyDoc } from '../doc';
import { SEARCH_CAP, solveStep } from '../solve';
import type { Group, Session, TermPlanDoc, Weekday } from '../types';

const session = (id: string, weekday: Weekday, start: string, end: string, location?: string): Session => ({
  id,
  weekday,
  start,
  end,
  location,
});

const group = (id: string, pick: number | null, sessions: Session[], childId = 'c1'): Group => ({
  id,
  childId,
  name: id,
  priority: 'high',
  pick,
  sessions,
});

function doc(groups: Group[], placed: string[] = []): TermPlanDoc {
  return {
    ...emptyDoc(2027, 1),
    started: true,
    children: [
      { id: 'c1', name: 'Mia', tag: 'MIA', colour: 0 },
      { id: 'c2', name: 'Leo', tag: 'LEO', colour: 1 },
    ],
    groups,
    placements: placed.map((sessionId) => ({ id: `p-${sessionId}`, sessionId })),
  };
}

const ballet = (sessions?: Session[]) =>
  group(
    'ballet',
    1,
    sessions ?? [
      session('b-tue', 2, '16:00', '17:00', 'Hall'),
      session('b-wed', 3, '16:00', '17:00', 'Hall'),
      session('b-thu', 4, '17:00', '18:00', 'Hall'),
    ],
  );

describe('solveStep', () => {
  it('picks the Tue session next to Swimming when it does not clash, despite the short gap and travel', () => {
    const swimming = group('swim', null, [session('swim-tue', 2, '15:00', '15:45', 'Pool')]);
    expect(solveStep(doc([swimming, ballet()], ['swim-tue']), ['ballet'])).toEqual(['b-tue']);
  });

  it('falls back to the earliest other day when the Tue session clashes', () => {
    const swimming = group('swim', null, [session('swim-tue', 2, '15:30', '16:30', 'Pool')]);
    expect(solveStep(doc([swimming, ballet()], ['swim-tue']), ['ballet'])).toEqual(['b-wed']);
  });

  it('prefers back to back at the same place over a different place on the same day', () => {
    const swimming = group('swim', null, [session('swim-tue', 2, '15:00', '16:00', 'Pool')]);
    const options = ballet([
      session('b-hall', 2, '16:00', '17:00', 'Hall'),
      session('b-pool', 2, '16:30', '17:30', 'Pool'),
    ]);
    expect(solveStep(doc([swimming, options], ['swim-tue']), ['ballet'])).toEqual(['b-pool']);
  });

  it('returns every unplaced session of an all group', () => {
    const swimming = group('swim', null, [
      session('s1', 1, '15:00', '16:00'),
      session('s2', 3, '15:00', '16:00'),
      session('s3', 5, '15:00', '16:00'),
    ]);
    expect(solveStep(doc([swimming]), ['swim'])).toEqual(['s1', 's2', 's3']);
  });

  it('treats a pick at or above the session count, or a single session, as all', () => {
    const big = group('big', 5, [session('x1', 1, '15:00', '16:00'), session('x2', 2, '15:00', '16:00')]);
    const one = group('one', 1, [session('y1', 3, '15:00', '16:00')]);
    expect(solveStep(doc([big, one]), ['big', 'one'])).toEqual(['x1', 'x2', 'y1']);
  });

  it('keeps sessions placed by hand and adds only what is missing', () => {
    const swimming = group('swim', null, [session('s1', 1, '15:00', '16:00'), session('s2', 3, '15:00', '16:00')]);
    const art = group('art', 2, [
      session('a1', 1, '16:00', '17:00'),
      session('a2', 2, '16:00', '17:00'),
      session('a3', 3, '16:00', '17:00'),
    ]);
    expect(solveStep(doc([swimming, art], ['s1', 'a2']), ['swim', 'art'])).toEqual(['s2', 'a1']);
  });

  it('returns nothing when every group is already complete', () => {
    expect(solveStep(doc([ballet()], ['b-thu']), ['ballet'])).toEqual([]);
  });

  it('still returns the least clashing option when every option clashes', () => {
    const fixed = group('fixed', null, [
      session('f-tue-a', 2, '16:00', '17:00'),
      session('f-tue-b', 2, '16:30', '17:30'),
      session('f-wed', 3, '16:00', '17:00'),
      session('f-thu', 4, '17:00', '18:00'),
      session('f-thu-b', 4, '17:15', '18:00'),
    ]);
    const placed = ['f-tue-a', 'f-tue-b', 'f-wed', 'f-thu', 'f-thu-b'];
    expect(solveStep(doc([fixed, ballet()], placed), ['ballet'])).toEqual(['b-wed']);
  });

  it("scores against other children's placements too (family days out)", () => {
    const leo = group('leo-swim', null, [session('l-thu', 4, '15:00', '15:45', 'Pool')], 'c2');
    const options = ballet([session('b-tue', 2, '16:00', '17:00', 'Hall'), session('b-thu', 4, '17:00', '18:00', 'Hall')]);
    expect(solveStep({ ...doc([leo, options], ['l-thu']), allowApart: true }, ['ballet'])).toEqual(['b-thu']);
  });

  it('gives the same output every time', () => {
    const swimming = group('swim', null, [session('swim-tue', 2, '15:00', '15:45', 'Pool')]);
    const twins = group('twins', 1, [session('t-b', 5, '16:00', '17:00'), session('t-a', 6, '16:00', '17:00')]);
    const input = doc([swimming, ballet(), twins], ['swim-tue']);
    const first = solveStep(input, ['ballet', 'twins']);
    for (let i = 0; i < 5; i++) expect(solveStep(input, ['ballet', 'twins'])).toEqual(first);
    expect(first).toEqual(['b-tue', 't-a']);
  });

  it('completes every group above the cap, in under 2 seconds', () => {
    const groups: Group[] = [];
    for (let g = 0; g < 8; g++) {
      const hour = String(9 + g).padStart(2, '0');
      const sessions: Session[] = [];
      for (let s = 0; s < 6; s++) sessions.push(session(`g${g}s${s}`, ((s % 5) + 1) as Weekday, `${hour}:00`, `${hour}:45`));
      groups.push(group(`g${g}`, 2, sessions));
    }
    expect(15 ** 8).toBeGreaterThan(SEARCH_CAP);
    const ids = groups.map((g) => g.id);
    const started = Date.now();
    const result = solveStep(doc(groups), ids);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(result).toHaveLength(16);
    expect(new Set(result).size).toBe(16);
    for (const g of groups) expect(result.filter((id) => id.startsWith(`${g.id}s`))).toHaveLength(2);
    expect(solveStep(doc(groups), ids)).toEqual(result);
  });
});
