import { act, renderHook } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { emptyDoc, sessionById } from '@/lib/term/doc';
import type { Child, Group, Session, TermPlanDoc } from '@/lib/term/types';

import { dropResult, dropTargetAt, useDragDrop, type Rect, type Zones } from '../useDragDrop';

const mia: Child = { id: 'mia', name: 'Mia', tag: 'MIA', colour: 0 };
const session = (id: string, weekday: Session['weekday'], start: string, end: string): Session => ({ id, weekday, start, end });
const tue = session('b1', 2, '16:00', '17:00');
const thu = session('b2', 4, '17:00', '18:00');
const wed = session('b3', 3, '15:00', '16:00');
const ballet: Group = { id: 'ballet', childId: 'mia', name: 'Ballet', priority: 'high', pick: null, sessions: [tue, thu, wed] };

const docWith = (...sessionIds: string[]): TermPlanDoc => ({
  ...emptyDoc(2027, 2),
  children: [mia],
  groups: [ballet],
  placements: sessionIds.map(sessionId => ({ id: `p-${sessionId}`, sessionId })),
});

const placedSessions = (doc: TermPlanDoc) => doc.placements.map(p => p.sessionId);

describe('dropResult', () => {
  it('places a tray session dropped on the grid', () => {
    const next = dropResult(docWith(), { from: 'tray', sessionId: 'b2' }, { kind: 'grid' }, 'new');
    expect(next.placements).toEqual([{ id: 'new', sessionId: 'b2' }]);
  });

  it('replaces a block with a tray session dropped on it', () => {
    const next = dropResult(docWith('b1'), { from: 'tray', sessionId: 'b2' }, { kind: 'block', placementId: 'p-b1' }, 'new');
    expect(next.placements).toEqual([{ id: 'new', sessionId: 'b2' }]);
  });

  it('unplaces a block dropped on the tray', () => {
    const next = dropResult(docWith('b1', 'b2'), { from: 'grid', placementId: 'p-b1' }, { kind: 'tray' }, 'new');
    expect(placedSessions(next)).toEqual(['b2']);
  });

  it('removes a block dropped on another block and puts its session in that block’s place', () => {
    const next = dropResult(docWith('b1', 'b2'), { from: 'grid', placementId: 'p-b1' }, { kind: 'block', placementId: 'p-b2' }, 'new');
    expect(next.placements).toEqual([{ id: 'new', sessionId: 'b1' }]);
  });

  it('changes nothing when a block is dropped on the grid with no block under it', () => {
    const doc = docWith('b1');
    expect(dropResult(doc, { from: 'grid', placementId: 'p-b1' }, { kind: 'grid' }, 'new')).toBe(doc);
  });

  it('changes nothing when a block is dropped on itself', () => {
    const doc = docWith('b1');
    expect(dropResult(doc, { from: 'grid', placementId: 'p-b1' }, { kind: 'block', placementId: 'p-b1' }, 'new')).toBe(doc);
  });

  it('changes nothing when a block is dropped on a block of the same session', () => {
    const doc: TermPlanDoc = { ...docWith(), placements: [{ id: 'x', sessionId: 'b1' }, { id: 'y', sessionId: 'b1' }] };
    expect(dropResult(doc, { from: 'grid', placementId: 'x' }, { kind: 'block', placementId: 'y' }, 'new')).toBe(doc);
  });

  it('changes nothing when a tray session that is already placed is dropped on a block', () => {
    const doc = docWith('b1', 'b2');
    expect(dropResult(doc, { from: 'tray', sessionId: 'b2' }, { kind: 'block', placementId: 'p-b1' }, 'new')).toBe(doc);
  });

  it('changes nothing when a tray session that is already placed is dropped on the grid', () => {
    const doc = docWith('b2');
    expect(dropResult(doc, { from: 'tray', sessionId: 'b2' }, { kind: 'grid' }, 'new')).toBe(doc);
  });

  it('changes nothing when a tray session is dropped back on the tray', () => {
    const doc = docWith();
    expect(dropResult(doc, { from: 'tray', sessionId: 'b2' }, { kind: 'tray' }, 'new')).toBe(doc);
  });

  it('changes nothing when the dragged block or the target block is no longer on the planner', () => {
    const doc = docWith('b1');
    expect(dropResult(doc, { from: 'grid', placementId: 'gone' }, { kind: 'tray' }, 'new')).toBe(doc);
    expect(dropResult(doc, { from: 'grid', placementId: 'gone' }, { kind: 'block', placementId: 'p-b1' }, 'new')).toBe(doc);
    expect(dropResult(doc, { from: 'grid', placementId: 'p-b1' }, { kind: 'block', placementId: 'gone' }, 'new')).toBe(doc);
    expect(dropResult(doc, { from: 'tray', sessionId: 'b2' }, { kind: 'block', placementId: 'gone' }, 'new')).toBe(doc);
  });

  it('never changes a session’s day or time', () => {
    const start = docWith('b1', 'b2');
    const drops = [
      dropResult(docWith(), { from: 'tray', sessionId: 'b3' }, { kind: 'grid' }, 'n1'),
      dropResult(start, { from: 'tray', sessionId: 'b3' }, { kind: 'block', placementId: 'p-b1' }, 'n2'),
      dropResult(start, { from: 'grid', placementId: 'p-b1' }, { kind: 'block', placementId: 'p-b2' }, 'n3'),
      dropResult(start, { from: 'grid', placementId: 'p-b1' }, { kind: 'tray' }, 'n4'),
    ];
    for (const doc of drops) {
      expect(doc.groups).toEqual(start.groups);
      const sessions = sessionById(doc);
      expect([tue, thu, wed].map(s => sessions.get(s.id)?.session)).toEqual([tue, thu, wed]);
    }
  });
});

const rect = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });

describe('dropTargetAt', () => {
  // Screen 400 wide: grid at y 100–500 (scrolled partly under the tray), tray at y 400–600.
  const zones: Zones = {
    viewport: rect(0, 0, 400, 400),
    grid: rect(0, 100, 400, 400),
    tray: rect(0, 400, 400, 200),
    blocks: new Map([
      ['p-b1', rect(60, 150, 100, 60)],
      ['p-b2', rect(60, 420, 100, 60)],
      ['p-off', rect(500, 150, 100, 60)],
    ]),
  };

  it('finds the block under the point', () => {
    expect(dropTargetAt(zones, 100, 170)).toEqual({ kind: 'block', placementId: 'p-b1' });
  });

  it('finds the grid where there is no block', () => {
    expect(dropTargetAt(zones, 300, 300)).toEqual({ kind: 'grid' });
  });

  it('finds the tray, even over a block scrolled under it', () => {
    expect(dropTargetAt(zones, 100, 450)).toEqual({ kind: 'tray' });
  });

  it('treats a point off the grid as the tray', () => {
    expect(dropTargetAt(zones, 100, 50)).toEqual({ kind: 'tray' });
  });

  it('finds nothing when the zones were not measured', () => {
    expect(dropTargetAt({ blocks: new Map() }, 100, 170)).toBeNull();
  });
});

/** A view stand-in whose measureInWindow reports this rect. */
const viewAt = (r: Rect) => ({
  measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) =>
    callback(r.x, r.y, r.width, r.height),
});

describe('useDragDrop', () => {
  const setup = (doc: TermPlanDoc) => {
    const onChange = jest.fn();
    const hook = renderHook(({ d }) => useDragDrop(d, onChange), { initialProps: { d: doc } });
    const drag = () => hook.result.current;
    act(() => {
      drag().ref('root')(viewAt(rect(0, 0, 400, 600)));
      drag().ref('viewport')(viewAt(rect(0, 0, 400, 400)));
      drag().ref('grid')(viewAt(rect(0, 100, 400, 300)));
      drag().ref('tray')(viewAt(rect(0, 400, 400, 200)));
      drag().ref('block:p-b1')(viewAt(rect(60, 150, 100, 60)));
      drag().ref('source:b2')(viewAt(rect(20, 450, 200, 30)));
    });
    return { onChange, drag };
  };

  it('drops a lifted tray session on the target it is given', () => {
    const { onChange, drag } = setup(docWith());
    act(() => drag().lift({ from: 'tray', sessionId: 'b2' }, 'Ballet (Mia)', 'source:b2', 30, 460));
    expect(drag().lifted?.dragged).toEqual({ from: 'tray', sessionId: 'b2' });
    act(() => drag().onDrop({ kind: 'grid' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(placedSessions(onChange.mock.calls[0][0])).toEqual(['b2']);
    expect(drag().lifted).toBeNull();
  });

  it('measures the zones on release and drops on the block under the finger', async () => {
    const { onChange, drag } = setup(docWith('b1'));
    act(() => drag().lift({ from: 'tray', sessionId: 'b2' }, 'Ballet (Mia)', 'source:b2', 30, 460));
    await act(() => drag().release(100, 170));
    expect(placedSessions(onChange.mock.calls[0][0])).toEqual(['b2']);
  });

  it('sizes the ghost like the lifted item, relative to the root', async () => {
    const { drag } = setup(docWith());
    await act(async () => drag().lift({ from: 'tray', sessionId: 'b2' }, 'Ballet (Mia)', 'source:b2', 30, 460));
    expect(drag().lifted?.size).toEqual({ width: 200, height: 30 });
    expect(drag().dx.value).toBe(-10);
    expect(drag().dy.value).toBe(-10);
  });

  it('does nothing when the drop changes nothing, nothing is lifted, or the drag is cancelled', () => {
    const { onChange, drag } = setup(docWith('b1'));
    act(() => drag().onDrop({ kind: 'grid' }));
    act(() => drag().lift({ from: 'grid', placementId: 'p-b1' }, 'Ballet (Mia)', 'block:p-b1', 100, 170));
    act(() => drag().onDrop({ kind: 'grid' }));
    act(() => drag().lift({ from: 'grid', placementId: 'p-b1' }, 'Ballet (Mia)', 'block:p-b1', 100, 170));
    act(() => drag().cancel());
    act(() => drag().onDrop({ kind: 'tray' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(drag().lifted).toBeNull();
  });

  it('does not lift, or buzz, while a save runs', () => {
    const haptic = jest.spyOn(Haptics, 'impactAsync');
    const onChange = jest.fn();
    const { result } = renderHook(() => useDragDrop(docWith(), onChange, true));
    expect(result.current.enabled).toBe(false);
    act(() => result.current.lift({ from: 'tray', sessionId: 'b2' }, 'Ballet (Mia)', 'source:b2', 30, 460));
    act(() => result.current.onDrop({ kind: 'grid' }));
    expect(result.current.lifted).toBeNull();
    expect(haptic).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    haptic.mockRestore();
  });

  it('buzzes when an item is lifted', () => {
    const haptic = jest.spyOn(Haptics, 'impactAsync');
    const { result } = renderHook(() => useDragDrop(docWith(), jest.fn()));
    act(() => result.current.lift({ from: 'tray', sessionId: 'b2' }, 'Ballet (Mia)', 'source:b2', 30, 460));
    expect(haptic).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Medium);
    haptic.mockRestore();
  });
});
