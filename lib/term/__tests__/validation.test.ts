import { emptyDoc } from '../doc';
import type { Child, Group, TermPlanDoc } from '../types';
import { childProblems, datesProblem, groupProblems } from '../validation';

const mia: Child = { id: 'c1', name: 'Mia', tag: 'MIA', colour: 0 };
const doc: TermPlanDoc = { ...emptyDoc(2027, 2), children: [mia, { id: 'c2', name: 'Leo', tag: 'LEO', colour: 1 }] };

const group = (over: Partial<Group> = {}): Group => ({
  id: 'g1',
  childId: 'c1',
  name: 'Ballet',
  priority: 'medium',
  pick: null,
  sessions: [
    { id: 's1', weekday: 2, start: '16:00', end: '17:00' },
    { id: 's2', weekday: 4, start: '16:00', end: '17:00' },
    { id: 's3', weekday: 5, start: '16:00', end: '17:00' },
  ],
  ...over,
});

describe('childProblems', () => {
  it('a valid child has no problems', () => {
    expect(childProblems(mia, doc, ['AZ'])).toEqual({});
  });

  it('a blank name', () => {
    expect(childProblems({ ...mia, name: '  ' }, doc, []).name).toBe('Enter a name.');
  });

  it('a name over 40 characters', () => {
    expect(childProblems({ ...mia, name: 'a'.repeat(41) }, doc, []).name).toBe('Use 40 characters or fewer.');
    expect(childProblems({ ...mia, name: 'a'.repeat(40) }, doc, []).name).toBeUndefined();
  });

  it('a tag used by another child', () => {
    expect(childProblems({ ...mia, tag: 'leo' }, doc, []).tag).toBe('Another child or family member already uses @LEO.');
  });

  it('a tag used by a family member', () => {
    expect(childProblems({ ...mia, tag: '@az' }, doc, ['AZ']).tag).toBe('Another child or family member already uses @AZ.');
  });

  it('a child keeps its own tag when edited', () => {
    expect(childProblems({ ...mia, name: 'Amelia' }, doc, []).tag).toBeUndefined();
  });

  it('a tag that breaks the tag rule', () => {
    expect(childProblems({ ...mia, tag: 'M1' }, doc, []).tag).toBe('A tag is 2 to 4 letters, like AZ.');
  });
});

describe('groupProblems', () => {
  it('a valid group has no problems', () => {
    expect(groupProblems(group({ pick: 2 }))).toEqual({ bySession: {} });
  });

  it('a blank name', () => {
    expect(groupProblems(group({ name: '' })).name).toBe('Enter a name.');
  });

  it('a name over 60 characters', () => {
    expect(groupProblems(group({ name: 'a'.repeat(61) })).name).toBe('Use 60 characters or fewer.');
  });

  it('a pick out of range', () => {
    expect(groupProblems(group({ pick: 3 })).pick).toBe('Pick from 1 to 2.');
    expect(groupProblems(group({ pick: 0 })).pick).toBe('Pick from 1 to 2.');
  });

  it('no sessions', () => {
    expect(groupProblems(group({ sessions: [] })).sessions).toBe('Add at least one session.');
  });

  it('end not after start', () => {
    const g = group({ sessions: [{ id: 's1', weekday: 2, start: '16:00', end: '16:00' }] });
    expect(groupProblems(g).bySession).toEqual({ s1: 'End must be after start.' });
  });

  it('duplicate sessions', () => {
    const g = group({
      sessions: [
        { id: 's1', weekday: 2, start: '16:00', end: '17:00', location: 'Hall' },
        { id: 's2', weekday: 2, start: '16:00', end: '17:00', location: ' Hall ' },
      ],
    });
    expect(groupProblems(g).bySession).toEqual({ s2: 'This session is already in the group.' });
  });

  it('a location over 60 characters', () => {
    const g = group({ sessions: [{ id: 's1', weekday: 2, start: '16:00', end: '17:00', location: 'a'.repeat(61) }] });
    expect(groupProblems(g).bySession).toEqual({ s1: 'Use 60 characters or fewer.' });
  });
});

describe('datesProblem', () => {
  it('valid dates have no problem', () => {
    expect(datesProblem('2027-04-27', '2027-07-02')).toBeNull();
  });

  it('start after end is a problem', () => {
    expect(datesProblem('2027-05-01', '2027-04-01')).toBe('The term must start before it ends.');
  });

  it('a missing date', () => {
    expect(datesProblem('', '2027-07-02')).toBe('Enter a date.');
  });

  it('a date that is not real', () => {
    expect(datesProblem('2027-02-30', '2027-07-02')).toBe('Enter a date.');
  });
});
