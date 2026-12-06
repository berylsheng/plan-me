import { emptyDoc, replace, sessionById } from '../doc';
import { problems, toSlot } from '../evaluate';
import {
  acceptSuggestion,
  confirmStep,
  currentStep,
  groupsOf,
  movableGroupsFor,
  replan,
  runStep,
  startPlanning,
  steps,
  workOutAgain,
} from '../stages';
import type { Suggestion } from '../suggest';
import type { Group, PlanMode, Priority, Session, TermPlanDoc, Weekday } from '../types';

const session = (id: string, weekday: Weekday, start: string, end: string, location: string): Session => ({
  id,
  weekday,
  start,
  end,
  location,
});

const group = (id: string, childId: string, priority: Priority, pick: number | null, sessions: Session[]): Group => ({
  id,
  childId,
  name: id,
  priority,
  pick,
  sessions,
});

// Mia (c1): High Ballet (pick 1), Medium Swimming (pick 1), Low Art. Jack (c2): High Footy, Low Chess (no Medium).
const miaHigh = group('m-high', 'c1', 'high', 1, [
  session('b-mon', 1, '16:00', '17:00', 'Hall'),
  session('b-tue', 2, '16:00', '17:00', 'Hall'),
  session('b-mon-late', 1, '18:00', '19:00', 'Hall'),
]);
// On its own sw-mon is the better pick (earlier); it clashes with b-mon, so the solver should pick sw-wed.
const miaMedium = group('m-med', 'c1', 'medium', 1, [
  session('sw-mon', 1, '16:30', '17:15', 'Pool'),
  session('sw-wed', 3, '17:00', '18:00', 'Pool'),
]);
const miaLow = group('m-low', 'c1', 'low', null, [session('art-thu', 4, '16:00', '17:00', 'Studio')]);
const jackHigh = group('j-high', 'c2', 'high', null, [session('f-mon', 1, '18:00', '19:00', 'Park')]);
const jackLow = group('j-low', 'c2', 'low', null, [session('ch-fri', 5, '16:00', '17:00', 'Club')]);

const allGroups = [miaHigh, miaMedium, miaLow, jackHigh, jackLow];

function doc(mode: PlanMode, groups: Group[] = allGroups, childOrder: string[] = []): TermPlanDoc {
  return {
    ...emptyDoc(2027, 1),
    mode,
    children: [
      { id: 'c1', name: 'Mia', tag: 'MIA', colour: 0 },
      { id: 'c2', name: 'Jack', tag: 'JACK', colour: 1 },
    ],
    groups,
    childOrder,
  };
}

// One counter for the whole file, so ids from different calls never collide.
let counter = 0;
const uniqueId = () => `id-${++counter}`;

const placed = (d: TermPlanDoc) => d.placements.map((p) => p.sessionId).sort();
const placementOf = (d: TermPlanDoc, sessionId: string) => d.placements.find((p) => p.sessionId === sessionId);

function clashes(d: TermPlanDoc) {
  const sessions = sessionById(d);
  const slots = d.placements.flatMap((p) => {
    const found = sessions.get(p.sessionId);
    return found ? [toSlot(found.session, found.child.id)] : [];
  });
  return problems(slots, d.allowApart).filter((p) => p.kind === 'clash');
}

function confirmAll(d: TermPlanDoc, newId: () => string): TermPlanDoc {
  let out = d;
  while (currentStep(out)) out = confirmStep(out, newId);
  return out;
}

describe('steps', () => {
  it('runs High, Medium, Low for all children at once in together mode', () => {
    expect(steps(doc('together'))).toEqual([
      { level: 'high', childId: null },
      { level: 'medium', childId: null },
      { level: 'low', childId: null },
    ]);
  });

  it('skips levels with no groups in together mode', () => {
    expect(steps(doc('together', [miaHigh, jackLow]))).toEqual([
      { level: 'high', childId: null },
      { level: 'low', childId: null },
    ]);
  });

  it('runs every level per child in oneByOne mode, defaulting to the order children were added', () => {
    expect(steps(doc('oneByOne'))).toEqual([
      { level: 'high', childId: 'c1' },
      { level: 'medium', childId: 'c1' },
      { level: 'low', childId: 'c1' },
      { level: 'high', childId: 'c2' },
      { level: 'low', childId: 'c2' },
    ]);
  });

  it('follows childOrder, adds missing children at the end and gives children with no groups no steps', () => {
    const d = { ...doc('oneByOne', [jackHigh, miaLow], ['c2']) };
    d.children = [...d.children, { id: 'c3', name: 'Ava', tag: 'AVA', colour: 2 }];
    expect(steps(d)).toEqual([
      { level: 'high', childId: 'c2' },
      { level: 'low', childId: 'c1' },
    ]);
  });

  it('groupsOf covers every child in together mode and one child in oneByOne mode', () => {
    expect(groupsOf(doc('together'), { level: 'high', childId: null })).toEqual(['m-high', 'j-high']);
    expect(groupsOf(doc('oneByOne'), { level: 'low', childId: 'c2' })).toEqual(['j-low']);
  });
});

describe('startPlanning', () => {
  it('starts, defaults childOrder and runs the High step', () => {
    const d = startPlanning(doc('together'), uniqueId);
    expect(d.started).toBe(true);
    expect(d.childOrder).toEqual(['c1', 'c2']);
    expect(placed(d)).toEqual(['b-mon', 'f-mon']);
    expect(currentStep(d)).toEqual({ level: 'high', childId: null });
  });

  it('keeps a given childOrder and adds missing children at the end', () => {
    const d = startPlanning(doc('oneByOne', allGroups, ['c2']), uniqueId);
    expect(d.childOrder).toEqual(['c2', 'c1']);
    expect(currentStep(d)).toEqual({ level: 'high', childId: 'c2' });
    expect(placed(d)).toEqual(['f-mon']);
  });

  it('currentStep is null before planning starts', () => {
    expect(currentStep(doc('together'))).toBeNull();
  });
});

describe('confirmStep', () => {
  it('confirms the current step and fills the next level around the fixed placements', () => {
    const started = startPlanning(doc('together'), uniqueId);
    const d = confirmStep(started, uniqueId);
    expect(d.confirmed).toEqual([{ level: 'high', childId: null }]);
    expect(currentStep(d)).toEqual({ level: 'medium', childId: null });
    // sw-mon would clash with the fixed b-mon, so Swimming goes on Wednesday.
    expect(placed(d)).toEqual(['b-mon', 'f-mon', 'sw-wed']);
    expect(placementOf(d, 'b-mon')).toEqual(placementOf(started, 'b-mon'));
  });

  it('makes currentStep null after the last step, and then changes nothing', () => {
    const d = confirmAll(startPlanning(doc('together'), uniqueId), uniqueId);
    expect(currentStep(d)).toBeNull();
    expect(placed(d)).toEqual(['art-thu', 'b-mon', 'ch-fri', 'f-mon', 'sw-wed']);
    expect(confirmStep(d, uniqueId)).toBe(d);
    expect(runStep(d, uniqueId)).toBe(d);
  });

  it('moves to the next unconfirmed step when later steps are already confirmed', () => {
    const done = confirmAll(startPlanning(doc('oneByOne'), uniqueId), uniqueId);
    let d = replan(done, { level: 'high', childId: 'c1' });
    d = confirmStep(d, uniqueId);
    expect(currentStep(d)).toEqual({ level: 'medium', childId: 'c1' });
    expect(placed(d)).toContain('sw-wed');
    d = confirmStep(d, uniqueId);
    expect(currentStep(d)).toEqual({ level: 'low', childId: 'c1' });
    d = confirmStep(d, uniqueId);
    expect(currentStep(d)).toBeNull();
  });
});

describe('replan', () => {
  it('in together mode clears Medium and Low for every child and keeps High placements for review', () => {
    const done = confirmAll(startPlanning(doc('together'), uniqueId), uniqueId);
    const d = replan(done, { level: 'high', childId: null });
    expect(d.confirmed).toEqual([]);
    expect(placed(d)).toEqual(['b-mon', 'f-mon']);
    expect(placementOf(d, 'b-mon')).toEqual(placementOf(done, 'b-mon'));
    expect(currentStep(d)).toEqual({ level: 'high', childId: null });
  });

  it('in together mode replanning Medium keeps the High confirmation', () => {
    const done = confirmAll(startPlanning(doc('together'), uniqueId), uniqueId);
    const d = replan(done, { level: 'medium', childId: null });
    expect(d.confirmed).toEqual([{ level: 'high', childId: null }]);
    expect(placed(d)).toEqual(['b-mon', 'f-mon', 'sw-wed']);
  });

  it("in oneByOne mode clears only that child's lower levels; a new clash with a later child shows", () => {
    const done = confirmAll(startPlanning(doc('oneByOne'), uniqueId), uniqueId);
    expect(placed(done)).toEqual(['art-thu', 'b-mon', 'ch-fri', 'f-mon', 'sw-wed']);
    expect(clashes(done)).toEqual([]);

    const d = replan(done, { level: 'high', childId: 'c1' });
    expect(d.confirmed).toEqual([
      { level: 'high', childId: 'c2' },
      { level: 'low', childId: 'c2' },
    ]);
    expect(placed(d)).toEqual(['b-mon', 'ch-fri', 'f-mon']);
    expect(placementOf(d, 'f-mon')).toEqual(placementOf(done, 'f-mon'));
    expect(placementOf(d, 'ch-fri')).toEqual(placementOf(done, 'ch-fri'));
    expect(currentStep(d)).toEqual({ level: 'high', childId: 'c1' });

    // The user drags Mia's Ballet onto Jack's Footy time.
    const moved = replace(d, placementOf(d, 'b-mon')!.id, 'b-mon-late', 'hand-1');
    expect(clashes(moved)).toEqual([{ kind: 'clash', a: 'b-mon-late', b: 'f-mon' }]);
    expect(moved.confirmed).toEqual(d.confirmed);
  });

  it('clears a lower level confirmation even when that level has no groups left', () => {
    const done = confirmAll(startPlanning(doc('together'), uniqueId), uniqueId);
    expect(done.confirmed).toContainEqual({ level: 'medium', childId: null });
    const noMedium = { ...done, groups: done.groups.filter((g) => g.id !== 'm-med') };
    const d = replan(noMedium, { level: 'high', childId: null });
    expect(d.confirmed).toEqual([]);
    // A Medium group added back is solved again, not shown as confirmed.
    const readded = confirmStep({ ...d, groups: [...d.groups, miaMedium] }, uniqueId);
    expect(currentStep(readded)).toEqual({ level: 'medium', childId: null });
    expect(placed(readded)).toContain('sw-wed');
  });

  it("in oneByOne mode a stale lower level confirmation is cleared only for that child", () => {
    const base: TermPlanDoc = {
      ...doc('oneByOne'),
      started: true,
      confirmed: [
        { level: 'high', childId: 'c1' },
        { level: 'medium', childId: 'c1' },
        { level: 'medium', childId: 'c2' },
      ],
    };
    const d = replan(base, { level: 'high', childId: 'c1' });
    expect(d.confirmed).toEqual([{ level: 'medium', childId: 'c2' }]);
  });
});

describe('workOutAgain', () => {
  it("re-solves only the current step and keeps the other steps' placements", () => {
    let d = confirmStep(startPlanning(doc('together'), uniqueId), uniqueId);
    // A Low session placed by hand during Medium review.
    d = { ...d, placements: [...d.placements, { id: 'hand-art', sessionId: 'art-thu' }] };
    const before = placementOf(d, 'sw-wed')!;
    const again = workOutAgain(d, uniqueId);
    expect(placed(again)).toEqual(['art-thu', 'b-mon', 'f-mon', 'sw-wed']);
    expect(placementOf(again, 'sw-wed')!.id).not.toBe(before.id);
    expect(placementOf(again, 'b-mon')).toEqual(placementOf(d, 'b-mon'));
    expect(placementOf(again, 'f-mon')).toEqual(placementOf(d, 'f-mon'));
    expect(placementOf(again, 'art-thu')).toEqual({ id: 'hand-art', sessionId: 'art-thu' });
  });

  it('changes nothing when there is no current step', () => {
    const d = doc('together');
    expect(workOutAgain(d, uniqueId)).toBe(d);
  });
});

describe('movableGroupsFor', () => {
  it("includes the current child's confirmed higher levels in oneByOne mode", () => {
    const d = confirmStep(startPlanning(doc('oneByOne'), uniqueId), uniqueId);
    expect(movableGroupsFor(d, { level: 'medium', childId: 'c1' })).toEqual(['m-high']);
  });

  it("includes all of an earlier child's confirmed groups for a later child's steps", () => {
    let d = startPlanning(doc('oneByOne'), uniqueId);
    for (let i = 0; i < 4; i++) d = confirmStep(d, uniqueId); // Mia's three levels and Jack's High
    expect(movableGroupsFor(d, { level: 'high', childId: 'c2' })).toEqual(['m-high', 'm-med', 'm-low']);
    expect(movableGroupsFor(d, { level: 'low', childId: 'c2' })).toEqual(['m-high', 'm-med', 'm-low', 'j-high']);
  });

  it("never includes a later child's groups, even when confirmed", () => {
    const done = confirmAll(startPlanning(doc('oneByOne'), uniqueId), uniqueId);
    const d = replan(done, { level: 'high', childId: 'c1' });
    expect(movableGroupsFor(d, { level: 'high', childId: 'c1' })).toEqual([]);
  });

  it('includes the confirmed higher levels in together mode', () => {
    const d = confirmStep(confirmStep(startPlanning(doc('together'), uniqueId), uniqueId), uniqueId);
    expect(movableGroupsFor(d, { level: 'low', childId: null })).toEqual(['m-high', 'j-high', 'm-med']);
  });
});

describe('confirmed placements', () => {
  it('stay put through runStep, confirmStep and workOutAgain', () => {
    const confirmedHigh = confirmStep(startPlanning(doc('together'), uniqueId), uniqueId);
    const fixed = confirmedHigh.placements.filter((p) => ['b-mon', 'f-mon'].includes(p.sessionId));
    let d = runStep(confirmedHigh, uniqueId);
    d = workOutAgain(d, uniqueId);
    d = confirmStep(d, uniqueId);
    d = workOutAgain(d, uniqueId);
    d = confirmStep(d, uniqueId);
    for (const p of fixed) expect(d.placements).toContainEqual(p);
  });

  it('acceptSuggestion moves one with a new placement id and leaves confirmations alone', () => {
    const d = confirmStep(startPlanning(doc('together'), uniqueId), uniqueId);
    const from = placementOf(d, 'b-mon')!;
    const s: Suggestion = { placementId: from.id, toSessionId: 'b-tue', clash: { kind: 'clash', a: 'x', b: 'y' }, text: '' };
    const accepted = acceptSuggestion(d, s, () => 'new-placement');
    expect(placementOf(accepted, 'b-mon')).toBeUndefined();
    expect(placementOf(accepted, 'b-tue')).toEqual({ id: 'new-placement', sessionId: 'b-tue' });
    expect(accepted.confirmed).toEqual(d.confirmed);
  });

  it('acceptSuggestion changes nothing when the target is already placed or the placement is gone', () => {
    const d = confirmStep(startPlanning(doc('together'), uniqueId), uniqueId);
    const from = placementOf(d, 'b-mon')!;
    const clash = { kind: 'clash' as const, a: 'x', b: 'y' };
    expect(acceptSuggestion(d, { placementId: from.id, toSessionId: 'f-mon', clash, text: '' }, uniqueId)).toBe(d);
    expect(acceptSuggestion(d, { placementId: 'gone', toSessionId: 'b-tue', clash, text: '' }, uniqueId)).toBe(d);
  });
});
