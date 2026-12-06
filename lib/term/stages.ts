import { place, placedSessionIds, replace, unplace } from './doc';
import { solveStep } from './solve';
import type { Suggestion } from './suggest';
import { PRIORITIES, type Priority, type TermPlanDoc } from './types';

/** One planning step: a level for every child ('together') or for one child ('oneByOne'). */
export type Step = { level: Priority; childId: string | null };

const sameStep = (x: Step, y: Step): boolean => x.level === y.level && x.childId === y.childId;

const isConfirmed = (doc: TermPlanDoc, step: Step): boolean => doc.confirmed.some((c) => sameStep(c, step));

/** childOrder kept to existing children, then any child not in it, in the order they were added. */
function orderedChildIds(doc: TermPlanDoc): string[] {
  const childIds = doc.children.map((c) => c.id);
  const ordered = doc.childOrder.filter((id, i) => childIds.includes(id) && doc.childOrder.indexOf(id) === i);
  return [...ordered, ...childIds.filter((id) => !ordered.includes(id))];
}

/** Group ids of a step, in doc order; only groups of children that still exist. */
export function groupsOf(doc: TermPlanDoc, step: Step): string[] {
  const childIds = new Set(doc.children.map((c) => c.id));
  return doc.groups
    .filter(
      (g) =>
        childIds.has(g.childId) && g.priority === step.level && (step.childId === null || g.childId === step.childId),
    )
    .map((g) => g.id);
}

/** Every step in planning order, skipping levels with no groups. */
export function steps(doc: TermPlanDoc): Step[] {
  const candidates: Step[] =
    doc.mode === 'together'
      ? PRIORITIES.map((level) => ({ level, childId: null }))
      : orderedChildIds(doc).flatMap((childId) => PRIORITIES.map((level) => ({ level, childId })));
  return candidates.filter((step) => groupsOf(doc, step).length > 0);
}

/** The first step not yet confirmed; null before planning starts or once every step is confirmed. */
export function currentStep(doc: TermPlanDoc): Step | null {
  if (!doc.started) return null;
  return steps(doc).find((step) => !isConfirmed(doc, step)) ?? null;
}

/** Groups of the confirmed steps that come before `step`; suggestions may move these. */
export function movableGroupsFor(doc: TermPlanDoc, step: Step): string[] {
  const all = steps(doc);
  const index = all.findIndex((s) => sameStep(s, step));
  const earlier = index === -1 ? [] : all.slice(0, index);
  return earlier.filter((s) => isConfirmed(doc, s)).flatMap((s) => groupsOf(doc, s));
}

/** Places what the solver picks for the current step, treating everything already placed as fixed. */
export function runStep(doc: TermPlanDoc, newId: () => string): TermPlanDoc {
  const step = currentStep(doc);
  if (!step) return doc;
  return solveStep(doc, groupsOf(doc, step)).reduce((out, sessionId) => place(out, sessionId, newId()), doc);
}

export function startPlanning(doc: TermPlanDoc, newId: () => string): TermPlanDoc {
  return runStep({ ...doc, started: true, childOrder: orderedChildIds(doc) }, newId);
}

/** Unplaces every placement whose session belongs to one of the groups. */
function unplaceGroups(doc: TermPlanDoc, groupIds: readonly string[]): TermPlanDoc {
  const ids = new Set(groupIds);
  const sessionIds = new Set(doc.groups.filter((g) => ids.has(g.id)).flatMap((g) => g.sessions.map((s) => s.id)));
  return doc.placements.filter((p) => sessionIds.has(p.sessionId)).reduce((out, p) => unplace(out, p.id), doc);
}

/** Clears the current step's placements and solves it again. */
export function workOutAgain(doc: TermPlanDoc, newId: () => string): TermPlanDoc {
  const step = currentStep(doc);
  if (!step) return doc;
  return runStep(unplaceGroups(doc, groupsOf(doc, step)), newId);
}

/** Confirms the current step, then runs the next unconfirmed one. */
export function confirmStep(doc: TermPlanDoc, newId: () => string): TermPlanDoc {
  const step = currentStep(doc);
  if (!step) return doc;
  return runStep({ ...doc, confirmed: [...doc.confirmed, step] }, newId);
}

/**
 * Reopens a step: drops its confirmation and those of the lower levels in its
 * scope (every child in 'together', only its child in 'oneByOne'), and unplaces
 * those lower levels. The step's own placements stay for review.
 */
export function replan(doc: TermPlanDoc, step: Step): TermPlanDoc {
  const from = PRIORITIES.indexOf(step.level);
  const lower = steps(doc).filter((s) => s.childId === step.childId && PRIORITIES.indexOf(s.level) > from);
  // By scope and level, not by steps(doc), so a confirmation whose groups were deleted goes too.
  const reopens = (c: Step) => c.childId === step.childId && PRIORITIES.indexOf(c.level) >= from;
  const cleared = { ...doc, confirmed: doc.confirmed.filter((c) => !reopens(c)) };
  return unplaceGroups(cleared, lower.flatMap((s) => groupsOf(doc, s)));
}

/** Moves one placement as suggested; confirmations stay as they are. */
export function acceptSuggestion(doc: TermPlanDoc, s: Suggestion, newId: () => string): TermPlanDoc {
  if (!doc.placements.some((p) => p.id === s.placementId) || placedSessionIds(doc).has(s.toSessionId)) return doc;
  return replace(doc, s.placementId, s.toSessionId, newId());
}
