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
 * The day's slots in start order: one sequence per weekday and child when
 * allowApart is true; one per weekday shared by all children when it is false.
 */
function daySequences(slots: readonly Slot[], allowApart: boolean): Slot[][] {
  const sequences = new Map<string, Slot[]>();
  for (const s of slots) {
    const id = allowApart ? `${s.weekday}|${s.childId}` : `${s.weekday}`;
    const sequence = sequences.get(id);
    if (sequence) sequence.push(s);
    else sequences.set(id, [s]);
  }
  return [...sequences.values()].map((sequence) => sequence.sort(byStart));
}

const orderedIds = (x: Slot, y: Slot): [string, string] =>
  x.sessionId < y.sessionId ? [x.sessionId, y.sessionId] : [y.sessionId, x.sessionId];

/**
 * Clashes and short gaps, sorted by a then b.
 * Clashes are pairwise: an overlap for the same child, or for different
 * children at different places when !allowApart.
 * Gaps are only between neighbours in the day's start order (see
 * daySequences): each slot against the one before it that ends last, when
 * they don't overlap, are under 30 minutes apart (end to next start) and are
 * at different places.
 */
export function problems(slots: readonly Slot[], allowApart: boolean): Problem[] {
  const found: Problem[] = [];
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const x = slots[i];
      const y = slots[j];
      const sameChild = x.childId === y.childId;
      if (!sameChild && allowApart) continue;
      if (overlaps(x, y) && (sameChild || differentPlaces(x, y))) {
        const [a, b] = orderedIds(x, y);
        found.push({ kind: 'clash', a, b });
      }
    }
  }
  for (const sequence of daySequences(slots, allowApart)) {
    // Compare with the slot that ends last so far, so a short slot nested in a longer one
    // can't hide the gap after the longer one.
    let latest = sequence[0];
    for (let i = 1; i < sequence.length; i++) {
      const later = sequence[i];
      const gap = later.start - latest.end;
      if (!overlaps(latest, later) && gap >= 0 && gap < SHORT_GAP_MINUTES && differentPlaces(latest, later)) {
        const [a, b] = orderedIds(latest, later);
        found.push({ kind: 'gap', a, b });
      }
      if (later.end > latest.end) latest = later;
    }
  }
  return found.sort((p, q) => (p.a < q.a ? -1 : p.a > q.a ? 1 : p.b < q.b ? -1 : p.b > q.b ? 1 : 0));
}

/** Location changes between consecutive slots within each start-sorted sequence. */
function locationChanges(sequences: readonly Slot[][]): number {
  let changes = 0;
  for (const sorted of sequences) {
    for (let i = 1; i < sorted.length; i++) if (differentPlaces(sorted[i - 1], sorted[i])) changes++;
  }
  return changes;
}

/**
 * Scores a timetable (spec 3.2).
 * `travel` counts location changes between consecutive start-sorted slots on
 * the same day: per child when allowApart is true; when it is false, once over
 * the combined day of all children (not per child as well). Each short gap
 * then adds 1. With allowApart false, two overlapping slots from different
 * children can also count as one location change; that is harmless, because
 * the overlap is a clash and clashes rank first.
 */
export function score(slots: readonly Slot[], allowApart: boolean): Score {
  const found = problems(slots, allowApart);
  return {
    clashes: found.filter((p) => p.kind === 'clash').length,
    days: new Set(slots.map((s) => s.weekday)).size,
    travel: locationChanges(daySequences(slots, allowApart)) + found.filter((p) => p.kind === 'gap').length,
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
