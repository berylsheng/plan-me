import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector, State } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { BLUE } from '@/components/auth/styles';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

import type { DragDrop, ZoneKey } from './useDragDrop';

/** How long a press has to be held to lift an item. */
const LIFT_MS = 300;

type DraggableProps = {
  drag: DragDrop;
  /** A tray session (id is its session id) or a grid block (id is its placement id). */
  from: 'tray' | 'grid';
  id: string;
  /** What the lifted ghost shows, such as 'Ballet (Mia)'. */
  label: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/** The test ids of an item's long press and pan, for `getByGestureTestId`. */
export const liftTestId = (from: 'tray' | 'grid', id: string) => `lift:${from}:${id}`;
export const panTestId = (from: 'tray' | 'grid', id: string) => `pan:${from}:${id}`;

/**
 * Makes its child liftable with a long press. Taps still reach the child: the long press only takes
 * the touch once it has activated, and moving before then fails it, so scrolling still works.
 * A grid block also registers as a drop zone.
 *
 * The long press only lifts. Once the finger moves, the native long press cancels itself (it allows
 * about 10 pt of movement), so the pan, which takes over the touch after the lift, owns the drop.
 * Whichever of the two ends a lifted drag first clears `active`, so a drag ends once.
 */
export function Draggable({ drag, from, id, label, style, children }: DraggableProps) {
  const { lift, release, cancel, active, x, y, ref, enabled } = drag;
  const key: ZoneKey = from === 'grid' ? `block:${id}` : `source:${id}`;

  const gesture = useMemo(() => {
    const begin = (atX: number, atY: number) =>
      lift(from === 'tray' ? { from: 'tray', sessionId: id } : { from: 'grid', placementId: id }, label, key, atX, atY);
    const finish = (drop: boolean) => {
      'worklet';
      if (!active.value) return;
      active.value = false;
      if (drop) scheduleOnRN(release, x.value, y.value);
      else scheduleOnRN(cancel);
    };
    const longPress = Gesture.LongPress()
      .minDuration(LIFT_MS)
      .shouldCancelWhenOutside(false)
      .enabled(enabled)
      .withTestId(liftTestId(from, id))
      .onStart(e => {
        active.value = true;
        x.value = e.absoluteX;
        y.value = e.absoluteY;
        scheduleOnRN(begin, e.absoluteX, e.absoluteY);
      })
      .onEnd((_e, success) => {
        // Released while still held in place: drop where it was lifted. A cancel here is the finger
        // moving, which the pan handles.
        if (success) finish(true);
      });
    const pan = Gesture.Pan()
      .manualActivation(true)
      .enabled(enabled)
      .withTestId(panTestId(from, id))
      .onTouchesMove((_e, manager) => {
        if (active.value) manager.activate();
      })
      .onUpdate(e => {
        x.value = e.absoluteX;
        y.value = e.absoluteY;
      })
      .onFinalize(e => {
        // END after moving, or FAILED when released without moving: both drop at the last point.
        // CANCELLED (the system took the touch) puts the item back.
        finish(e.state !== State.CANCELLED);
      });
    return Gesture.Simultaneous(longPress, pan);
  }, [lift, release, cancel, active, x, y, enabled, from, id, label, key]);

  const lifted = drag.lifted?.dragged;
  const liftedId = lifted && (lifted.from === 'tray' ? lifted.sessionId : lifted.placementId);
  const isLifted = lifted?.from === from && liftedId === id;

  return (
    <GestureDetector gesture={gesture}>
      <View ref={ref(key)} collapsable={false} style={[style, isLifted && styles.source]}>
        {children}
      </View>
    </GestureDetector>
  );
}

/** The lifted item, following the finger above everything else on the planner. */
export function DragGhost({ drag }: { drag: DragDrop }) {
  const colours = Colors[useColorScheme() ?? 'light'];
  const { x, y, dx, dy } = drag;
  const follow = useAnimatedStyle(() => ({ transform: [{ translateX: x.value + dx.value }, { translateY: y.value + dy.value }] }));
  const size = drag.lifted?.size;
  if (!drag.lifted || !size) return null;
  return (
    <Animated.View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[styles.ghost, { width: size.width, height: size.height, backgroundColor: colours.background }, follow]}
    >
      <Text style={[styles.label, { color: colours.text }]} numberOfLines={1}>
        {drag.lifted.label}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  source: { opacity: 0.4 },
  ghost: {
    position: 'absolute',
    left: 0,
    top: 0,
    zIndex: 10,
    elevation: 10,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: BLUE,
    padding: 4,
    opacity: 0.9,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  label: { fontSize: 13, fontWeight: '700' },
});
