/** What every synced record has: a phone-made id, and the server time of the last save we know of. */
export type SyncedRecord = { id: string; updatedAt: string | null };

/** What every synced table row has. */
export type SyncedRow = { id: string; updated_at: string; deleted_at: string | null };

/** The AsyncStorage keys one user's records, queued changes and sync time are kept under. */
export type StorageKeys = { records: string; outbox: string; sync: string };

/**
 * One table the offline-first sync engine keeps on the phone: where it lives on the server, where
 * it's stored on the phone, and how its rows and records convert.
 */
export type SyncAdapter<Rec extends SyncedRecord, Row extends SyncedRow> = {
  /** The Supabase table; Realtime listens on the channel `${table}-${userId}`. */
  table: string;
  /** The columns a full fetch selects. */
  columns: string;
  storageKeys(userId: string): StorageKeys;
  isRecord(v: unknown): v is Rec;
  isRow(v: unknown): v is Row;
  fromRow(row: Row): Rec;
  /** Columns a client sets when creating. */
  insertPayload(r: Rec): object;
  /** Columns a client may set when editing. */
  updatePayload(r: Rec): object;
};
