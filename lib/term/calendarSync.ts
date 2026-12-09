import { addDays, isDateKey, occurrenceDates, type RepeatRule } from '../events/repeat';
import { newRecord, type EventRecord, type Visibility } from '../events/rows';
import type { EventChanges } from '../events/syncEngine';
import { sessionById } from './doc';
import { problems, toSlot, type Slot } from './evaluate';
import { TERM_NAMESPACE, uuidV5 } from './uuidv5';
import type { Placement, SyncLink, TermPlanDoc, TermPlanRecord, Weekday } from './types';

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

/** What a series' events looked like when the plan made them, read back from its fingerprint. */
type MadeAs = Pick<EventRecord, 'name' | 'startTime' | 'endTime' | 'visibility'> & { people: string[] };

function madeAs(print: string): MadeAs | null {
  let parts: unknown;
  try {
    parts = JSON.parse(print);
  } catch {
    return null;
  }
  if (!Array.isArray(parts) || parts.length !== 9) return null;
  const [, start, end, location, groupName, tag, , , visibility] = parts;
  if (![start, end, location, groupName, tag, visibility].every((v) => typeof v === 'string')) return null;
  return {
    name: eventTitle(groupName, location),
    startTime: start,
    endTime: end,
    people: [tag],
    visibility: visibility as Visibility,
  };
}

/**
 * True only for an event still exactly as the plan made it for this link. An occurrence the user
 * edited on Home (its name, time, people, family members or who sees it) counts as theirs, even if
 * it kept the series id, and so does any event whose id the plan wouldn't have made for its date.
 * A shared event that is now personal still counts as the plan's: the server does that to the last
 * member's events when their family goes, and Home can't tell it apart.
 */
function isUntouched(record: EventRecord, link: SyncLink, made: MadeAs | null): boolean {
  if (!made || record.occurrenceId !== link.seriesId) return false;
  if (record.id !== uuidV5(`${link.seriesId}/${record.dateKey}`, TERM_NAMESPACE)) return false;
  const people = record.people ?? [];
  const visibilityAsMade =
    record.visibility === made.visibility || (made.visibility === 'shared' && record.visibility === 'personal');
  return (
    record.name === made.name &&
    record.startTime === made.startTime &&
    record.endTime === made.endTime &&
    visibilityAsMade &&
    (record.memberIds ?? []).length === 0 &&
    people.length === made.people.length &&
    people.every((tag, i) => tag === made.people[i])
  );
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
 * Ids depend only on the plan, so two phones make the same rows, and each new series id is chained
 * from the one before, so an id is never made twice. Only events still exactly as the plan made
 * them are removed; nothing is ever updated. A stale series with none of its events on this phone
 * (not loaded yet, or offline) keeps its link, so the next run tries again.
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
  const current = new Set(doc.placements.map((p) => p.id));
  /** Links whose series is to go, by the key to keep them under if none of their events are here. */
  const stale = new Map<string, SyncLink>();
  /** Placements whose session has no date in the term, by their link. */
  const dateless = new Map<SyncLink, string>();

  for (const [key, link] of Object.entries(doc.synced)) {
    if (!current.has(key)) stale.set(key, link);
  }

  for (const placement of doc.placements) {
    const old = doc.synced[placement.id];
    const found = sessions.get(placement.sessionId);
    const first = found ? firstDateOn(doc.startDate, doc.endDate, found.session.weekday) : null;
    if (!found || !first) {
      if (old) dateless.set(old, placement.id);
      continue;
    }
    const print = fingerprint(doc, placement, visibility);
    if (old && old.fingerprint === print) {
      synced[placement.id] = old;
      continue;
    }
    const seriesId = uuidV5(`${plan.id}/${placement.id}/${print}/${old?.seriesId ?? ''}`, TERM_NAMESPACE);
    synced[placement.id] = { seriesId, fingerprint: print };
    if (old) stale.set(old.seriesId, old);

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

  const all = Object.values(records);
  const removing = new Set<string>();
  const clear = (link: SyncLink): boolean => {
    const series = all.filter((r) => r.occurrenceId === link.seriesId);
    const made = madeAs(link.fingerprint);
    for (const r of series) if (isUntouched(r, link, made)) removing.add(r.id);
    return series.length > 0;
  };
  for (const [key, link] of stale) {
    // A cleared link (no fingerprint) has nothing left to remove, so it goes.
    if (link.fingerprint !== '' && !clear(link)) synced[key] = link;
  }
  for (const [link, placementId] of dateless) {
    // Cleared: keep the series id with no fingerprint, so a date coming back chains a new id.
    // Nothing here yet: keep the link as it is, to try again (or to stay as it is if the date comes back).
    synced[placementId] = link.fingerprint !== '' && clear(link) ? { seriesId: link.seriesId, fingerprint: '' } : link;
  }
  const remove = [...removing].sort();

  const slots: Slot[] = [];
  for (const placement of doc.placements) {
    const found = sessions.get(placement.sessionId);
    if (found) slots.push(toSlot(found.session, found.child.id));
  }
  const clashes = problems(slots, doc.allowApart).filter((p) => p.kind === 'clash').length;

  return { changes: { remove, update: [], create }, synced, clashes, added: create.length, removed: remove.length };
}
