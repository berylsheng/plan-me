export type TermNumber = 1 | 2 | 3 | 4;

export type TermRange = { start: string; end: string };

/**
 * Built-in NZ school term dates (state and state-integrated schools), from
 * education.govt.nz. Term 1 starts on the latest start in the Ministry's
 * window; Term 4 ends on its "no later than" date. Add a year as one line.
 */
export const TERM_DATES: Record<number, Record<TermNumber, TermRange>> = {
  2026: { 1: { start: '2026-02-09', end: '2026-04-02' }, 2: { start: '2026-04-20', end: '2026-07-03' }, 3: { start: '2026-07-20', end: '2026-09-25' }, 4: { start: '2026-10-12', end: '2026-12-18' } },
  2027: { 1: { start: '2027-02-03', end: '2027-04-09' }, 2: { start: '2027-04-27', end: '2027-07-02' }, 3: { start: '2027-07-19', end: '2027-09-24' }, 4: { start: '2027-10-11', end: '2027-12-17' } },
  2028: { 1: { start: '2028-02-08', end: '2028-04-13' }, 2: { start: '2028-05-01', end: '2028-07-07' }, 3: { start: '2028-07-24', end: '2028-09-29' }, 4: { start: '2028-10-16', end: '2028-12-15' } },
};

/** Default dates (yyyy-mm-dd) for a term, or null when the year isn't in the table. */
export function defaultTermDates(year: number, term: TermNumber): TermRange | null {
  const range = TERM_DATES[year]?.[term];
  return range ? { ...range } : null;
}
