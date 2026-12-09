import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Slot } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import React, { useState } from 'react';

import type { TermPlansValue } from '@/context/TermPlansProvider';
import type { EventRecord } from '@/lib/events/rows';
import { planCalendar } from '@/lib/term/calendarSync';
import { sessionById } from '@/lib/term/doc';
import type { Child, Group, Session, TermPlanDoc, TermPlanRecord } from '@/lib/term/types';
import { fakePlan, fakeTermPlansValue } from '@/test-utils/fakeTermPlans';

import { CALENDAR_FAILED, PlannerScreen, swapPlacement } from '../PlannerScreen';
import type { DragDrop, Dragged, DropTarget } from '../useDragDrop';

/** The planner's drag and drop, so tests can drop without a real gesture. */
const mockDrag: { current: DragDrop | null } = { current: null };
jest.mock('../useDragDrop', () => {
  const actual = jest.requireActual<typeof import('../useDragDrop')>('../useDragDrop');
  return {
    ...actual,
    useDragDrop: (...args: Parameters<typeof actual.useDragDrop>) => (mockDrag.current = actual.useDragDrop(...args)),
  };
});

const mockInsets = { top: 0, right: 0, bottom: 0, left: 0 };
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => mockInsets,
}));

const mockPlans = React.createContext<TermPlansValue | null>(null);
jest.mock('@/context/TermPlansProvider', () => ({
  useTermPlans: () => require('react').useContext(mockPlans),
}));

// The calendar sheet counts what Add to calendar would change in the events on this phone.
let mockEventRecords: Record<string, EventRecord> = {};
jest.mock('@/context/EventsProvider', () => ({ useEvents: () => ({ records: mockEventRecords }) }));
jest.mock('@/context/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
jest.mock('@/context/FamilyProvider', () => ({ useFamily: () => ({ family: null }) }));

beforeEach(() => {
  mockEventRecords = {};
});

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

/** Opens the docked "Still to place" sheet. */
const openTray = async () => fireEvent.press(await screen.findByRole('button', { name: /^Still to place/ }));

const saved = (value: TermPlansValue, call = 0): TermPlanDoc =>
  (value.savePlan as jest.Mock).mock.calls[call][1] as TermPlanDoc;

describe('Planner', () => {
  it('lists what is still to place', async () => {
    renderPlanner(planDoc({ groups: [ballet(1, [tue, thu, wed])] }));
    expect(await screen.findByRole('button', { name: 'Still to place, 3 not placed' })).toBeTruthy();
    expect(screen.queryByText('Ballet (Mia): pick 1 more of 3')).toBeNull();
    await openTray();
    expect(screen.getByText('Ballet (Mia): pick 1 more of 3')).toBeTruthy();
    expect(screen.getByLabelText('Ballet, Mia, Wednesday 3:00 pm to 4:00 pm, Studio One')).toBeTruthy();
  });

  it('adds a tray session to the planner', async () => {
    const value = renderPlanner(planDoc({ groups: [ballet(1, [tue, thu])] }));
    await openTray();
    fireEvent.press(screen.getByLabelText('Ballet, Mia, Thursday 5:00 pm to 6:00 pm, Studio One'));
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
    // Term 2 2027 has ten Tuesdays: two Tuesday sessions make 20 events.
    expect(screen.getByText('Add 20 events to the calendar?')).toBeTruthy();
    expect(screen.getByText('1 clash still on the plan. Add anyway?')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Added 5 events and removed 1.')).toBeTruthy();
    expect(value.addToCalendar).toHaveBeenCalledWith('p1');
  });

  describe('once the plan is on the calendar', () => {
    /** Ballet on Tuesdays, already added: its link and its ten events on this phone. */
    const added = () => {
      const plan = planDoc({ groups: [ballet(null, [tue, thu])], placements: placed('b1') }) as TermPlanRecord & { doc: TermPlanDoc };
      const made = planCalendar(plan, {}, 'user-1', false);
      mockEventRecords = Object.fromEntries(made.changes.create.map(r => [r.id, r]));
      return { ...plan.doc, synced: made.synced };
    };

    it('counts the events it would add and remove', async () => {
      const doc = added();
      renderPlanner(planDoc({ ...doc, placements: placed('b2') }));
      fireEvent.press(await screen.findByRole('button', { name: 'Add to calendar' }));
      expect(screen.getByText('Add 10 events and remove 10 from the calendar?')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Add' })).toBeTruthy();
    });

    it('says when it would only remove events', async () => {
      const doc = added();
      renderPlanner(planDoc({ ...doc, placements: [] }), {
        addToCalendar: jest.fn(async () => ({ ok: true as const, added: 0, removed: 10 })),
      });
      fireEvent.press(await screen.findByRole('button', { name: 'Add to calendar' }));
      expect(screen.getByText('Remove 10 events from the calendar?')).toBeTruthy();
      fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
      expect(await screen.findByText('Removed 10 events.')).toBeTruthy();
    });

    it('says when the calendar is already up to date, with nothing to press', async () => {
      const doc = added();
      const value = renderPlanner(planDoc(doc));
      fireEvent.press(await screen.findByRole('button', { name: 'Add to calendar' }));
      expect(screen.getByText('The calendar is already up to date.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
      fireEvent.press(screen.getByRole('button', { name: 'OK' }));
      expect(screen.queryByText('The calendar is already up to date.')).toBeNull();
      expect(value.addToCalendar).not.toHaveBeenCalled();
    });
  });

  it('shows the calendar error message', async () => {
    renderPlanner(planDoc({ groups: [ballet(null, [tue])], placements: placed('b1') }), {
      addToCalendar: jest.fn(async () => ({ ok: false as const, message: 'Calendar is busy.' })),
    });
    fireEvent.press(await screen.findByRole('button', { name: 'Add to calendar' }));
    expect(screen.getByText('Add 10 events to the calendar?')).toBeTruthy();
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

  it('says All placed when nothing is left', async () => {
    renderPlanner(planDoc({ groups: [ballet(null, [tue])], placements: placed('b1') }));
    expect(await screen.findByRole('button', { name: 'Still to place, All placed' })).toBeTruthy();
  });

  it('only offers swaps to sessions not already placed', async () => {
    renderPlanner(planDoc({ groups: [ballet(2, [tue, thu, wed])], placements: placed('b1', 'b2') }));
    fireEvent.press(await screen.findByLabelText('Ballet, Mia, Tuesday 4:00 pm to 5:00 pm, Studio One, has other times'));
    fireEvent.press(screen.getByRole('button', { name: 'Swap to another time' }));
    expect(screen.getByRole('button', { name: 'Swap to Wed 3:00 pm – 4:00 pm · Studio One' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Swap to Thu/ })).toBeNull();
  });

  it('does nothing when swapping to a session that is already placed', () => {
    const doc = planDoc({ groups: [ballet(2, [tue, thu])], placements: placed('b1', 'b2') }).doc as TermPlanDoc;
    expect(swapPlacement(doc, 'p-b1', 'b2', 'new')).toBeNull();
    expect(swapPlacement(doc, 'p-b1', 'b1', 'new')).toBeNull();
  });

  it('keeps a dismissed suggestion hidden after another save in the same step', async () => {
    const art: Group = {
      id: 'art',
      childId: 'mia',
      name: 'Art',
      priority: 'medium',
      pick: null,
      sessions: [session('a1', 1, '09:00', '10:00', 'Hall')],
    };
    const value = renderPlanner(
      planDoc({
        groups: [ballet(1, [tue, thu]), swimming, art],
        placements: placed('b1', 'sw1'),
        confirmed: [{ level: 'high', childId: null }],
      }),
    );
    const text = 'Move Ballet (Mia) from Tue 4:00 pm to Thu 5:00 pm so Swimming fits';
    expect(await screen.findByText(text)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Dismiss suggestion' }));
    await openTray();
    fireEvent.press(screen.getByLabelText('Art, Mia, Monday 9:00 am to 10:00 am, Hall'));
    fireEvent.press(screen.getByRole('button', { name: 'Add to planner' }));
    await waitFor(() => expect(value.savePlan).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Planning: Medium')).toBeTruthy();
    expect(screen.queryByText(text)).toBeNull();
  });

  it('turns the buttons off while a save runs', async () => {
    let finish: (ok: boolean) => void = () => undefined;
    const value = renderPlanner(planDoc({ groups: [ballet(null, [tue]), swimming], placements: placed('b1') }), {
      savePlan: jest.fn(() => new Promise<boolean>(resolve => (finish = resolve))),
    });
    fireEvent.press(await screen.findByRole('button', { name: 'Confirm High' }));
    expect(screen.getByRole('button', { name: 'Confirm High' })).toBeDisabled();
    fireEvent.press(screen.getByRole('button', { name: 'Work out again' }));
    expect(value.savePlan).toHaveBeenCalledTimes(1);
    finish(true);
    expect(await screen.findByText('Planning: Medium')).toBeTruthy();
  });

  it('says so when adding to the calendar throws', async () => {
    renderPlanner(planDoc({ groups: [ballet(null, [tue])], placements: placed('b1') }), {
      addToCalendar: jest.fn(async () => {
        throw new Error('offline');
      }),
    });
    fireEvent.press(await screen.findByRole('button', { name: 'Add to calendar' }));
    fireEvent.press(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText(CALENDAR_FAILED)).toBeTruthy();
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

describe('Planner drag and drop', () => {
  /** Lifts an item and drops it, as the gesture would. */
  const drop = (dragged: Dragged, target: DropTarget) =>
    act(() => {
      mockDrag.current?.lift(dragged, 'Ballet (Mia)', 'source:any', 0, 0);
      mockDrag.current?.onDrop(target);
    });

  it('places a tray session dropped on the grid', async () => {
    const value = renderPlanner(planDoc({ groups: [ballet(1, [tue, thu])] }));
    await screen.findByRole('button', { name: /^Still to place/ });
    drop({ from: 'tray', sessionId: 'b2' }, { kind: 'grid' });
    await waitFor(() => expect(value.savePlan).toHaveBeenCalledTimes(1));
    expect(saved(value).placements.map(p => p.sessionId)).toEqual(['b2']);
  });

  it('replaces the block a tray session is dropped on', async () => {
    const value = renderPlanner(planDoc({ groups: [ballet(1, [tue, thu])], placements: placed('b1') }));
    await screen.findByRole('button', { name: /^Still to place/ });
    drop({ from: 'tray', sessionId: 'b2' }, { kind: 'block', placementId: 'p-b1' });
    await waitFor(() => expect(value.savePlan).toHaveBeenCalledTimes(1));
    expect(saved(value).placements.map(p => p.sessionId)).toEqual(['b2']);
  });

  it('puts a block dropped on another block in its place, at its own day and time', async () => {
    const value = renderPlanner(planDoc({ groups: [ballet(2, [tue, thu, wed])], placements: placed('b1', 'b2') }));
    await screen.findByRole('button', { name: /^Still to place/ });
    drop({ from: 'grid', placementId: 'p-b1' }, { kind: 'block', placementId: 'p-b2' });
    await waitFor(() => expect(value.savePlan).toHaveBeenCalledTimes(1));
    const doc = saved(value);
    expect(doc.placements.map(p => p.sessionId)).toEqual(['b1']);
    expect(sessionById(doc).get('b1')?.session).toEqual(tue);
  });

  it('sends a block dropped on the tray back to it', async () => {
    const value = renderPlanner(planDoc({ groups: [ballet(1, [tue, thu])], placements: placed('b1') }));
    await screen.findByRole('button', { name: /^Still to place/ });
    drop({ from: 'grid', placementId: 'p-b1' }, { kind: 'tray' });
    await waitFor(() => expect(value.savePlan).toHaveBeenCalledTimes(1));
    expect(saved(value).placements).toEqual([]);
    expect(await screen.findByRole('button', { name: 'Still to place, 2 not placed' })).toBeTruthy();
  });

  it('saves nothing when a block snaps back', async () => {
    const value = renderPlanner(planDoc({ groups: [ballet(1, [tue, thu])], placements: placed('b1') }));
    await screen.findByRole('button', { name: /^Still to place/ });
    drop({ from: 'grid', placementId: 'p-b1' }, { kind: 'grid' });
    drop({ from: 'grid', placementId: 'p-b1' }, { kind: 'block', placementId: 'p-b1' });
    expect(value.savePlan).not.toHaveBeenCalled();
  });
});

describe('Planner sheets', () => {
  afterEach(() => {
    mockInsets.bottom = 0;
  });

  it('closes the sheet a save came from', async () => {
    const value = renderPlanner(planDoc({ groups: [ballet(1, [tue, thu])], placements: placed('b1') }));
    fireEvent.press(await screen.findByLabelText('Ballet, Mia, Tuesday 4:00 pm to 5:00 pm, Studio One, has other times'));
    fireEvent.press(screen.getByRole('button', { name: 'Remove from planner' }));
    await waitFor(() => expect(value.savePlan).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove from planner' })).toBeNull());
  });

  it('keeps a sheet opened while a save was running', async () => {
    let finish: (ok: boolean) => void = () => undefined;
    renderPlanner(planDoc({ groups: [ballet(1, [tue, thu])], placements: placed('b1') }), {
      savePlan: jest.fn(() => new Promise<boolean>(resolve => (finish = resolve))),
    });
    fireEvent.press(await screen.findByLabelText('Ballet, Mia, Tuesday 4:00 pm to 5:00 pm, Studio One, has other times'));
    fireEvent.press(screen.getByRole('button', { name: 'Remove from planner' }));
    fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await openTray();
    fireEvent.press(screen.getByLabelText('Ballet, Mia, Thursday 5:00 pm to 6:00 pm, Studio One'));
    expect(screen.getByRole('button', { name: 'Add to planner' })).toBeTruthy();
    await act(async () => finish(true));
    expect(await screen.findByRole('button', { name: 'Still to place, 2 not placed' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add to planner' })).toBeTruthy();
  });

  it('keeps the tray and sheets clear of the home indicator', async () => {
    mockInsets.bottom = 34;
    renderPlanner(planDoc({ groups: [ballet(1, [tue, thu])], placements: placed('b1') }));
    expect(await screen.findByTestId('planner-dock')).toHaveStyle({ paddingBottom: 34 });
    fireEvent.press(screen.getByLabelText('Ballet, Mia, Tuesday 4:00 pm to 5:00 pm, Studio One, has other times'));
    expect(screen.getByTestId('sheet')).toHaveStyle({ paddingBottom: 50 });
  });
});
