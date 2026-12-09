import { emptyDoc, isEditable } from '../doc';
import { insertPayload, isTermPlanRecord, isTermPlanRow, recordFromRow, type TermPlanRow, updatePayload } from '../rows';

const ID = '3f1c8a52-7b0e-4c1d-9a6f-2e5b8d4c7a10';
const OWNER = '9b2e4f61-1c3d-4a5b-8e7f-0a1b2c3d4e5f';

const row = (overrides: Partial<TermPlanRow> = {}): TermPlanRow => ({
  id: ID,
  owner_id: OWNER,
  family_id: null,
  visibility: 'personal',
  year: 2027,
  term: 1,
  doc: emptyDoc(2027, 1),
  updated_at: '2026-12-01T09:00:00.000Z',
  deleted_at: null,
  ...overrides,
});

describe('term plan rows', () => {
  it('round-trips a row through a record and back', () => {
    const r = row({ visibility: 'shared', family_id: 'fam-1', term: 3 });
    expect(isTermPlanRow(r)).toBe(true);
    const record = recordFromRow(r);
    expect(record).toEqual({
      id: ID,
      ownerId: OWNER,
      visibility: 'shared',
      year: 2027,
      term: 3,
      doc: r.doc,
      updatedAt: '2026-12-01T09:00:00.000Z',
    });
    expect(isTermPlanRecord(record)).toBe(true);
    expect(isEditable(record)).toBe(true);
    expect(insertPayload(record)).toEqual({ id: ID, owner_id: OWNER, visibility: 'shared', year: 2027, term: 3, doc: r.doc });
    expect(updatePayload(record)).toEqual({ visibility: 'shared', year: 2027, term: 3, doc: r.doc });
  });

  it('keeps a doc from a newer version as a valid record that is not editable', () => {
    const r = row({ doc: { v: 2 } });
    expect(isTermPlanRow(r)).toBe(true);
    const record = recordFromRow(r);
    expect(record.doc).toEqual({ v: 2 });
    expect(isTermPlanRecord(record)).toBe(true);
    expect(isEditable(record)).toBe(false);
  });

  it('keeps a damaged doc as is', () => {
    const record = recordFromRow(row({ doc: 'not a plan' }));
    expect(isTermPlanRecord(record)).toBe(true);
    expect(isEditable(record)).toBe(false);
  });

  it('rejects rows and records with the wrong shape', () => {
    expect(isTermPlanRow(null)).toBe(false);
    expect(isTermPlanRow({ ...row(), term: 5 })).toBe(false);
    expect(isTermPlanRow({ ...row(), year: '2027' })).toBe(false);
    expect(isTermPlanRow({ ...row(), visibility: 'public' })).toBe(false);
    expect(isTermPlanRow({ ...row(), doc: undefined })).toBe(false);
    expect(isTermPlanRow({ ...row(), updated_at: null })).toBe(false);
    const record = recordFromRow(row());
    expect(isTermPlanRecord({ ...record, id: 'not-a-uuid' })).toBe(false);
    expect(isTermPlanRecord({ ...record, term: 0 })).toBe(false);
    expect(isTermPlanRecord({ ...record, year: 2027.5 })).toBe(false);
    expect(isTermPlanRecord({ ...record, doc: undefined })).toBe(false);
  });
});
