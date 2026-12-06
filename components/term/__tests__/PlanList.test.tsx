import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Slot, useLocalSearchParams } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import React from 'react';
import { Text } from 'react-native';

import type { TermPlansValue } from '@/context/TermPlansProvider';
import { FamilyContext } from '@/context/FamilyProvider';
import type { EventRecord } from '@/lib/events/rows';
import { planCalendar } from '@/lib/term/calendarSync';
import type { Child, Group, TermPlanDoc, TermPlanRecord } from '@/lib/term/types';
import { fakeFamilyValue } from '@/test-utils/fakeFamily';
import { fakePlan, fakeTermPlansValue } from '@/test-utils/fakeTermPlans';

import { PlanList } from '../PlanList';

let mockTermPlans: TermPlansValue;
const mockSaveEventChanges = jest.fn(async () => true);
let mockEventRecords: Record<string, EventRecord> = {};

jest.mock('@/context/TermPlansProvider', () => ({ useTermPlans: () => mockTermPlans }));
jest.mock('@/context/EventsProvider', () => ({
  useEvents: () => ({ records: mockEventRecords, saveEventChanges: mockSaveEventChanges }),
}));
jest.mock('@/context/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));

const kid = (id: string, tag: string): Child => ({ id, name: `Kid ${tag}`, tag, colour: 0 });
const ballet: Group = {
  id: 'g1',
  childId: 'c1',
  name: 'Ballet',
  priority: 'high',
  pick: null,
  sessions: [{ id: 's1', weekday: 1, start: '15:30', end: '16:30' }],
};
const twoKids: Partial<TermPlanDoc> = { children: [kid('c1', 'AZ'), kid('c2', 'BO')], groups: [ballet] };

function PlanStub() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Text>{`Plan ${id}`}</Text>;
}

function renderList(value: TermPlansValue, family = fakeFamilyValue()) {
  mockTermPlans = value;
  renderRouter(
    {
      _layout: () => (
        <FamilyContext.Provider value={family}>
          <Slot />
        </FamilyContext.Provider>
      ),
      term: PlanList,
      'term/new': () => <Text>New plan screen</Text>,
      'term/[id]/index': PlanStub,
    },
    { initialUrl: '/term' },
  );
}

beforeEach(() => {
  mockSaveEventChanges.mockClear();
  mockSaveEventChanges.mockImplementation(async () => true);
  mockEventRecords = {};
});

describe('Term plan list', () => {
  it('shows each plan with its children and status', async () => {
    renderList(
      fakeTermPlansValue({
        plans: [
          fakePlan('p1', 2027, 2, twoKids),
          fakePlan('p2', 2027, 1, { ...twoKids, started: true }),
          fakePlan('p3', 2026, 4, { children: [kid('c1', 'AZ')], groups: [ballet], started: true, confirmed: [{ level: 'high', childId: null }] }),
          { ...fakePlan('p4', 2026, 3), doc: { v: 2 } },
        ],
      }),
    );
    expect(await screen.findByText('Term 2 2027 · 2 children · Not started')).toBeTruthy();
    expect(screen.getByText('Term 1 2027 · 2 children · Planning')).toBeTruthy();
    expect(screen.getByText('Term 4 2026 · 1 child · Planned')).toBeTruthy();
    expect(screen.getByText('Term 3 2026 · Needs a newer Plan-Me')).toBeTruthy();
  });

  it('opens a plan and the new plan screen', async () => {
    renderList(fakeTermPlansValue({ plans: [fakePlan('p1', 2027, 2)] }));
    fireEvent.press(await screen.findByRole('button', { name: 'New term plan' }));
    expect(await screen.findByText('New plan screen')).toBeTruthy();
  });

  it('opens a plan from its row', async () => {
    renderList(fakeTermPlansValue({ plans: [fakePlan('p1', 2027, 2)] }));
    fireEvent.press(await screen.findByRole('button', { name: 'Term 2 2027 · 0 children · Not started' }));
    expect(await screen.findByText('Plan p1')).toBeTruthy();
  });

  it('copies a plan to the next term without its placements', async () => {
    const value = fakeTermPlansValue({
      plans: [
        fakePlan('p1', 2027, 4, {
          ...twoKids,
          started: true,
          placements: [{ id: 'pl1', sessionId: 's1' }],
          confirmed: [{ level: 'high', childId: null }],
          synced: { pl1: { seriesId: 'x', fingerprint: 'y' } },
        }),
      ],
    });
    renderList(value);
    fireEvent.press(await screen.findByRole('button', { name: 'More for Term 4 2027' }));
    fireEvent.press(screen.getByRole('button', { name: 'Copy to new term' }));
    expect(screen.getByRole('radio', { name: '2028' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Term 1' })).toBeChecked();
    fireEvent.press(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(value.createPlan).toHaveBeenCalled());
    expect(value.createPlan).toHaveBeenCalledWith(
      2028,
      1,
      expect.objectContaining({
        startDate: '2028-02-08',
        endDate: '2028-04-13',
        children: twoKids.children,
        groups: twoKids.groups,
        placements: [],
        confirmed: [],
        synced: {},
        started: false,
      }),
    );
    expect(await screen.findByText('Plan new-plan')).toBeTruthy();
  });

  it('waits for the family before making or copying a plan, so its sharing is right', async () => {
    const value = fakeTermPlansValue({ plans: [fakePlan('p1', 2027, 4, twoKids)] });
    renderList(value, fakeFamilyValue({ loading: true, family: null }));
    const newPlan = await screen.findByRole('button', { name: 'New term plan' });
    expect(newPlan).toBeDisabled();
    expect(screen.getByText('Loading your family…')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'More for Term 4 2027' }));
    fireEvent.press(screen.getByRole('button', { name: 'Copy to new term' }));
    const copy = screen.getByRole('button', { name: 'Copy' });
    expect(copy).toBeDisabled();
    fireEvent.press(copy);
    expect(value.createPlan).not.toHaveBeenCalled();
    expect(screen.getAllByText('Loading your family…').length).toBe(2);
  });

  it('deletes a plan after asking', async () => {
    const value = fakeTermPlansValue({ plans: [fakePlan('p1', 2027, 2)] });
    renderList(value);
    fireEvent.press(await screen.findByRole('button', { name: 'More for Term 2 2027' }));
    fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByText('Delete this plan?')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Also remove its events from the calendar' })).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Delete plan' }));
    await waitFor(() => expect(value.deletePlan).toHaveBeenCalledWith('p1'));
    expect(mockSaveEventChanges).not.toHaveBeenCalled();
  });

  const unsynced = () =>
    fakePlan('p1', 2027, 2, { ...twoKids, started: true, placements: [{ id: 'pl1', sessionId: 's1' }] }) as TermPlanRecord & {
      doc: TermPlanDoc;
    };
  // What Add to calendar made for the plan, in a family (fakeFamilyValue has one).
  const made = () => planCalendar(unsynced(), {}, 'user-1', true);
  const synced = () => ({ ...unsynced(), doc: { ...unsynced().doc, synced: made().synced } });
  // An event the user made themselves, which deleting the plan must leave alone.
  const userEvent: EventRecord = {
    id: 'e2',
    dateKey: '2027-05-03',
    name: 'Ballet',
    startTime: '15:30',
    endTime: '16:30',
    ownerId: 'user-1',
    visibility: 'shared',
    memberIds: [],
    occurrenceId: 'other',
    updatedAt: null,
  };

  it('also removes the plan’s events before deleting it', async () => {
    const planMade = made().changes.create[0];
    mockEventRecords = { [planMade.id]: planMade, e2: userEvent };
    const value = fakeTermPlansValue({ plans: [synced()] });
    renderList(value);
    fireEvent.press(await screen.findByRole('button', { name: 'More for Term 2 2027' }));
    fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.press(screen.getByRole('checkbox', { name: 'Also remove its events from the calendar' }));
    fireEvent.press(screen.getByRole('button', { name: 'Delete plan' }));
    await waitFor(() => expect(value.deletePlan).toHaveBeenCalledWith('p1'));
    expect(mockSaveEventChanges).toHaveBeenCalledWith({ remove: [planMade.id], update: [], create: [] });
  });

  it('keeps the plan when its events could not be removed', async () => {
    const planMade = made().changes.create[0];
    mockEventRecords = { [planMade.id]: planMade };
    mockSaveEventChanges.mockImplementation(async () => false);
    const value = fakeTermPlansValue({ plans: [synced()] });
    renderList(value);
    fireEvent.press(await screen.findByRole('button', { name: 'More for Term 2 2027' }));
    fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.press(screen.getByRole('checkbox', { name: 'Also remove its events from the calendar' }));
    fireEvent.press(screen.getByRole('button', { name: 'Delete plan' }));
    expect(await screen.findByText("Couldn't save. Try again.")).toBeTruthy();
    expect(value.deletePlan).not.toHaveBeenCalled();
  });
});
