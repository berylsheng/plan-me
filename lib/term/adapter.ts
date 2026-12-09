import type { SyncAdapter } from '@/lib/sync/adapter';

import { insertPayload, isTermPlanRecord, isTermPlanRow, recordFromRow, type TermPlanRow, updatePayload } from './rows';
import type { TermPlanRecord } from './types';

/** How the sync engine keeps public.term_plans on the phone. */
export const termPlansAdapter: SyncAdapter<TermPlanRecord, TermPlanRow> = {
  table: 'term_plans',
  columns: 'id, owner_id, family_id, visibility, year, term, doc, updated_at, deleted_at',
  storageKeys: (userId: string) => ({
    records: `planme:termplans:${userId}`,
    outbox: `planme:termoutbox:${userId}`,
    sync: `planme:termsync:${userId}`,
  }),
  isRecord: isTermPlanRecord,
  isRow: isTermPlanRow,
  fromRow: recordFromRow,
  insertPayload,
  updatePayload,
};
