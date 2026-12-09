import type { TermNumber } from './termDates';

export type Priority = 'high' | 'medium' | 'low';
export const PRIORITIES: readonly Priority[] = ['high', 'medium', 'low'];

export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7; // Mon = 1

/** A weekly slot; start and end are 'HH:mm'. */
export type Session = { id: string; weekday: Weekday; start: string; end: string; location?: string };

export type Group = {
  id: string;
  childId: string;
  name: string;
  priority: Priority;
  /** How many sessions to place; null means all of them. */
  pick: number | null;
  sessions: Session[];
};

export type Child = { id: string; name: string; tag: string; colour: number };

/**
 * A placed session. It gets a fresh id each time it's placed, and that id feeds
 * the event ids, so re-adding a session makes new events.
 */
export type Placement = { id: string; sessionId: string };

/** A confirmed level; childId is null in 'together' mode. */
export type Confirmation = { level: Priority; childId: string | null };

export type PlanMode = 'together' | 'oneByOne';

export type SyncLink = { seriesId: string; fingerprint: string };

export type TermPlanDoc = {
  v: 1;
  startDate: string;
  endDate: string;
  mode: PlanMode;
  allowApart: boolean;
  children: Child[];
  groups: Group[];
  placements: Placement[];
  started: boolean;
  confirmed: Confirmation[];
  childOrder: string[];
  /**
   * Keyed by placement id. A link whose series is still to be removed (its events not on this phone
   * yet) stays under its placement id when the placement was removed, and under its old series id
   * when the placement's session changed. A cleared link has an empty fingerprint.
   */
  synced: Record<string, SyncLink>;
};

export type TermPlanRecord = {
  id: string;
  ownerId: string | null;
  visibility: 'personal' | 'shared';
  year: number;
  term: TermNumber;
  /** A TermPlanDoc, or anything else (a newer version or damaged), which stays read-only. Narrow with isEditable. */
  doc: unknown;
  updatedAt: string | null;
};
