import type { SyncAdapter, SyncedRecord, SyncedRow } from '@/lib/sync/adapter';

import { eventsAdapter } from './adapter';
import type { EventRecord, EventRow } from './rows';

/** After fetching everything visible: the server's rows, except events with changes still queued here. */
export function mergeFullFetch(
  local: Record<string, EventRecord>,
  server: EventRow[],
  pending: Set<string>,
): Record<string, EventRecord> {
  return mergeFullFetchWith(eventsAdapter, local, server, pending);
}

/** As mergeFullFetch, for the adapter's table. */
export function mergeFullFetchWith<Rec extends SyncedRecord, Row extends SyncedRow>(
  adapter: SyncAdapter<Rec, Row>,
  local: Record<string, Rec>,
  server: Row[],
  pending: Set<string>,
): Record<string, Rec> {
  const merged: Record<string, Rec> = {};
  for (const row of server) {
    if (!pending.has(row.id)) merged[row.id] = adapter.fromRow(row);
  }
  for (const id of pending) {
    const mine = local[id];
    if (mine) merged[id] = mine;
  }
  return merged;
}

export type RealtimeChange = {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  new: Record<string, unknown>;
  old: Record<string, unknown>;
};

/** One live change from Supabase Realtime. Events with queued local changes are left alone. */
export function applyRealtimeChange(
  local: Record<string, EventRecord>,
  change: RealtimeChange,
  pending: Set<string>,
): Record<string, EventRecord> {
  return applyRealtimeChangeWith(eventsAdapter, local, change, pending);
}

/** As applyRealtimeChange, for the adapter's table. */
export function applyRealtimeChangeWith<Rec extends SyncedRecord, Row extends SyncedRow>(
  adapter: SyncAdapter<Rec, Row>,
  local: Record<string, Rec>,
  change: RealtimeChange,
  pending: Set<string>,
): Record<string, Rec> {
  const id = change.new.id ?? change.old.id;
  if (typeof id !== 'string' || pending.has(id)) return local;

  if (change.eventType === 'DELETE' || typeof change.new.deleted_at === 'string') {
    if (!(id in local)) return local;
    const next = { ...local };
    delete next[id];
    return next;
  }

  const row: unknown = change.new;
  if (!adapter.isRow(row)) return local;
  const current = local[id];
  if (current?.updatedAt && Date.parse(row.updated_at) <= Date.parse(current.updatedAt)) return local;
  return { ...local, [id]: adapter.fromRow(row) };
}
