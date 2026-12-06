import { render } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { makeMutable } from 'react-native-reanimated';

import { Draggable, liftTestId, panTestId } from '../DragLayer';
import type { DragDrop } from '../useDragDrop';

/** A drag and drop whose actions are spies, with real shared values. */
function fakeDrag(): DragDrop {
  return {
    lifted: null,
    enabled: true,
    x: makeMutable(0),
    y: makeMutable(0),
    dx: makeMutable(0),
    dy: makeMutable(0),
    active: makeMutable(false),
    ref: () => () => undefined,
    lift: jest.fn(),
    release: jest.fn(async () => undefined),
    cancel: jest.fn(),
    onDrop: jest.fn(),
  };
}

const renderBlock = (drag: DragDrop) =>
  render(
    <Draggable drag={drag} from="grid" id="p-b1" label="Ballet (Mia)">
      <Text>Ballet</Text>
    </Draggable>,
  );

/** scheduleOnRN calls back on a microtask under Jest. */
const flush = () => new Promise(resolve => setImmediate(resolve));

const longPress = () => getByGestureTestId(liftTestId('grid', 'p-b1'));
const pan = () => getByGestureTestId(panTestId('grid', 'p-b1'));

// fireGestureHandler plays one handler's whole gesture per call and always passes through ACTIVE, so
// each call below is one handler from touch down to its end, in the order the handlers end on a device.
describe('Draggable', () => {
  it('lifts on the long press and drops where the pan ends, after the long press cancels on the move', async () => {
    const drag = fakeDrag();
    renderBlock(drag);
    fireGestureHandler(longPress(), [
      { state: State.BEGAN, absoluteX: 10, absoluteY: 20 },
      { state: State.ACTIVE, absoluteX: 10, absoluteY: 20 },
      { state: State.CANCELLED, absoluteX: 30, absoluteY: 60 },
    ]);
    await flush();
    expect(drag.lift).toHaveBeenCalledWith({ from: 'grid', placementId: 'p-b1' }, 'Ballet (Mia)', 'block:p-b1', 10, 20);
    expect(drag.active.value).toBe(true);
    expect(drag.cancel).not.toHaveBeenCalled();

    fireGestureHandler(pan(), [
      { state: State.BEGAN, absoluteX: 10, absoluteY: 20 },
      { state: State.ACTIVE, absoluteX: 30, absoluteY: 60 },
      { state: State.ACTIVE, absoluteX: 120, absoluteY: 300 },
      { state: State.END, absoluteX: 120, absoluteY: 300 },
    ]);
    await flush();
    expect(drag.release).toHaveBeenCalledTimes(1);
    expect(drag.release).toHaveBeenCalledWith(120, 300);
    expect(drag.cancel).not.toHaveBeenCalled();
    expect(drag.active.value).toBe(false);
  });

  it('does nothing for a pan that was never lifted, as when the long press fails on an early move', async () => {
    const drag = fakeDrag();
    renderBlock(drag);
    fireGestureHandler(pan(), [
      { state: State.BEGAN, absoluteX: 10, absoluteY: 20 },
      { state: State.ACTIVE, absoluteX: 40, absoluteY: 20 },
      { state: State.END, absoluteX: 40, absoluteY: 20 },
    ]);
    await flush();
    expect(drag.lift).not.toHaveBeenCalled();
    expect(drag.release).not.toHaveBeenCalled();
    expect(drag.cancel).not.toHaveBeenCalled();
  });

  it('drops where it was lifted when released without moving, once', async () => {
    const drag = fakeDrag();
    renderBlock(drag);
    fireGestureHandler(longPress(), [
      { state: State.BEGAN, absoluteX: 10, absoluteY: 20 },
      { state: State.ACTIVE, absoluteX: 10, absoluteY: 20 },
      { state: State.END, absoluteX: 10, absoluteY: 20 },
    ]);
    fireGestureHandler(pan(), [
      { state: State.BEGAN, absoluteX: 10, absoluteY: 20 },
      { state: State.FAILED, absoluteX: 10, absoluteY: 20 },
    ]);
    await flush();
    expect(drag.release).toHaveBeenCalledTimes(1);
    expect(drag.release).toHaveBeenCalledWith(10, 20);
    expect(drag.cancel).not.toHaveBeenCalled();
  });

  it('puts the item back when the system cancels the drag', async () => {
    const drag = fakeDrag();
    renderBlock(drag);
    fireGestureHandler(longPress(), [
      { state: State.BEGAN, absoluteX: 10, absoluteY: 20 },
      { state: State.ACTIVE, absoluteX: 10, absoluteY: 20 },
      { state: State.CANCELLED, absoluteX: 10, absoluteY: 20 },
    ]);
    fireGestureHandler(pan(), [
      { state: State.BEGAN, absoluteX: 10, absoluteY: 20 },
      { state: State.ACTIVE, absoluteX: 50, absoluteY: 60 },
      { state: State.CANCELLED, absoluteX: 50, absoluteY: 60 },
    ]);
    await flush();
    expect(drag.cancel).toHaveBeenCalledTimes(1);
    expect(drag.release).not.toHaveBeenCalled();
  });

  it('cannot be lifted while a save runs', async () => {
    const drag = { ...fakeDrag(), enabled: false };
    renderBlock(drag);
    fireGestureHandler(longPress(), [
      { state: State.BEGAN, absoluteX: 10, absoluteY: 20 },
      { state: State.ACTIVE, absoluteX: 10, absoluteY: 20 },
      { state: State.END, absoluteX: 10, absoluteY: 20 },
    ]);
    await flush();
    expect(drag.lift).not.toHaveBeenCalled();
    expect(drag.release).not.toHaveBeenCalled();
  });
});
