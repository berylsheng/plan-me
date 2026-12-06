import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Slot, useLocalSearchParams } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import React from 'react';
import { Text } from 'react-native';

import { FamilyContext } from '@/context/FamilyProvider';
import type { TermPlansValue } from '@/context/TermPlansProvider';
import type { Child, Group, TermPlanDoc, TermPlanRecord } from '@/lib/term/types';
import { FAKE_BOB, FAKE_ME, fakeFamilyValue } from '@/test-utils/fakeFamily';
import { fakePlan, fakeTermPlansValue } from '@/test-utils/fakeTermPlans';

import { PlanEditor } from '../PlanEditor';

let mockTermPlans: TermPlansValue;
jest.mock('@/context/TermPlansProvider', () => ({ useTermPlans: () => mockTermPlans }));
jest.mock('react-native-calendars', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    Calendar: ({ onDayPress }: { onDayPress: (d: { dateString: string }) => void }) =>
      React.createElement(Text, { onPress: () => onDayPress({ dateString: '2027-05-01' }) }, 'Pick 01/05/2027'),
  };
});
jest.mock('@react-native-community/datetimepicker', () => ({ __esModule: true, default: () => null }));

const ava: Child = { id: 'c1', name: 'Ava', tag: 'AV', colour: 0 };
const ben: Child = { id: 'c2', name: 'Ben', tag: 'BN', colour: 1 };
const ballet: Group = {
  id: 'g1',
  childId: 'c1',
  name: 'Ballet',
  priority: 'high',
  pick: null,
  sessions: [{ id: 's1', weekday: 1, start: '15:30', end: '16:30', location: 'Hall' }],
};

function PlannerStub() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Text>{`Planner for ${id}`}</Text>;
}

function renderEditor(plans: TermPlanRecord[], value: TermPlansValue = fakeTermPlansValue({ plans })) {
  mockTermPlans = value;
  const members = [{ ...FAKE_ME, tag: 'AZ' }, FAKE_BOB];
  renderRouter(
    {
      _layout: () => (
        <FamilyContext.Provider value={fakeFamilyValue({ members })}>
          <Slot />
        </FamilyContext.Provider>
      ),
      term: () => <Text>Plan list</Text>,
      'term/[id]/index': PlanEditor,
      'term/[id]/planner': PlannerStub,
    },
    { initialUrl: '/term/p1' },
  );
  return value;
}

const saved = (value: TermPlansValue, call = 0): TermPlanDoc =>
  (value.savePlan as jest.Mock).mock.calls[call][1] as TermPlanDoc;

describe('Term plan entry', () => {
  it('shows the plan, its children and activities', async () => {
    renderEditor([fakePlan('p1', 2027, 1, { children: [ava], groups: [ballet] })]);
    expect(await screen.findByText('Term 1 2027')).toBeTruthy();
    expect(screen.getByText('03/02/2027')).toBeTruthy();
    expect(screen.getByText('Ava @AV')).toBeTruthy();
    expect(screen.getByText('Ballet · High · All sessions')).toBeTruthy();
    expect(screen.getByText('Mon 3:30 pm – 4:30 pm · Hall')).toBeTruthy();
  });

  it('adds a child', async () => {
    const value = renderEditor([fakePlan('p1', 2027, 1)]);
    fireEvent.press(await screen.findByRole('button', { name: 'Add child' }));
    fireEvent.changeText(screen.getByLabelText("Child's name"), 'Ava');
    fireEvent.changeText(screen.getByLabelText('Tag'), '@av');
    fireEvent.press(screen.getByRole('button', { name: 'Save child' }));
    await waitFor(() => expect(value.savePlan).toHaveBeenCalled());
    expect(saved(value).children).toEqual([{ id: expect.any(String), name: 'Ava', tag: 'AV', colour: 0 }]);
  });

  it('refuses a tag a family member already uses', async () => {
    const value = renderEditor([fakePlan('p1', 2027, 1)]);
    fireEvent.press(await screen.findByRole('button', { name: 'Add child' }));
    fireEvent.changeText(screen.getByLabelText("Child's name"), 'Azza');
    fireEvent.changeText(screen.getByLabelText('Tag'), 'az');
    fireEvent.press(screen.getByRole('button', { name: 'Save child' }));
    expect(await screen.findByText('Another child or family member already uses @AZ.')).toBeTruthy();
    expect(value.savePlan).not.toHaveBeenCalled();
  });

  it('adds an activity with its sessions', async () => {
    const value = renderEditor([fakePlan('p1', 2027, 1, { children: [ava] })]);
    fireEvent.press(await screen.findByRole('button', { name: 'Add activity for Ava' }));
    fireEvent.changeText(screen.getByLabelText('Activity name'), 'Swim');
    expect(screen.getByRole('radio', { name: 'Medium' })).toBeChecked();
    fireEvent.press(screen.getByRole('button', { name: 'Add session' }));
    fireEvent.changeText(within(screen.getByLabelText('Session 1')).getByLabelText('Location (optional)'), 'Pool');
    fireEvent.press(screen.getByRole('button', { name: 'Save activity' }));
    await waitFor(() => expect(value.savePlan).toHaveBeenCalled());
    expect(saved(value).groups).toEqual([
      {
        id: expect.any(String),
        childId: 'c1',
        name: 'Swim',
        priority: 'medium',
        pick: null,
        sessions: [{ id: expect.any(String), weekday: 1, start: '15:30', end: '16:30', location: 'Pool' }],
      },
    ]);
  });

  it('refuses picking every session', async () => {
    const value = renderEditor([fakePlan('p1', 2027, 1, { children: [ava] })]);
    fireEvent.press(await screen.findByRole('button', { name: 'Add activity for Ava' }));
    fireEvent.changeText(screen.getByLabelText('Activity name'), 'Swim');
    fireEvent.press(screen.getByRole('button', { name: 'Add session' }));
    fireEvent.press(screen.getByRole('button', { name: 'Add session' }));
    fireEvent.press(screen.getByRole('button', { name: 'Add session' }));
    fireEvent.press(screen.getByRole('radio', { name: 'Pick' }));
    fireEvent.changeText(screen.getByLabelText('How many to pick'), '3');
    fireEvent.press(screen.getByRole('button', { name: 'Save activity' }));
    expect(await screen.findByText('Pick from 1 to 2.')).toBeTruthy();
    expect(value.savePlan).not.toHaveBeenCalled();
  });

  it('orders children one at a time', async () => {
    const value = renderEditor([fakePlan('p1', 2027, 1, { mode: 'oneByOne', children: [ava, ben] })]);
    fireEvent.press(await screen.findByRole('button', { name: 'Move Ben up' }));
    await waitFor(() => expect(value.savePlan).toHaveBeenCalled());
    expect(saved(value).childOrder).toEqual(['c2', 'c1']);
  });

  it('starts planning and opens the planner', async () => {
    const value = renderEditor([fakePlan('p1', 2027, 1, { children: [ava], groups: [ballet] })]);
    fireEvent.press(await screen.findByRole('button', { name: 'Start planning' }));
    expect(await screen.findByText('Planner for p1')).toBeTruthy();
    const doc = saved(value);
    expect(doc.started).toBe(true);
    expect(doc.placements).toEqual([{ id: expect.any(String), sessionId: 's1' }]);
  });

  it('opens the planner of a started plan', async () => {
    const value = renderEditor([fakePlan('p1', 2027, 1, { children: [ava], groups: [ballet], started: true })]);
    fireEvent.press(await screen.findByRole('button', { name: 'Open planner' }));
    expect(await screen.findByText('Planner for p1')).toBeTruthy();
    expect(value.savePlan).not.toHaveBeenCalled();
  });

  it('keeps the edit when the plan could not be stored', async () => {
    renderEditor([fakePlan('p1', 2027, 1)], fakeTermPlansValue({ plans: [fakePlan('p1', 2027, 1)], savePlan: jest.fn(async () => false) }));
    fireEvent.press(await screen.findByRole('button', { name: 'Add child' }));
    fireEvent.changeText(screen.getByLabelText("Child's name"), 'Ava');
    fireEvent.changeText(screen.getByLabelText('Tag'), 'AV');
    fireEvent.press(screen.getByRole('button', { name: 'Save child' }));
    expect(await screen.findByText("Couldn't save. Try again.")).toBeTruthy();
    expect(screen.getByLabelText("Child's name").props.value).toBe('Ava');
  });

  it('does not save a start date after the end date', async () => {
    const value = renderEditor([fakePlan('p1', 2027, 1)]);
    fireEvent.press(await screen.findByRole('button', { name: 'Start date' }));
    fireEvent.press(screen.getByText('Pick 01/05/2027'));
    expect(await screen.findByText('The term must start before it ends.')).toBeTruthy();
    expect(screen.getByText('01/05/2027')).toBeTruthy();
    expect(value.savePlan).not.toHaveBeenCalled();
  });

  it('saves a valid date change', async () => {
    const value = renderEditor([fakePlan('p1', 2027, 1)]);
    fireEvent.press(await screen.findByRole('button', { name: 'End date' }));
    fireEvent.press(screen.getByText('Pick 01/05/2027'));
    await waitFor(() => expect(value.savePlan).toHaveBeenCalled());
    expect(saved(value)).toMatchObject({ startDate: '2027-02-03', endDate: '2027-05-01' });
  });

  it('keeps a date change that could not be stored', async () => {
    const plans = [fakePlan('p1', 2027, 1)];
    renderEditor(plans, fakeTermPlansValue({ plans, savePlan: jest.fn(async () => false) }));
    fireEvent.press(await screen.findByRole('button', { name: 'End date' }));
    fireEvent.press(screen.getByText('Pick 01/05/2027'));
    expect(await screen.findByText("Couldn't save. Try again.")).toBeTruthy();
    expect(screen.getByText('01/05/2027')).toBeTruthy();
    expect(screen.queryByText('09/04/2027')).toBeNull();
  });

  it('keeps the mode once planning has started', async () => {
    const value = renderEditor([fakePlan('p1', 2027, 1, { children: [ava], groups: [ballet], started: true })]);
    const oneAtATime = await screen.findByRole('radio', { name: 'One at a time' });
    expect(oneAtATime).toBeDisabled();
    expect(screen.getByText("Mode can't change once planning has started.")).toBeTruthy();
    fireEvent.press(oneAtATime);
    expect(value.savePlan).not.toHaveBeenCalled();
  });

  it('does not open the planner while the dates are wrong', async () => {
    renderEditor([
      fakePlan('p1', 2027, 1, { children: [ava], groups: [ballet], started: true, startDate: '2027-05-01', endDate: '2027-04-09' }),
    ]);
    const open = await screen.findByRole('button', { name: 'Open planner' });
    expect(open).toBeDisabled();
    expect(screen.getByText('Fix the term dates first.')).toBeTruthy();
    fireEvent.press(open);
    expect(screen.queryByText('Planner for p1')).toBeNull();
  });

  it('says when the plan was deleted', async () => {
    renderEditor([]);
    expect(await screen.findByText('This plan was deleted.')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Plan list')).toBeTruthy();
  });

  it('asks for a newer Plan-Me for a plan it cannot read', async () => {
    renderEditor([{ ...fakePlan('p1', 2027, 1), doc: { v: 2 } }]);
    expect(await screen.findByText('Update Plan-Me to open this plan.')).toBeTruthy();
  });
});
