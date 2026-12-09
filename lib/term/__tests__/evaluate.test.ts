import { compareScores, normalisePlace, problems, score, toSlot, type Score, type Slot } from '../evaluate';
import type { Session, Weekday } from '../types';

function slot(
  sessionId: string,
  childId: string,
  weekday: Weekday,
  start: string,
  end: string,
  location?: string,
): Slot {
  const session: Session = { id: sessionId, weekday, start, end, location };
  return toSlot(session, childId);
}

const baseScore: Score = { clashes: 0, days: 0, travel: 0, earliness: 0, key: 'a' };

describe('normalisePlace', () => {
  it('trims, collapses spaces and lower-cases', () => {
    expect(normalisePlace('  Swim   Centre ')).toBe('swim centre');
  });

  it('treats missing or blank as null', () => {
    expect(normalisePlace(undefined)).toBeNull();
    expect(normalisePlace('')).toBeNull();
    expect(normalisePlace('   ')).toBeNull();
  });
});

describe('toSlot', () => {
  it('converts times to minutes and normalises the place', () => {
    expect(toSlot({ id: 's1', weekday: 3, start: '16:30', end: '17:15', location: ' Pool ' }, 'c1')).toEqual({
      sessionId: 's1',
      childId: 'c1',
      weekday: 3,
      start: 990,
      end: 1035,
      place: 'pool',
    });
  });
});

describe('problems', () => {
  it('does not treat touching times as an overlap', () => {
    const slots = [slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'), slot('s2', 'c1', 1, '17:00', '18:00', 'Pool')];
    expect(problems(slots, false)).toEqual([]);
  });

  it('flags the same child overlapping as a clash', () => {
    const slots = [slot('s2', 'c1', 1, '16:00', '17:00', 'Pool'), slot('s1', 'c1', 1, '16:30', '17:30', 'Pool')];
    expect(problems(slots, true)).toEqual([{ kind: 'clash', a: 's1', b: 's2' }]);
  });

  it('does not flag overlaps on different weekdays', () => {
    const slots = [slot('s1', 'c1', 1, '16:00', '17:00'), slot('s2', 'c1', 2, '16:00', '17:00')];
    expect(problems(slots, false)).toEqual([]);
  });

  it('allows different children at the same place after normalising', () => {
    const slots = [slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'), slot('s2', 'c2', 1, '16:30', '17:30', ' pool ')];
    expect(problems(slots, false)).toEqual([]);
  });

  it('flags different children at different places only when apart is not allowed', () => {
    const slots = [slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'), slot('s2', 'c2', 1, '16:30', '17:30', 'Studio')];
    expect(problems(slots, false)).toEqual([{ kind: 'clash', a: 's1', b: 's2' }]);
    expect(problems(slots, true)).toEqual([]);
  });

  it('counts a missing location as a different place', () => {
    const slots = [slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'), slot('s2', 'c2', 1, '16:30', '17:30')];
    expect(problems(slots, false)).toEqual([{ kind: 'clash', a: 's1', b: 's2' }]);
    const bothMissing = [slot('s1', 'c1', 1, '16:00', '17:00'), slot('s2', 'c2', 1, '16:30', '17:30')];
    expect(problems(bothMissing, false)).toEqual([{ kind: 'clash', a: 's1', b: 's2' }]);
  });

  it('flags a 29-minute gap between different places, but not a 30-minute one', () => {
    const short = [slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'), slot('s2', 'c1', 1, '17:29', '18:00', 'Studio')];
    expect(problems(short, true)).toEqual([{ kind: 'gap', a: 's1', b: 's2' }]);
    const enough = [slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'), slot('s2', 'c1', 1, '17:30', '18:00', 'Studio')];
    expect(problems(enough, true)).toEqual([]);
  });

  it('flags back-to-back sessions at different places as a gap', () => {
    const slots = [slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'), slot('s2', 'c1', 1, '17:00', '18:00', 'Studio')];
    expect(problems(slots, true)).toEqual([{ kind: 'gap', a: 's1', b: 's2' }]);
  });

  it('does not flag a short gap at the same place', () => {
    const slots = [slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'), slot('s2', 'c1', 1, '17:10', '18:00', ' POOL')];
    expect(problems(slots, false)).toEqual([]);
  });

  it('counts gaps only between neighbouring sessions', () => {
    const slots = [
      slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'),
      slot('s3', 'c1', 1, '17:20', '18:00', 'Gym'),
      slot('s2', 'c1', 1, '17:05', '17:10', 'Studio'),
    ];
    expect(problems(slots, true)).toEqual([
      { kind: 'gap', a: 's1', b: 's2' },
      { kind: 'gap', a: 's2', b: 's3' },
    ]);
    expect(score(slots, true).travel).toBe(2 + 2);
  });

  it('finds gaps over the combined day of all children when apart is not allowed', () => {
    // c1 Pool 16:00-17:00, c2 Studio 17:10-17:20, c1 Gym 17:25-18:00.
    const slots = [
      slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'),
      slot('s2', 'c2', 1, '17:10', '17:20', 'Studio'),
      slot('s3', 'c1', 1, '17:25', '18:00', 'Gym'),
    ];
    expect(problems(slots, false)).toEqual([
      { kind: 'gap', a: 's1', b: 's2' },
      { kind: 'gap', a: 's2', b: 's3' },
    ]);
    // Per child, Pool to Gym is 25 minutes apart with nothing between.
    expect(problems(slots, true)).toEqual([{ kind: 'gap', a: 's1', b: 's3' }]);
  });

  it('a short session inside a longer one does not hide the gap after the longer one', () => {
    // c1 Pool 16:00-18:00, c2 Pool 16:10-16:20 (inside it), c1 Gym 18:05-19:00.
    const slots = [
      slot('s1', 'c1', 1, '16:00', '18:00', 'Pool'),
      slot('s2', 'c2', 1, '16:10', '16:20', 'Pool'),
      slot('s3', 'c1', 1, '18:05', '19:00', 'Gym'),
    ];
    expect(problems(slots, false)).toEqual([{ kind: 'gap', a: 's1', b: 's3' }]);
  });

  it('flags a short gap between different children only when apart is not allowed', () => {
    const slots = [slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'), slot('s2', 'c2', 1, '17:10', '18:00', 'Studio')];
    expect(problems(slots, false)).toEqual([{ kind: 'gap', a: 's1', b: 's2' }]);
    expect(problems(slots, true)).toEqual([]);
  });
});

describe('score', () => {
  it('counts distinct weekdays across children', () => {
    const slots = [
      slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'),
      slot('s2', 'c2', 1, '18:00', '19:00', 'Pool'),
      slot('s3', 'c2', 3, '16:00', '17:00', 'Pool'),
    ];
    expect(score(slots, true).days).toBe(2);
  });

  it('counts one change for Pool, Pool, Studio and two for Pool, Studio, Pool', () => {
    const oneChange = [
      slot('s1', 'c1', 1, '13:00', '14:00', 'Pool'),
      slot('s2', 'c1', 1, '15:00', '16:00', 'Pool'),
      slot('s3', 'c1', 1, '17:00', '18:00', 'Studio'),
    ];
    expect(score(oneChange, true).travel).toBe(1);
    const twoChanges = [
      slot('s3', 'c1', 1, '17:00', '18:00', 'Pool'),
      slot('s1', 'c1', 1, '13:00', '14:00', 'Pool'),
      slot('s2', 'c1', 1, '15:00', '16:00', 'Studio'),
    ];
    expect(score(twoChanges, true).travel).toBe(2);
  });

  it('adds one travel per short gap', () => {
    const slots = [slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'), slot('s2', 'c1', 1, '17:10', '18:00', 'Studio')];
    expect(score(slots, true).travel).toBe(2);
  });

  it('counts travel per child when apart is allowed, and over the combined day when not', () => {
    // c1: Pool 13:00, Pool 17:00. c2: Studio 15:00. No gaps, no overlaps.
    const slots = [
      slot('a', 'c1', 1, '13:00', '14:00', 'Pool'),
      slot('b', 'c2', 1, '15:00', '16:00', 'Studio'),
      slot('c', 'c1', 1, '17:00', '18:00', 'Pool'),
    ];
    expect(score(slots, true).travel).toBe(0);
    expect(score(slots, false).travel).toBe(2);
  });

  it('counts clashes, sums starts and builds a sorted key', () => {
    const slots = [slot('s2', 'c1', 1, '16:00', '17:00', 'Pool'), slot('s1', 'c1', 2, '09:30', '10:00', 'Pool')];
    expect(score(slots, false)).toEqual({ clashes: 0, days: 2, travel: 0, earliness: 960 + 570, key: 's1,s2' });
    const clashing = [slot('s1', 'c1', 1, '16:00', '17:00', 'Pool'), slot('s2', 'c1', 1, '16:30', '17:30', 'Pool')];
    expect(score(clashing, false).clashes).toBe(1);
  });
});

describe('compareScores', () => {
  it('prefers fewer clashes over fewer days', () => {
    const x = { ...baseScore, clashes: 0, days: 5 };
    const y = { ...baseScore, clashes: 1, days: 1 };
    expect(compareScores(x, y)).toBeLessThan(0);
    expect(compareScores(y, x)).toBeGreaterThan(0);
  });

  it('prefers fewer days over less travel', () => {
    const x = { ...baseScore, days: 1, travel: 9 };
    const y = { ...baseScore, days: 2, travel: 0 };
    expect(compareScores(x, y)).toBeLessThan(0);
  });

  it('prefers less travel over an earlier start', () => {
    const x = { ...baseScore, travel: 0, earliness: 2000 };
    const y = { ...baseScore, travel: 1, earliness: 100 };
    expect(compareScores(x, y)).toBeLessThan(0);
  });

  it('prefers the earlier start when everything else is equal', () => {
    const x = { ...baseScore, earliness: 100 };
    const y = { ...baseScore, earliness: 200 };
    expect(compareScores(x, y)).toBeLessThan(0);
  });

  it('tie-breaks equal scores on key', () => {
    const x = { ...baseScore, key: 's1,s2' };
    const y = { ...baseScore, key: 's1,s3' };
    expect(compareScores(x, y)).toBeLessThan(0);
    expect(compareScores(y, x)).toBeGreaterThan(0);
    expect(compareScores(x, { ...x })).toBe(0);
  });
});
