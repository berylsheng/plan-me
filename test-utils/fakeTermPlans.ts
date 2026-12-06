import type { TermPlansValue } from '@/context/TermPlansProvider';
import { emptyDoc } from '@/lib/term/doc';
import type { TermNumber } from '@/lib/term/termDates';
import type { TermPlanDoc, TermPlanRecord } from '@/lib/term/types';

const idle = { state: 'idle' as const, pending: 0, lastSyncedAt: null };

/** A personal plan of the signed-in user: an empty doc with these fields changed. */
export function fakePlan(id: string, year: number, term: TermNumber, doc: Partial<TermPlanDoc> = {}): TermPlanRecord {
  return { id, ownerId: 'user-1', visibility: 'personal', year, term, doc: { ...emptyDoc(year, term), ...doc }, updatedAt: null };
}

/** Term plans with every action a jest.fn that succeeds. */
export function fakeTermPlansValue(overrides: Partial<TermPlansValue> = {}): TermPlansValue {
  return {
    plans: [],
    status: idle,
    createPlan: jest.fn(async () => 'new-plan'),
    savePlan: jest.fn(async () => true),
    deletePlan: jest.fn(async () => true),
    addToCalendar: jest.fn(async () => ({ ok: true as const, added: 0, removed: 0 })),
    ...overrides,
  };
}
