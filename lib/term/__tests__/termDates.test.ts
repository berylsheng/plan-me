import { defaultTermDates, TERM_DATES, type TermNumber } from '../termDates';

describe('TERM_DATES table', () => {
  it('has entries for 2026, 2027, 2028', () => {
    expect(Object.keys(TERM_DATES).map(Number)).toEqual(
      expect.arrayContaining([2026, 2027, 2028]),
    );
  });

  it('each year has terms 1–4', () => {
    for (const year of [2026, 2027, 2028]) {
      for (const term of [1, 2, 3, 4] as TermNumber[]) {
        expect(TERM_DATES[year][term]).toBeDefined();
        expect(TERM_DATES[year][term].start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(TERM_DATES[year][term].end).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });
});

describe('defaultTermDates', () => {
  // All 12 rows from spec section 6
  it('2026 T1: 09/02 – 02/04', () => {
    expect(defaultTermDates(2026, 1)).toEqual({ start: '2026-02-09', end: '2026-04-02' });
  });
  it('2026 T2: 20/04 – 03/07', () => {
    expect(defaultTermDates(2026, 2)).toEqual({ start: '2026-04-20', end: '2026-07-03' });
  });
  it('2026 T3: 20/07 – 25/09', () => {
    expect(defaultTermDates(2026, 3)).toEqual({ start: '2026-07-20', end: '2026-09-25' });
  });
  it('2026 T4: 12/10 – 18/12', () => {
    expect(defaultTermDates(2026, 4)).toEqual({ start: '2026-10-12', end: '2026-12-18' });
  });

  it('2027 T1: 03/02 – 09/04', () => {
    expect(defaultTermDates(2027, 1)).toEqual({ start: '2027-02-03', end: '2027-04-09' });
  });
  it('2027 T2: 27/04 – 02/07', () => {
    expect(defaultTermDates(2027, 2)).toEqual({ start: '2027-04-27', end: '2027-07-02' });
  });
  it('2027 T3: 19/07 – 24/09', () => {
    expect(defaultTermDates(2027, 3)).toEqual({ start: '2027-07-19', end: '2027-09-24' });
  });
  it('2027 T4: 11/10 – 17/12', () => {
    expect(defaultTermDates(2027, 4)).toEqual({ start: '2027-10-11', end: '2027-12-17' });
  });

  it('2028 T1: 08/02 – 13/04', () => {
    expect(defaultTermDates(2028, 1)).toEqual({ start: '2028-02-08', end: '2028-04-13' });
  });
  it('2028 T2: 01/05 – 07/07', () => {
    expect(defaultTermDates(2028, 2)).toEqual({ start: '2028-05-01', end: '2028-07-07' });
  });
  it('2028 T3: 24/07 – 29/09', () => {
    expect(defaultTermDates(2028, 3)).toEqual({ start: '2028-07-24', end: '2028-09-29' });
  });
  it('2028 T4: 16/10 – 15/12', () => {
    expect(defaultTermDates(2028, 4)).toEqual({ start: '2028-10-16', end: '2028-12-15' });
  });

  it('returns null for a year not in the table (2029)', () => {
    expect(defaultTermDates(2029, 1)).toBeNull();
  });

  it('returns null for a year not in the table (2025)', () => {
    expect(defaultTermDates(2025, 2)).toBeNull();
  });
});
