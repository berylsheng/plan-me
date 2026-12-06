import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import React from 'react';
import { Text } from 'react-native';

import type { TermPlansValue } from '@/context/TermPlansProvider';
import { fakeTermPlansValue } from '@/test-utils/fakeTermPlans';

import { NewPlanForm } from '../NewPlanForm';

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

function PlanStub() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Text>{`Plan ${id}`}</Text>;
}

function renderForm(value: TermPlansValue = fakeTermPlansValue()) {
  mockTermPlans = value;
  renderRouter(
    {
      'term/new': () => <NewPlanForm today="2026-12-07" />,
      'term/[id]/index': PlanStub,
    },
    { initialUrl: '/term/new' },
  );
  return value;
}

describe('New term plan', () => {
  it('offers this year or next, starting on the next term', async () => {
    renderForm();
    expect(await screen.findByRole('radio', { name: '2026' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: '2027' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Term 1' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: '2028' })).toBeNull();
  });

  it('fills in the term dates from the table', async () => {
    renderForm();
    fireEvent.press(await screen.findByRole('radio', { name: 'Term 2' }));
    fireEvent.press(screen.getByRole('radio', { name: 'Term 1' }));
    expect(screen.getByText('03/02/2027')).toBeTruthy();
    expect(screen.getByText('09/04/2027')).toBeTruthy();
  });

  it('creates the plan with its settings and opens it', async () => {
    const value = renderForm();
    fireEvent.press(await screen.findByRole('radio', { name: 'One at a time' }));
    fireEvent(screen.getByLabelText('Children can be at different places at the same time'), 'valueChange', true);
    fireEvent.press(screen.getByRole('button', { name: 'Create plan' }));
    await waitFor(() => expect(value.createPlan).toHaveBeenCalled());
    expect(value.createPlan).toHaveBeenCalledWith(
      2027,
      1,
      expect.objectContaining({ startDate: '2027-02-03', endDate: '2027-04-09', mode: 'oneByOne', allowApart: true }),
    );
    expect(await screen.findByText('Plan new-plan')).toBeTruthy();
  });

  it('blocks saving when the term starts after it ends', async () => {
    const value = renderForm();
    fireEvent.press(await screen.findByRole('button', { name: 'Start date' }));
    fireEvent.press(screen.getByText('Pick 01/05/2027'));
    expect(screen.getByText('01/05/2027')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Create plan' }));
    expect(await screen.findByText('The term must start before it ends.')).toBeTruthy();
    expect(value.createPlan).not.toHaveBeenCalled();
  });

  it('says so when the plan could not be stored', async () => {
    renderForm(fakeTermPlansValue({ createPlan: jest.fn(async () => null) }));
    fireEvent.press(await screen.findByRole('button', { name: 'Create plan' }));
    expect(await screen.findByText("Couldn't save. Try again.")).toBeTruthy();
  });
});
