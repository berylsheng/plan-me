import { isUuid } from '@/lib/events/uuid';

import type { TermNumber } from './termDates';
import type { TermPlanRecord } from './types';

type Visibility = TermPlanRecord['visibility'];

/** A row of public.term_plans, as the app reads it. `doc` is whatever the server holds. */
export type TermPlanRow = {
  id: string;
  owner_id: string | null;
  family_id: string | null;
  visibility: Visibility;
  year: number;
  term: TermNumber;
  doc: unknown;
  updated_at: string;
  deleted_at: string | null;
};

const isNullableString = (v: unknown): v is string | null => v === null || typeof v === 'string';
const isVisibility = (v: unknown): v is Visibility => v === 'personal' || v === 'shared';
const isTermNumber = (v: unknown): v is TermNumber => v === 1 || v === 2 || v === 3 || v === 4;
const isYear = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

export function isTermPlanRow(v: unknown): v is TermPlanRow {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    isNullableString(r.owner_id) &&
    isNullableString(r.family_id) &&
    isVisibility(r.visibility) &&
    isYear(r.year) &&
    isTermNumber(r.term) &&
    r.doc !== undefined &&
    typeof r.updated_at === 'string' &&
    isNullableString(r.deleted_at)
  );
}

/** A stored plan. Its doc may be anything (a newer version, or damaged): that keeps it read-only, not invalid. */
export function isTermPlanRecord(v: unknown): v is TermPlanRecord {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    isUuid(r.id) &&
    isNullableString(r.ownerId) &&
    isVisibility(r.visibility) &&
    isYear(r.year) &&
    isTermNumber(r.term) &&
    r.doc !== undefined &&
    isNullableString(r.updatedAt)
  );
}

export function recordFromRow(row: TermPlanRow): TermPlanRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    visibility: row.visibility,
    year: row.year,
    term: row.term,
    doc: row.doc,
    updatedAt: row.updated_at,
  };
}

/** Columns a client may set when editing; id and owner never change, and the server fills family_id from visibility. */
export const updatePayload = (r: TermPlanRecord) => ({
  visibility: r.visibility,
  year: r.year,
  term: r.term,
  doc: r.doc,
});

/** Columns a client sets when creating; the server fills family_id and the timestamps. */
export const insertPayload = (r: TermPlanRecord) => ({
  id: r.id,
  owner_id: r.ownerId,
  ...updatePayload(r),
});
