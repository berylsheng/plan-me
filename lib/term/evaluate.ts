import type { Session, Weekday } from './types';

/** A placed session ready to compare: times in minutes since midnight, place normalised. */
export type Slot = { sessionId: string; childId: string; weekday: Weekday; start: number; end: number; place: string | null };

/** A clash (error) or short gap (warning) between two slots; a < b. */
export type Problem = { kind: 'clash' | 'gap'; a: string; b: string };

/** How good a timetable is; lower is better for every number. */
export type Score = { clashes: number; days: number; travel: number; earliness: number; key: string };

const SHORT_GAP_MINUTES = 30;

/** Trims, collapses spaces and lower-cases; a missing or blank location is null. */
export function normalisePlace(location?: string): string | null {
  const place = (location ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  return place === '' ? null : place;
}

const toMinutes = (time: string): number => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

export function toSlot(session: Session, childId: string): Slot {
  return {
    sessionId: session.id,
    childId,
    weekday: session.weekday,
    start: toMinutes(session.start),
    end: toMinutes(session.end),
    place: normalisePlace(session.location),
  };
}

/** A null place differs from everything, including another null. */
const differentPlaces = (x: Slot, y: Slot): boolean => x.place === null || y.place === null || x.place !== y.place;

const overlaps = (x: Slot, y: Slot): boolean => x.weekday === y.weekday && x.start < y.end && y.start < x.end;

const byStart = (x: Slot, y: Slot): number =>
  x.start - y.start || x.end - y.end || (x.sessionId < y.sessionId ? -1 : x.sessionId > y.sessionId ? 1 : 0);

/**
 * Clashes and short gaps between every pair of slots, sorted by a then b.
 * A clash is an overlap for the same child, or for different children at
 * different places when !allowApart. A gap is a non-overlapping pair on the
 * same day, under 30 minutes apart (end to next start) at different places,
 * for the same child or for any children when !allowApart.
 */
export function problems(slots: readonly Slot[], allowApart: boolean): Problem[] {
  const found: Problem[] = [];
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const x = slots[i];
      const y = slots[j];
      if (x.weekday !== y.weekday) continue;
      const sameChild = x.childId === y.childId;
      if (!sameChild && allowApart) continue;
      const [a, b] = x.sessionId < y.sessionId ? [x.sessionId, y.sessionId] : [y.sessionId, x.sessionId];
      if (overlaps(x, y)) {
        if (sameChild || differentPlaces(x, y)) found.push({ kind: 'clash', a, b });
        continue;
      }
      const [earlier, later] = byStart(x, y) <= 0 ? [x, y] : [y, x];
      const gap = later.start - earlier.end;
      if (gap >= 0 && gap < SHORT_GAP_MINUTES && differentPlaces(x, y)) found.push({ kind: 'gap', a, b });
    }
  }
  return found.sort((p, q) => (p.a < q.a ? -1 : p.a > q.a ? 1 : p.b < q.b ? -1 : p.b > q.b ? 1 : 0));
}

/** Location changes between consecutive start-sorted slots within each sequence. */
function locationChanges(sequences: Iterable<Slot[]>): number {
  let changes = 0;
  for (const sequence of sequences) {
    const sorted = [...sequence].sort(byStart);
    for (let i = 1; i < sorted.length; i++) if (differentPlaces(sorted[i - 1], sorted[i])) changes++;
  }
  return changes;
}

/**
 * Scores a timetable (spec 3.2).
 * `travel` counts location changes between consecutive start-sorted slots on
 * the same day: per child when allowApart is true; when it is false, once over
 * the combined day of all children (not per child as well). Each short gap
 * then adds 1.
 */
export function score(slots: readonly Slot[], allowApart: boolean): Score {
  const found = problems(slots, allowApart);
  const sequences = new Map<string, Slot[]>();
  for (const s of slots) {
    const id = allowApart ? `${s.weekday}|${s.childId}` : `${s.weekday}`;
    const sequence = sequences.get(id);
    if (sequence) sequence.push(s);
    else sequences.set(id, [s]);
  }
  return {
    clashes: found.filter((p) => p.kind === 'clash').length,
    days: new Set(slots.map((s) => s.weekday)).size,
    travel: locationChanges(sequences.values()) + found.filter((p) => p.kind === 'gap').length,
    earliness: slots.reduce((sum, s) => sum + s.start, 0),
    key: slots
      .map((s) => s.sessionId)
      .sort()
      .join(','),
  };
}

/** Negative when x is better: fewer clashes, then days, then travel, then earlier, then key. */
export function compareScores(x: Score, y: Score): number {
  return (
    x.clashes - y.clashes ||
    x.days - y.days ||
    x.travel - y.travel ||
    x.earliness - y.earliness ||
    (x.key < y.key ? -1 : x.key > y.key ? 1 : 0)
  );
}
