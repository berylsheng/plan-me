import React, { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { formatClock } from '@/lib/dates';
import type { Child, Group, Session } from '@/lib/term/types';

import { WEEKDAYS } from './SessionRow';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Eight child colours, indexed by child.colour % 8, toned for each colour scheme. */
const PALETTE = {
  light: ['#cfe2ff', '#d1e7dd', '#fff3cd', '#f8d7da', '#e2d9f3', '#ffe5d0', '#d2f4ea', '#e9ecef'],
  dark: ['#1f3a5f', '#1e4d36', '#5c4a12', '#5a2430', '#3d2f5c', '#5e3a1a', '#174a42', '#3a3f44'],
};

const CLASH_RED = '#dc3545';

/** 'Tue 4:00 pm – 5:00 pm · Studio One' */
export const sessionTime = (s: Session): string =>
  `${WEEKDAYS[s.weekday - 1].label} ${formatClock(s.start)} – ${formatClock(s.end)}${s.location ? ` · ${s.location}` : ''}`;

/** 'Ballet, Mia, Tuesday 4:00 pm to 5:00 pm, Studio One', for screen readers. */
export const spokenSession = (group: Group, child: Child, s: Session): string =>
  [group.name, child.name, `${DAY_NAMES[s.weekday - 1]} ${formatClock(s.start)} to ${formatClock(s.end)}`, s.location]
    .filter(Boolean)
    .join(', ');

/** A placed session as the grid shows it. */
export type GridBlock = {
  placementId: string;
  session: Session;
  group: Group;
  child: Child;
  /** Group names of the sessions this one clashes with. */
  clashWith: string[];
  /** Group names of the sessions this one leaves a short gap with. */
  gapWith: string[];
  /** The group has sessions not on the planner. */
  hasOthers: boolean;
};

const list = (names: string[]) => [...new Set(names)].join(' and ');

function spokenBlock(b: GridBlock): string {
  return [
    spokenSession(b.group, b.child, b.session),
    b.clashWith.length > 0 ? `clashes with ${list(b.clashWith)}` : null,
    b.gapWith.length > 0 ? `short gap with ${list(b.gapWith)}` : null,
    b.hasOthers ? 'has other times' : null,
  ]
    .filter(Boolean)
    .join(', ');
}

type Props = Omit<PressableProps, 'style' | 'children' | 'onPress'> & {
  block: GridBlock;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  /** Extra content drawn inside the block, such as a drag handle. */
  children?: ReactNode;
};

/** One placed session: activity, child initial, location, in the child's colour; red with "Clash" when it clashes. */
export function Block({ block, onPress, style, children, ...rest }: Props) {
  const scheme = useColorScheme() ?? 'light';
  const text = Colors[scheme].text;
  const clash = block.clashWith.length > 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spokenBlock(block)}
      onPress={onPress}
      {...rest}
      style={[
        styles.block,
        { backgroundColor: PALETTE[scheme][block.child.colour % PALETTE[scheme].length] },
        clash && styles.clash,
        style,
      ]}
    >
      <View style={styles.top}>
        <Text style={[styles.activity, { color: text }]} numberOfLines={1}>
          {block.group.name}
        </Text>
        <Text style={[styles.initial, { color: text }]}>{block.child.name.slice(0, 1).toUpperCase()}</Text>
        {block.hasOthers ? <Text style={[styles.initial, { color: text }]}>⇄</Text> : null}
        {clash ? <Text style={styles.clashLabel}>Clash</Text> : null}
      </View>
      {block.session.location ? (
        <Text style={[styles.location, { color: text }]} numberOfLines={1}>
          {block.session.location}
        </Text>
      ) : null}
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  block: { borderRadius: 6, padding: 4, borderWidth: 1, borderColor: 'transparent', overflow: 'hidden' },
  clash: { borderColor: CLASH_RED, borderWidth: 2 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  activity: { flexShrink: 1, fontSize: 13, fontWeight: '700' },
  initial: { fontSize: 12, fontWeight: '700' },
  location: { fontSize: 11 },
  clashLabel: { fontSize: 11, fontWeight: '700', color: CLASH_RED },
});
