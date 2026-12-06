import { addDays, isDateKey, occurrenceDates, type RepeatRule } from '../events/repeat';
import { newRecord, type EventRecord, type Visibility } from '../events/rows';
import type { EventChanges } from '../events/syncEngine';
import { sessionById } from './doc';
import { problems, toSlot, type Slot } from './evaluate';
import { TERM_NAMESPACE, uuidV5 } from './uuidv5';
import type { Placement, TermPlanDoc, TermPlanRecord, Weekday } from './types';

const MAX_TITLE = 200;

/** Mon = 1 … Sun = 7, for a 'yyyy-mm-dd' calendar date. */
const weekdayOf = (key: string): Weekday => {
  const [y, m, d] = key.split('-').map(Number);
  return (((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1) as Weekday;
};

/** The first date on or after startDate that falls on the weekday, or null if none is by endDate. */
export function firstDateOn(startDate: string, endDate: string, weekday: Weekday): string | null {
  if (!isDateKey(startDate) || !isDateKey(endDate)) return null;
  const first = addDays(startDate, (weekday - weekdayOf(startDate) + 7) % 7);
  return first <= endDate ? first : null;
}

/** '<activity>' or '<activity> · <location>', at most 200 characters. */
export function eventTitle(groupName: string, location?: string): string {
  const activity = groupName.trim();
  const place = (location ?? '').trim();
  const title = place === '' ? activity : `${activity} · ${place}`;
  return Array.from(title).slice(0, MAX_TITLE).join('');
}

/**
 * What a placement's series is made from: the session's weekday, times and location, the group
 * name, the child's tag, the term dates and the visibility. Any change means a new series.
 * Empty when the placement's session is gone.
 */
export function fingerprint(doc: TermPlanDoc, placement: Placement, visibility: Visibility): string {
  const found = sessionById(doc).get(placement.sessionId);
  if (!found) return '';
  const { session, group, child } = found;
  return JSON.stringify([
    session.weekday,
    session.start,
    session.end,
    session.location ?? '',
    group.name,
    child.tag,
    doc.startDate,
    doc.endDate,
    visibility,
  ]);
}

export type CalendarPlan = {
  changes: EventChanges;
  synced: TermPlanDoc['synced'];
  clashes: number;
  /** Events created. */
  added: number;
  /** Events removed. */
  removed: number;
};

/**
 * The calendar changes that bring the plan's events in step with its placements (spec 5).
 * Ids depend only on the plan, so two phones make the same rows. Only events still in a series
 * the plan made are removed; nothing is ever updated.
 */
export function planCalendar(
  plan: TermPlanRecord & { doc: TermPlanDoc },
  records: Readonly<Record<string, EventRecord>>,
  ownerId: string,
  inFamily: boolean,
): CalendarPlan {
  const { doc } = plan;
  const visibility: Visibility = inFamily ? 'shared' : 'personal';
  const sessions = sessionById(doc);
  const synced: TermPlanDoc['synced'] = {};
  const create: EventRecord[] = [];
  const staleSeries = new Set<string>();
  const current = new Set(doc.placements.map((p) => p.id));

  for (const [placementId, link] of Object.entries(doc.synced)) {
    if (!current.has(placementId)) staleSeries.add(link.seriesId);
  }

  for (const placement of doc.placements) {
    const old = doc.synced[placement.id];
    const found = sessions.get(placement.sessionId);
    const first = found ? firstDateOn(doc.startDate, doc.endDate, found.session.weekday) : null;
    if (!found || !first) {
      if (old) staleSeries.add(old.seriesId);
      continue;
    }
    const print = fingerprint(doc, placement, visibility);
    const seriesId = uuidV5(`${plan.id}/${placement.id}/${print}`, TERM_NAMESPACE);
    synced[placement.id] = { seriesId, fingerprint: print };
    if (old && old.seriesId === seriesId && old.fingerprint === print) continue;
    if (old) staleSeries.add(old.seriesId);

    const { session, group, child } = found;
    const repeat: RepeatRule = { every: 1, unit: 'week', until: doc.endDate };
    for (const date of occurrenceDates(first, repeat)) {
      create.push(
        newRecord(
          {
            id: uuidV5(`${seriesId}/${date}`, TERM_NAMESPACE),
            dateKey: date,
            name: eventTitle(group.name, session.location),
            startTime: session.start,
            endTime: session.end,
            people: [child.tag],
            occurrenceId: seriesId,
            repeat,
            visibility,
            memberIds: [],
          },
          ownerId,
        ),
      );
    }
  }

  const remove = Object.values(records)
    .filter((r) => r.occurrenceId !== undefined && staleSeries.has(r.occurrenceId))
    .map((r) => r.id)
    .sort();

  const slots: Slot[] = [];
  for (const placement of doc.placements) {
    const found = sessions.get(placement.sessionId);
    if (found) slots.push(toSlot(found.session, found.child.id));
  }
  const clashes = problems(slots, doc.allowApart).filter((p) => p.kind === 'clash').length;

  return { changes: { remove, update: [], create }, synced, clashes, added: create.length, removed: remove.length };
}
