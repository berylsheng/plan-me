import type { SupabaseClient } from '@supabase/supabase-js';

import type { SyncAdapter, SyncedRecord, SyncedRow } from '@/lib/sync/adapter';

import { eventsAdapter } from './adapter';
import { classifyFailure } from './failures';
import type { EventRecord } from './rows';
import { isUuid } from './uuid';

/** A change to one record waiting to be sent. `attempted` means it may already have reached the server. */
export type SyncOp<Rec extends SyncedRecord> =
  | { opId: string; kind: 'insert'; record: Rec; attempted?: boolean }
  | { opId: string; kind: 'update'; record: Rec; attempted?: boolean }
  | { opId: string; kind: 'delete'; id: string; deletedAt: string; attempted?: boolean };

/** A change to an event waiting to be sent. */
export type OutboxOp = SyncOp<EventRecord>;

export const newOpId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const opEventId = <Rec extends SyncedRecord>(op: SyncOp<Rec>): string => (op.kind === 'delete' ? op.id : op.record.id);

export const pendingIds = <Rec extends SyncedRecord>(outbox: SyncOp<Rec>[]): Set<string> => new Set(outbox.map(opEventId));

export function isOutboxOpWith<Rec extends SyncedRecord, Row extends SyncedRow>(
  adapter: SyncAdapter<Rec, Row>,
  v: unknown,
): v is SyncOp<Rec> {
  if (typeof v !== 'object' || v === null) return false;
  const op = v as Record<string, unknown>;
  if (typeof op.opId !== 'string') return false;
  if (op.attempted !== undefined && typeof op.attempted !== 'boolean') return false;
  if (op.kind === 'delete') return typeof op.id === 'string' && isUuid(op.id) && typeof op.deletedAt === 'string';
  return (op.kind === 'insert' || op.kind === 'update') && adapter.isRecord(op.record);
}

export const isOutboxOp = (v: unknown): v is OutboxOp => isOutboxOpWith(eventsAdapter, v);

/**
 * Add a change, folding it into the last queued change to the same event (unless that one is
 * being sent right now). Creates stay creates; a delete of a create the server never saw cancels
 * it; an edit after an attempted insert appends a separate UPDATE so the edit is not lost if the
 * create retry is treated as a duplicate.
 */
export function enqueue<Rec extends SyncedRecord>(
  outbox: SyncOp<Rec>[],
  op: SyncOp<Rec>,
  inFlight: ReadonlySet<string> = new Set(),
): SyncOp<Rec>[] {
  if (op.kind === 'insert') return [...outbox, op];

  const id = opEventId(op);

  // Find the LAST op for this event id (authoritative state of what is queued).
  let lastIndex = -1;
  for (let i = outbox.length - 1; i >= 0; i--) {
    if (opEventId(outbox[i]) === id) { lastIndex = i; break; }
  }
  const last = lastIndex !== -1 ? outbox[lastIndex] : undefined;

  if (op.kind === 'update') {
    // No prior op for this event, or the last one is being sent → append as a new op.
    if (!last || inFlight.has(last.opId)) return [...outbox, op];
    // The event is being deleted → ignore the edit.
    if (last.kind === 'delete') return outbox;
    // The create may already be on the server (attempted=true). A retried create is silently
    // ignored as a duplicate (23505), so the edit must travel as its own UPDATE.
    if (last.kind === 'insert' && last.attempted) return [...outbox, op];
    // Otherwise fold into the last op: an unattempted insert or an earlier update.
    const next = [...outbox];
    next[lastIndex] = { ...last, record: op.record };
    return next;
  }

  // op.kind === 'delete'
  if (last?.kind === 'delete') return outbox;

  // An unattempted, non-in-flight insert means nothing has ever reached the server for this
  // event (any later ops would have been folded into it). Just cancel locally.
  const unsentOnly = outbox.some(
    o => opEventId(o) === id && o.kind === 'insert' && !o.attempted && !inFlight.has(o.opId),
  );

  // Remove every op for this event that is not currently being sent.
  const next = outbox.filter(o => opEventId(o) !== id || inFlight.has(o.opId));

  if (unsentOnly) return next;
  return [...next, op];
}

export type FlushOutcome = {
  /** opIds that are finished: sent, already applied, or given up on. */
  done: string[];
  /** Why sending stopped early, if it did. The rest stay queued. */
  stoppedBy: 'network' | 'auth' | null;
  /** How many changes the server refused (they are dropped; a re-fetch shows the server's version). */
  rejected: number;
  /** The change sending stopped at, when it stopped on a network or auth failure. */
  failed?: { opId: string; status: number };
  /** True when shouldContinue() returned false mid-flush; the remaining ops are untouched. */
  interrupted?: boolean;
};

const DUPLICATE_KEY = '23505';

async function send<Rec extends SyncedRecord, Row extends SyncedRow>(
  adapter: SyncAdapter<Rec, Row>,
  client: SupabaseClient,
  op: SyncOp<Rec>,
): Promise<{ error: { code?: string } | null; status: number }> {
  const table = client.from(adapter.table);
  if (op.kind === 'insert') {
    const { error, status } = await table.insert(adapter.insertPayload(op.record));
    return { error, status };
  }
  if (op.kind === 'update') {
    const { error, status } = await table.update(adapter.updatePayload(op.record)).eq('id', op.record.id);
    return { error, status };
  }
  const { error, status } = await table.update({ deleted_at: op.deletedAt }).eq('id', op.id);
  return { error, status };
}

/** Send events changes in order. Stops at the first network or session problem; drops changes the server refuses. */
export function flushOutbox(
  client: SupabaseClient,
  ops: OutboxOp[],
  shouldContinue: () => boolean = () => true,
): Promise<FlushOutcome> {
  return flushOutboxWith(eventsAdapter, client, ops, shouldContinue);
}

/** Send one table's changes in order, as flushOutbox does for events. */
export async function flushOutboxWith<Rec extends SyncedRecord, Row extends SyncedRow>(
  adapter: SyncAdapter<Rec, Row>,
  client: SupabaseClient,
  ops: SyncOp<Rec>[],
  shouldContinue: () => boolean = () => true,
): Promise<FlushOutcome> {
  const done: string[] = [];
  let rejected = 0;
  for (const op of ops) {
    if (!shouldContinue()) return { done, stoppedBy: null, rejected, interrupted: true };
    const { error, status } = await send(adapter, client, op);
    // An edit or delete that matches no row (gone, or no longer ours to see) succeeds with no error.
    if (error && !(op.kind === 'insert' && error.code === DUPLICATE_KEY)) {
      const failure = classifyFailure(error, status);
      if (failure !== 'rejected') return { done, stoppedBy: failure, rejected, failed: { opId: op.opId, status } };
      rejected += 1;
    }
    done.push(op.opId);
  }
  return { done, stoppedBy: null, rejected };
}
