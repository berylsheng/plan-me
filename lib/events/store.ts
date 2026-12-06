import type { SyncAdapter, SyncedRecord, SyncedRow } from '@/lib/sync/adapter';

import { eventsAdapter } from './adapter';
import { isOutboxOpWith, type SyncOp } from './outbox';
import type { EventRecord } from './rows';

/** The three AsyncStorage methods the engine needs (AsyncStorage itself fits). */
export type KeyValueStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

/** One user's records and queued changes for one synced table. */
export type SyncData<Rec extends SyncedRecord> = { records: Record<string, Rec>; outbox: SyncOp<Rec>[]; lastFullSync: string | null };

export type UserData = SyncData<EventRecord>;

export const emptySyncData = <Rec extends SyncedRecord>(): SyncData<Rec> => ({ records: {}, outbox: [], lastFullSync: null });

export const emptyUserData = (): UserData => emptySyncData();

export const userKeys = (userId: string) => eventsAdapter.storageKeys(userId);

const parse = (raw: string | null): unknown => {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/** One user's events and queued changes. Damaged entries are skipped, not fatal. */
export function loadUserData(storage: KeyValueStorage, userId: string): Promise<UserData> {
  return loadUserDataWith(eventsAdapter, storage, userId);
}

/** One user's records and queued changes for the adapter's table. Damaged entries are skipped, not fatal. */
export async function loadUserDataWith<Rec extends SyncedRecord, Row extends SyncedRow>(
  adapter: SyncAdapter<Rec, Row>,
  storage: KeyValueStorage,
  userId: string,
): Promise<SyncData<Rec>> {
  const keys = adapter.storageKeys(userId);
  const [rawRecords, rawOutbox, rawSync] = await Promise.all([
    storage.getItem(keys.records),
    storage.getItem(keys.outbox),
    storage.getItem(keys.sync),
  ]);

  const records: Record<string, Rec> = {};
  const parsedRecords = parse(rawRecords);
  if (parsedRecords && typeof parsedRecords === 'object' && !Array.isArray(parsedRecords)) {
    for (const value of Object.values(parsedRecords)) {
      if (adapter.isRecord(value)) records[value.id] = value;
    }
  }

  const parsedOutbox = parse(rawOutbox);
  const outbox = Array.isArray(parsedOutbox) ? parsedOutbox.filter((v): v is SyncOp<Rec> => isOutboxOpWith(adapter, v)) : [];

  const sync = parse(rawSync);
  const lastFullSync =
    sync && typeof sync === 'object' && 'lastFullSync' in sync && typeof sync.lastFullSync === 'string' ? sync.lastFullSync : null;

  return { records, outbox, lastFullSync };
}

export function saveUserData(storage: KeyValueStorage, userId: string, data: UserData): Promise<void> {
  return saveUserDataWith(eventsAdapter, storage, userId, data);
}

export async function saveUserDataWith<Rec extends SyncedRecord, Row extends SyncedRow>(
  adapter: SyncAdapter<Rec, Row>,
  storage: KeyValueStorage,
  userId: string,
  data: SyncData<Rec>,
): Promise<void> {
  const keys = adapter.storageKeys(userId);
  // Write outbox first: an op without its record is harmless (it is sent and the next fetch
  // brings the record back); a record without its op would be silently lost on the next full fetch.
  await storage.setItem(keys.outbox, JSON.stringify(data.outbox));
  await storage.setItem(keys.records, JSON.stringify(data.records));
  await storage.setItem(keys.sync, JSON.stringify({ lastFullSync: data.lastFullSync }));
}

export function clearUserData(storage: KeyValueStorage, userId: string): Promise<void> {
  return clearUserDataWith(eventsAdapter, storage, userId);
}

export async function clearUserDataWith<Rec extends SyncedRecord, Row extends SyncedRow>(
  adapter: SyncAdapter<Rec, Row>,
  storage: KeyValueStorage,
  userId: string,
): Promise<void> {
  const keys = adapter.storageKeys(userId);
  await Promise.all([storage.removeItem(keys.records), storage.removeItem(keys.outbox), storage.removeItem(keys.sync)]);
}
