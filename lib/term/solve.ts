import { placedSessionIds, sessionById } from './doc';
import { compareScores, score, toSlot, type Score, type Slot } from './evaluate';
import type { Group, Session, TermPlanDoc } from './types';

/** Above this many combinations, groups are placed one at a time instead (spec 3.3). */
export const SEARCH_CAP = 50_000;

/** One group still to complete: its options, each a set of sessions to add. */
type Step = { group: Group; choiceCount: number; choices: () => Session[][] };

/** A group with no pick, one session, or a pick at least its session count places every session. */
const isAll = (group: Group): boolean =>
  group.pick === null || group.sessions.length === 1 || group.pick >= group.sessions.length;

/** n choose k as a float; only compared against SEARCH_CAP. */
function choose(n: number, k: number): number {
  let result = 1;
  for (let i = 0; i < k; i++) result = (result * (n - i)) / (i + 1);
  return Math.round(result);
}

/** Every k-sized subset of items, in item order. */
function combinations<T>(items: readonly T[], k: number): T[][] {
  const found: T[][] = [];
  const picked: T[] = [];
  const walk = (from: number) => {
    if (picked.length === k) {
      found.push([...picked]);
      return;
    }
    for (let i = from; i <= items.length - (k - picked.length); i++) {
      picked.push(items[i]);
      walk(i + 1);
      picked.pop();
    }
  };
  walk(0);
  return found;
}

function stepFor(group: Group, placed: ReadonlySet<string>): Step | null {
  const unplaced = group.sessions.filter((s) => !placed.has(s.id));
  if (isAll(group)) return unplaced.length === 0 ? null : { group, choiceCount: 1, choices: () => [unplaced] };
  const need = Math.max(0, (group.pick as number) - (group.sessions.length - unplaced.length));
  if (need === 0) return null;
  return { group, choiceCount: choose(unplaced.length, need), choices: () => combinations(unplaced, need) };
}

const slotsOf = (sessions: readonly Session[], childId: string): Slot[] => sessions.map((s) => toSlot(s, childId));

/** Tries every combination of choices and keeps the best. */
function searchAll(steps: readonly Step[], fixed: readonly Slot[], allowApart: boolean): Session[][] {
  const options = steps.map((step) => step.choices());
  const best: { score: Score | null; picks: Session[][] } = { score: null, picks: [] };
  const picks: Session[][] = [];
  const walk = (index: number, slots: readonly Slot[]) => {
    if (index === steps.length) {
      const candidate = score(slots, allowApart);
      if (!best.score || compareScores(candidate, best.score) < 0) {
        best.score = candidate;
        best.picks = [...picks];
      }
      return;
    }
    for (const choice of options[index]) {
      picks.push(choice);
      walk(index + 1, [...slots, ...slotsOf(choice, steps[index].group.childId)]);
      picks.pop();
    }
  };
  walk(0, fixed);
  return best.picks;
}

/** Places groups one at a time, fewest choices first then by id, each taking its best choice so far. */
function searchGreedy(steps: readonly Step[], fixed: readonly Slot[], allowApart: boolean): Session[][] {
  const order = steps
    .map((step, index) => ({ step, index }))
    .sort(
      (x, y) =>
        x.step.choiceCount - y.step.choiceCount ||
        (x.step.group.id < y.step.group.id ? -1 : x.step.group.id > y.step.group.id ? 1 : 0),
    );
  const picks: Session[][] = new Array(steps.length);
  let slots: Slot[] = [...fixed];
  for (const { step, index } of order) {
    let best: { score: Score; choice: Session[]; slots: Slot[] } | null = null;
    for (const choice of step.choices()) {
      const next = [...slots, ...slotsOf(choice, step.group.childId)];
      const candidate = score(next, allowApart);
      if (!best || compareScores(candidate, best.score) < 0) best = { score: candidate, choice, slots: next };
    }
    if (!best) continue;
    picks[index] = best.choice;
    slots = best.slots;
  }
  return picks;
}

/** Session ids to add so each of `groups` is complete; everything already placed counts as fixed. */
export function solveStep(doc: TermPlanDoc, groupIds: readonly string[]): string[] {
  const placed = placedSessionIds(doc);
  const sessions = sessionById(doc);
  const fixed: Slot[] = [];
  for (const p of doc.placements) {
    const found = sessions.get(p.sessionId);
    if (found) fixed.push(toSlot(found.session, found.child.id));
  }

  const childIds = new Set(doc.children.map((c) => c.id));
  const groupsById = new Map(doc.groups.filter((g) => childIds.has(g.childId)).map((g) => [g.id, g]));
  const steps: Step[] = [];
  for (const id of new Set(groupIds)) {
    const group = groupsById.get(id);
    const step = group ? stepFor(group, placed) : null;
    if (step) steps.push(step);
  }
  if (steps.length === 0) return [];

  const combos = steps.reduce((product, step) => product * step.choiceCount, 1);
  const picks = combos > SEARCH_CAP ? searchGreedy(steps, fixed, doc.allowApart) : searchAll(steps, fixed, doc.allowApart);
  return picks.flatMap((choice) => choice.map((s) => s.id));
}
