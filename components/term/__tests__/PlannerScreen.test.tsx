import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Slot } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import React, { useState } from 'react';

import type { TermPlansValue } from '@/context/TermPlansProvider';
import { sessionById } from '@/lib/term/doc';
import type { Child, Group, Session, TermPlanDoc, TermPlanRecord } from '@/lib/term/types';
import { fakePlan, fakeTermPlansValue } from '@/test-utils/fakeTermPlans';

import { PlannerScreen } from '../PlannerScreen';

const mockPlans = React.createContext<TermPlansValue | null>(null);
jest.mock('@/context/TermPlansProvider', () => ({
  useTermPlans: () => require('react').useContext(mockPlans),
}));

const mia: Child = { id: 'mia', name: 'Mia', tag: 'MIA', colour: 0 };

const session = (id: string, weekday: Session['weekday'], start: string, end: string, location?: string): Session => ({
  id,
  weekday,
  start,
  end,
  location,
});

const ballet = (pick: number | null, sessions: Session[]): Group => ({
  id: 'ballet',
  childId: 'mia',
  name: 'Ballet',
  priority: 'high',
  pick,
  sessions,
});
const swimming: Group = {
  id: 'swim',
  childId: 'mia',
  name: 'Swimming',
  priority: 'medium',
  pick: null,
  sessions: [session('sw1', 2, '16:30', '17:30', 'Pool')],
};
const tue = session('b1', 2, '16:00', '17:00', 'Studio One');
const thu = session('b2', 4, '17:00', '18:00', 'Studio One');
const wed = session('b3', 3, '15:00', '16:00', 'Studio One');

const planDoc = (doc: Partial<TermPlanDoc>): TermPlanRecord =>
  fakePlan('p1', 2027, 2, { started: true, children: [mia], ...doc });

const placed = (...sessionIds: string[]) => sessionIds.map(sessionId => ({ id: `p-${sessionId}`, sessionId }));

/** Holds the plans in state, so a successful save shows on screen as it would through the provider. */
function renderPlanner(plan: TermPlanRecord, overrides: Partial<TermPlansValue> = {}) {
  const value = fakeTermPlansValue(overrides);
  const savePlan = value.savePlan as jest.Mock;
  function Live({ children }: { children: React.ReactNode }) {
    const [plans, setPlans] = useState([plan]);
    const save = async (id: string, doc: TermPlanDoc) => {
      const ok = await savePlan(id, doc);
      if (ok) setPlans(ps => ps.map(p => (p.id === id ? { ...p, doc } : p)));
      return ok;
    };
    return <mockPlans.Provider value={{ ...value, plans, savePlan: save }}>{children}</mockPlans.Provider>;
  }
  renderRouter(
    {
      _layout: () => (
        <Live>
          <Slot />
        </Live>
      ),
      'term/[id]/planner': PlannerScreen,
    },
    { initialUrl: '/term/p1/planner' },
  );
  return value;
}

const saved = (value: TermPlansValue, call = 0): TermPlanDoc =>
  (value.savePlan as jest.Mock).mock.calls[call][1] as TermPlanDoc;

describe('Planner', () => {
  it('lists what is still to place', async () => {
    renderPlanner(planDoc({ groups: [ballet(1, [tue, thu, wed])] }));
    expect(await screen.findByText('Still to place')).toBeTruthy();
    expect(screen.getByText('Ballet (Mia): pick 1 more of 3')).toBeTruthy();
    expect(screen.getByLabelText('Ballet, Mia, Wednesday 3:00 pm to 4:00 pm, Studio One')).toBeTruthy();
  });

  it('adds a tray session to the planner', async () => {
    const value = renderPlanner(planDoc({ groups: [ballet(1, [tue, thu])] }));
    fireEvent.press(await screen.findByLabelText('Ballet, Mia, Thursday 5:00 pm to 6:00 pm, Studio One'));
    fireEvent.press(screen.getByRole('button', { name: 'Add to planner' }));
    await waitFor(() => expect(value.savePlan).toHaveBeenCalledTimes(1));
    expect(saved(value).placements.map(p => p.sessionId)).toEqual(['b2']);
  });

  it('swaps a block to another time, keeping that session’s day and time', async () => {
    const value = renderPlanner(planDoc({ groups: [ballet(1, [tue, thu, wed])], placements: placed('b1') }));
    fireEvent.press(await screen.findByLabelText('Ballet, Mia, Tuesday 4:00 pm to 5:00 pm, Studio One, has other times'));
    fireEvent.press(screen.getByRole('button', { name: 'Swap to another time' }));
    fireEvent.press(screen.getByRole('button', { name: 'Swap to Thu 5:00 pm – 6:00 pm · Studio One' }));
    await waitFor(() => expect(value.savePlan).toHaveBeenCalledTimes(1));
    const doc = saved(value);
    expect(doc.placements.map(p => p.sessionId)).toEqual(['b2']);
    expect(sessionById(doc).get('b2')?.session).toEqual(thu);
  });

  it('removes a block from the planner', async () => {
    const value = renderPlanner(planDoc({ groups: [ballet(1, [tue, thu])], placements: placed('b1') }));
    fireEvent.press(await screen.findByLabelText('Ballet, Mia, Tuesday 4:00 pm to 5:00 pm, Studio One, has other times'));
    fireEvent.press(screen.getByRole('button', { name: 'Remove from planner' }));
    await waitFor(() => expect(value.savePlan).toHaveBeenCalledTimes(1));
    expect(saved(value).placements).toEqual([]);
  });

  it('confirming High moves the stage bar to Medium', async () => {
    const value = renderPlanner(planDoc({ groups: [ballet(null, [tue]), swimming], placements: placed('b1') }));
    expect(await screen.findByText('Planning: High')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Confirm High' }));
    expect(await screen.findByText('Planning: Medium')).toBeTruthy();
    expect(saved(value).confirmed).toEqual([{ level: 'high', childId: null }]);
    // Medium ran: Swimming went in.
    expect(saved(value).placements.map(p => p.sessionId)).toEqual(['b1', 'sw1']);
  });

  it('names the child in one-by-one mode and re-plans a confirmed step', async () => {
    const value = renderPlanner(
      planDoc({
        mode: 'oneByOne',
        childOrder: ['mia'],
        groups: [ballet(null, [tue]), swimming],
        placements: placed('b1', 'sw1'),
        confirmed: [{ level: 'high', childId: 'mia' }],
      }),
    );
    expect(await screen.findByText('Planning: Medium (Mia)')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Re-plan' }));
    fireEvent.press(screen.getByRole('button', { name: 'Re-plan High (Mia)' }));
    await waitFor(() => expect(value.savePlan).toHaveBeenCalledTimes(1));
    expect(saved(value).confirmed).toEqual([]);
    expect(saved(value).placements.map(p => p.sessionId)).toEqual(['b1']);
  });

  it('works the step out again', async () => {
    const value = renderPlanner(planDoc({ groups: [ballet(1, [tue, wed])], placements: placed('b1') }));
    fireEvent.press(await screen.findByRole('button', { name: 'Work out again' }));
    await waitFor(() => expect(value.savePlan).toHaveBeenCalledTimes(1));
    expect(saved(value).placements).toHaveLength(1);
  });

  it('shows Planned once every step is confirmed', async () => {
    renderPlanner(
      planDoc({ groups: [ballet(null, [tue])], placements: placed('b1'), confirmed: [{ level: 'high', childId: null }] }),
    );
    expect(await screen.findByText('Planned')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Confirm/ })).toBeNull();
  });

  it('accepting a suggestion moves Ballet', async () => {
    const value = renderPlanner(
      planDoc({
        groups: [ballet(1, [tue, thu]), swimming],
        placements: placed('b1', 'sw1'),
        confirmed: [{ level: 'high', childId: null }],
      }),
    );
    expect(await screen.findByText('Move Ballet (Mia) from Tue 4:00 pm to Thu 5:00 pm so Swimming fits')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(value.savePlan).toHaveBeenCalledTimes(1));
    expect(saved(value).placements.map(p => p.sessionId).sort()).toEqual(['b2', 'sw1']);
    expect(saved(value).confirmed).toEqual([{ level: 'high', childId: null }]);
  });

  it('dismisses a suggestion without saving', async () => {
    const value = renderPlanner(
      planDoc({
        groups: [ballet(1, [tue, thu]), swimming],
        placements: placed('b1', 'sw1'),
        confirmed: [{ level: 'high', childId: null }],
      }),
    );
    const text = 'Move Ballet (Mia) from Tue 4:00 pm to Thu 5:00 pm so Swimming fits';
    expect(await screen.findByText(text)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Dismiss suggestion' }));
    expect(screen.queryByText(text)).toBeNull();
    expect(value.savePlan).not.toHaveBeenCalled();
  });

  it('warns about clashes before adding to the calendar, then shows the result', async () => {
    const value = renderPlanner(
      planDoc({
        groups: [ballet(null, [tue]), swimming],
        placements: placed('b1', 'sw1'),
        confirmed: [{ level: 'high', childId: null }],
      }),
      { addToCalendar: jest.fn(async () => ({ ok: true as const, added: 5, removed: 1 })) },
    );
    fireEvent.press(await screen.findByRole('button', { name: 'Add to calendar' }));
    expect(screen.getByText('Add 2 sessions to the calendar?')).toBeTruthy();
    expect(screen.getByText('1 clash still on the plan. Add anyway?')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Added 5, removed 1.')).toBeTruthy();
    expect(value.addToCalendar).toHaveBeenCalledWith('p1');
  });

  it('shows the calendar error message', async () => {
    renderPlanner(planDoc({ groups: [ballet(null, [tue])], placements: placed('b1') }), {
      addToCalendar: jest.fn(async () => ({ ok: false as const, message: 'Calendar is busy.' })),
    });
    fireEvent.press(await screen.findByRole('button', { name: 'Add to calendar' }));
    expect(screen.getByText('Add 1 session to the calendar?')).toBeTruthy();
    expect(screen.queryByText(/still on the plan/)).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Calendar is busy.')).toBeTruthy();
  });

  it('keeps the plan on screen when a save fails', async () => {
    renderPlanner(planDoc({ groups: [ballet(null, [tue]), swimming], placements: placed('b1') }), {
      savePlan: jest.fn(async () => false),
    });
    fireEvent.press(await screen.findByRole('button', { name: 'Confirm High' }));
    expect(await screen.findByText("Couldn't save. Try again.")).toBeTruthy();
    expect(screen.getByText('Planning: High')).toBeTruthy();
  });

  it('says when the plan was deleted', async () => {
    renderPlanner(fakePlan('other', 2027, 2));
    expect(await screen.findByText('This plan was deleted.')).toBeTruthy();
  });

  it('keeps a newer plan read-only', async () => {
    renderPlanner({ ...fakePlan('p1', 2027, 2), doc: { v: 2 } });
    expect(await screen.findByText('Update Plan-Me to open this plan.')).toBeTruthy();
  });
});
