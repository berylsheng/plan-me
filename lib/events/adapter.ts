import type { SyncAdapter } from '@/lib/sync/adapter';

import { type EventRecord, type EventRow, insertPayload, isEventRecord, isEventRow, recordFromRow, updatePayload } from './rows';

/** How the sync engine keeps public.events on the phone. The storage keys are the ones events have always used. */
export const eventsAdapter: SyncAdapter<EventRecord, EventRow> = {
  table: 'events',
  columns:
    'id, owner_id, family_id, visibility, title, date, start_time, end_time, people, legacy_people, series_id, repeat, updated_at, deleted_at',
  storageKeys: (userId: string) => ({
    records: `planme:events:${userId}`,
    outbox: `planme:outbox:${userId}`,
    sync: `planme:sync:${userId}`,
  }),
  isRecord: isEventRecord,
  isRow: isEventRow,
  fromRow: recordFromRow,
  insertPayload,
  updatePayload,
};
