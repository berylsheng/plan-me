import type { SupabaseClient } from '@supabase/supabase-js';

import type { SyncAdapter, SyncedRecord, SyncedRow } from '@/lib/sync/adapter';

import { eventsAdapter } from './adapter';
import { classifyFailure, type Failure } from './failures';
import type { EventRow } from './rows';

export const EVENT_COLUMNS = eventsAdapter.columns;

/** PostgREST returns at most 1000 rows per request by default. */
export const PAGE_SIZE = 1000;

export type PullResult<Row = EventRow> = { ok: true; rows: Row[] } | { ok: false; reason: Failure };

/** Every event this user can see that isn't deleted, page by page. */
export function fetchVisibleEvents(client: SupabaseClient, pageSize = PAGE_SIZE): Promise<PullResult> {
  return fetchVisible(eventsAdapter, client, pageSize);
}

/** Every row of the adapter's table this user can see that isn't deleted, page by page. */
export async function fetchVisible<Rec extends SyncedRecord, Row extends SyncedRow>(
  adapter: SyncAdapter<Rec, Row>,
  client: SupabaseClient,
  pageSize = PAGE_SIZE,
): Promise<PullResult<Row>> {
  const rows: Row[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error, status } = await client
      .from(adapter.table)
      .select(adapter.columns)
      .is('deleted_at', null)
      .order('id')
      .range(from, from + pageSize - 1);
    if (error) return { ok: false, reason: classifyFailure(error, status) };
    const page: unknown[] = data ?? [];
    for (const value of page) {
      if (adapter.isRow(value)) rows.push(value);
    }
    if (page.length < pageSize) return { ok: true, rows };
  }
}
