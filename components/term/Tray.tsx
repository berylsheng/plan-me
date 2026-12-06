import React, { useState, type ReactElement, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { BLUE } from '@/components/auth/styles';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { placedSessionIds } from '@/lib/term/doc';
import type { Child, Group, Session, TermPlanDoc } from '@/lib/term/types';

import { sessionTime, spokenSession } from './Block';

/** 'Ballet (Mia): pick 1 more of 3', 'Art (Jack): 1 session to add', or just 'Ballet (Mia)' when it isn't short. */
function groupLine(group: Group, child: Child, placedCount: number): string {
  const name = `${group.name} (${child.name})`;
  const total = group.sessions.length;
  if (group.pick !== null) {
    const missing = Math.min(group.pick, total) - placedCount;
    return missing > 0 ? `${name}: pick ${missing} more of ${total}` : name;
  }
  const missing = total - placedCount;
  return missing > 0 ? `${name}: ${missing} ${missing === 1 ? 'session' : 'sessions'} to add` : name;
}

/** A session the tray lists, with its group and child. */
export type TraySession = { session: Session; group: Group; child: Child };

type Props = {
  doc: TermPlanDoc;
  onSessionPress: (sessionId: string) => void;
  /** Wraps or replaces each session's button; gets the session and the default rendering of it. */
  renderSession?: (item: TraySession, element: ReactElement) => ReactNode;
  /** Off while something is being dragged. */
  scrollEnabled?: boolean;
};

/**
 * "Still to place", docked at the bottom of the planner. Collapsed it shows how many sessions are
 * not placed; tapped open it takes about half the screen and lists each group with a session not on
 * the planner, those sessions beneath it.
 */
export function Tray({ doc, onSessionPress, renderSession, scrollEnabled = true }: Props) {
  const scheme = useColorScheme() ?? 'light';
  const colours = Colors[scheme];
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const placed = placedSessionIds(doc);
  const children = new Map(doc.children.map(c => [c.id, c]));
  const groups = doc.groups.flatMap(group => {
    const child = children.get(group.childId);
    const unplaced = group.sessions.filter(s => !placed.has(s.id));
    return child && unplaced.length > 0 ? [{ group, child, unplaced }] : [];
  });
  const count = groups.reduce((sum, g) => sum + g.unplaced.length, 0);
  const summary = count === 0 ? 'All placed' : `${count} not placed`;

  return (
    <View style={[styles.tray, { backgroundColor: colours.background, borderTopColor: colours.icon }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Still to place, ${summary}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(o => !o)}
        style={styles.header}
      >
        <Text style={[styles.title, { color: colours.text }]}>Still to place</Text>
        <Text style={[styles.summary, { color: colours.icon }]}>{`${summary} ${open ? '▾' : '▴'}`}</Text>
      </Pressable>
      {open ? (
        <ScrollView scrollEnabled={scrollEnabled} style={{ maxHeight: height * 0.5 }} contentContainerStyle={styles.list}>
          {groups.length === 0 ? <Text style={[styles.empty, { color: colours.icon }]}>Everything is on the planner.</Text> : null}
          {groups.map(({ group, child, unplaced }) => (
            <View key={group.id} style={styles.group}>
              <Text style={[styles.groupLine, { color: colours.text }]}>
                {groupLine(group, child, group.sessions.length - unplaced.length)}
              </Text>
              {unplaced.map(s => {
                const element = (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={spokenSession(group, child, s)}
                    onPress={() => onSessionPress(s.id)}
                    hitSlop={4}
                    style={styles.session}
                  >
                    <Text style={styles.sessionText}>{sessionTime(s)}</Text>
                  </Pressable>
                );
                return (
                  <React.Fragment key={s.id}>
                    {renderSession ? renderSession({ session: s, group, child }, element) : element}
                  </React.Fragment>
                );
              })}
            </View>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tray: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12 },
  title: { fontSize: 16, fontWeight: '700' },
  summary: { fontSize: 14 },
  list: { paddingBottom: 16 },
  empty: { fontSize: 14 },
  group: { marginTop: 8 },
  groupLine: { fontSize: 15, fontWeight: '600' },
  session: { paddingVertical: 6, paddingLeft: 12 },
  sessionText: { fontSize: 14, color: BLUE },
});
