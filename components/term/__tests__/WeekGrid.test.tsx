import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { emptyDoc } from '@/lib/term/doc';
import type { Child, Group, Session, TermPlanDoc } from '@/lib/term/types';

import { WeekGrid } from '../WeekGrid';

const mia: Child = { id: 'mia', name: 'Mia', tag: 'MIA', colour: 0 };

const session = (id: string, weekday: Session['weekday'], start: string, end: string, location?: string): Session => ({
  id,
  weekday,
  start,
  end,
  location,
});

const group = (id: string, name: string, sessions: Session[], pick: number | null = null): Group => ({
  id,
  childId: 'mia',
  name,
  priority: 'high',
  pick,
  sessions,
});

const docWith = (groups: Group[], placed: string[]): TermPlanDoc => ({
  ...emptyDoc(2027, 2),
  started: true,
  children: [mia],
  groups,
  placements: placed.map(sessionId => ({ id: `p-${sessionId}`, sessionId })),
});

describe('WeekGrid', () => {
  it('gives a column only to weekdays with a session, Mon to Sun in order', () => {
    const doc = docWith(
      [
        group('g1', 'Ballet', [session('b1', 4, '17:00', '18:00'), session('b2', 2, '16:00', '17:00')], 1),
        group('g2', 'Art', [session('a1', 6, '09:00', '10:00')]),
      ],
      ['b2'],
    );
    render(<WeekGrid doc={doc} onBlockPress={jest.fn()} />);
    const days = screen.getAllByRole('header').map(h => h.props.children);
    expect(days).toEqual(['Tue', 'Thu', 'Sat']);
  });

  it('marks two clashing blocks with "Clash" and reads the clash out', () => {
    const doc = docWith(
      [
        group('g1', 'Ballet', [session('b1', 2, '16:00', '17:00', 'Studio One')]),
        group('g2', 'Swimming', [session('s1', 2, '16:30', '17:30', 'Pool')]),
      ],
      ['b1', 's1'],
    );
    render(<WeekGrid doc={doc} onBlockPress={jest.fn()} />);
    expect(screen.getAllByText('Clash')).toHaveLength(2);
    expect(
      screen.getByLabelText('Ballet, Mia, Tuesday 4:00 pm to 5:00 pm, Studio One, clashes with Swimming'),
    ).toBeTruthy();
  });

  it('shows ⚠ for a 20-minute gap between places', () => {
    const doc = docWith(
      [
        group('g1', 'Swimming', [session('s1', 2, '16:00', '17:00', 'Pool')]),
        group('g2', 'Piano', [session('p1', 2, '17:20', '18:00', 'Hall')]),
      ],
      ['s1', 'p1'],
    );
    render(<WeekGrid doc={doc} onBlockPress={jest.fn()} />);
    expect(screen.getByText('⚠')).toBeTruthy();
    expect(screen.queryByText('Clash')).toBeNull();
  });

  it('shows ⇄ on a pick group block that has other times', () => {
    const doc = docWith(
      [group('g1', 'Ballet', [session('b1', 2, '16:00', '17:00'), session('b2', 4, '17:00', '18:00')], 1)],
      ['b1'],
    );
    render(<WeekGrid doc={doc} onBlockPress={jest.fn()} />);
    expect(screen.getByText('⇄')).toBeTruthy();
    expect(screen.getByLabelText('Ballet, Mia, Tuesday 4:00 pm to 5:00 pm, has other times')).toBeTruthy();
  });

  it('reports the pressed block', () => {
    const doc = docWith([group('g1', 'Ballet', [session('b1', 2, '16:00', '17:00')])], ['b1']);
    const onBlockPress = jest.fn();
    render(<WeekGrid doc={doc} onBlockPress={onBlockPress} />);
    fireEvent.press(screen.getByLabelText('Ballet, Mia, Tuesday 4:00 pm to 5:00 pm'));
    expect(onBlockPress).toHaveBeenCalledWith('p-b1');
  });
});
