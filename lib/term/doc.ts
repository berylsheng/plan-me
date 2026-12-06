import { isDateKey } from '../events/repeat';
import { defaultTermDates, type TermNumber } from './termDates';
import {
  PRIORITIES,
  type Child,
  type Group,
  type Session,
  type TermPlanDoc,
  type TermPlanRecord,
} from './types';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isTime = (v: unknown) => isString(v) && TIME.test(v);
const isPriority = (v: unknown) => PRIORITIES.includes(v as never);
const arrayOf = (v: unknown, item: (x: unknown) => boolean) => Array.isArray(v) && v.every(item);

const isSession = (v: unknown) =>
  isObj(v) &&
  isString(v.id) &&
  Number.isInteger(v.weekday) &&
  (v.weekday as number) >= 1 &&
  (v.weekday as number) <= 7 &&
  isTime(v.start) &&
  isTime(v.end) &&
  (v.location === undefined || isString(v.location));

const isGroup = (v: unknown) =>
  isObj(v) &&
  isString(v.id) &&
  isString(v.childId) &&
  isString(v.name) &&
  isPriority(v.priority) &&
  (v.pick === null || Number.isInteger(v.pick)) &&
  arrayOf(v.sessions, isSession);

const isChild = (v: unknown) =>
  isObj(v) && isString(v.id) && isString(v.name) && isString(v.tag) && Number.isInteger(v.colour) && (v.colour as number) >= 0;

const isPlacement = (v: unknown) => isObj(v) && isString(v.id) && isString(v.sessionId);

const isConfirmation = (v: unknown) => isObj(v) && isPriority(v.level) && (v.childId === null || isString(v.childId));

const isSyncLink = (v: unknown) => isObj(v) && isString(v.seriesId) && isString(v.fingerprint);

/** A term date, or '' when it hasn't been entered yet. */
const isTermDate = (v: unknown) => v === '' || isDateKey(v);

export function isTermPlanDoc(v: unknown): v is TermPlanDoc {
  return (
    isObj(v) &&
    v.v === 1 &&
    isTermDate(v.startDate) &&
    isTermDate(v.endDate) &&
    (v.mode === 'together' || v.mode === 'oneByOne') &&
    typeof v.allowApart === 'boolean' &&
    arrayOf(v.children, isChild) &&
    arrayOf(v.groups, isGroup) &&
    arrayOf(v.placements, isPlacement) &&
    typeof v.started === 'boolean' &&
    arrayOf(v.confirmed, isConfirmation) &&
    arrayOf(v.childOrder, isString) &&
    isObj(v.synced) &&
    Object.values(v.synced).every(isSyncLink)
  );
}

/** Only a doc this app version understands can be edited; anything else is read-only. */
export function isEditable(r: TermPlanRecord): r is TermPlanRecord & { doc: TermPlanDoc } {
  return isTermPlanDoc(r.doc);
}

export function emptyDoc(year: number, term: TermNumber): TermPlanDoc {
  const dates = defaultTermDates(year, term);
  return {
    v: 1,
    startDate: dates?.start ?? '',
    endDate: dates?.end ?? '',
    mode: 'together',
    allowApart: false,
    children: [],
    groups: [],
    placements: [],
    started: false,
    confirmed: [],
    childOrder: [],
    synced: {},
  };
}

export function sessionById(doc: TermPlanDoc): Map<string, { session: Session; group: Group; child: Child }> {
  const children = new Map(doc.children.map((c) => [c.id, c]));
  const map = new Map<string, { session: Session; group: Group; child: Child }>();
  for (const group of doc.groups) {
    const child = children.get(group.childId);
    if (!child) continue;
    for (const session of group.sessions) map.set(session.id, { session, group, child });
  }
  return map;
}

export const placedSessionIds = (doc: TermPlanDoc): Set<string> => new Set(doc.placements.map((p) => p.sessionId));

const replaceOrAppend = <T extends { id: string }>(items: T[], item: T): T[] =>
  items.some((i) => i.id === item.id) ? items.map((i) => (i.id === item.id ? item : i)) : [...items, item];

/** Drops placements whose session is no longer in any group. */
function withLivePlacements(doc: TermPlanDoc): TermPlanDoc {
  const sessionIds = new Set(doc.groups.flatMap((g) => g.sessions.map((s) => s.id)));
  return { ...doc, placements: doc.placements.filter((p) => sessionIds.has(p.sessionId)) };
}

export const upsertChild = (doc: TermPlanDoc, child: Child): TermPlanDoc => ({
  ...doc,
  children: replaceOrAppend(doc.children, child),
});

export const removeChild = (doc: TermPlanDoc, childId: string): TermPlanDoc =>
  withLivePlacements({
    ...doc,
    children: doc.children.filter((c) => c.id !== childId),
    groups: doc.groups.filter((g) => g.childId !== childId),
    confirmed: doc.confirmed.filter((c) => c.childId !== childId),
    childOrder: doc.childOrder.filter((id) => id !== childId),
  });

export const upsertGroup = (doc: TermPlanDoc, group: Group): TermPlanDoc =>
  withLivePlacements({ ...doc, groups: replaceOrAppend(doc.groups, group) });

export const removeGroup = (doc: TermPlanDoc, groupId: string): TermPlanDoc =>
  withLivePlacements({ ...doc, groups: doc.groups.filter((g) => g.id !== groupId) });

/** Places a session; returns the same doc when it's already placed. */
export function place(doc: TermPlanDoc, sessionId: string, placementId: string): TermPlanDoc {
  if (doc.placements.some((p) => p.sessionId === sessionId)) return doc;
  return { ...doc, placements: [...doc.placements, { id: placementId, sessionId }] };
}

export const unplace = (doc: TermPlanDoc, placementId: string): TermPlanDoc => ({
  ...doc,
  placements: doc.placements.filter((p) => p.id !== placementId),
});

export const replace = (doc: TermPlanDoc, targetPlacementId: string, sessionId: string, placementId: string): TermPlanDoc =>
  place(unplace(doc, targetPlacementId), sessionId, placementId);

/** The smallest colour index no child is using. */
export function nextColour(doc: TermPlanDoc): number {
  const used = new Set(doc.children.map((c) => c.colour));
  let colour = 0;
  while (used.has(colour)) colour += 1;
  return colour;
}
