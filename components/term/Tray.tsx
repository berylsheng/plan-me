import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BLUE } from '@/components/auth/styles';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { placedSessionIds } from '@/lib/term/doc';
import type { Child, Group, TermPlanDoc } from '@/lib/term/types';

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

type Props = { doc: TermPlanDoc; onSessionPress: (sessionId: string) => void };

/** "Still to place": each group with a session not on the planner, and those sessions beneath it. */
export function Tray({ doc, onSessionPress }: Props) {
  const scheme = useColorScheme() ?? 'light';
  const colours = Colors[scheme];
  const placed = placedSessionIds(doc);
  const children = new Map(doc.children.map(c => [c.id, c]));
  const groups = doc.groups.flatMap(group => {
    const child = children.get(group.childId);
    const unplaced = group.sessions.filter(s => !placed.has(s.id));
    return child && unplaced.length > 0 ? [{ group, child, unplaced }] : [];
  });

  return (
    <View style={styles.tray}>
      <Text accessibilityRole="header" style={[styles.title, { color: colours.text }]}>
        Still to place
      </Text>
      {groups.length === 0 ? <Text style={[styles.empty, { color: colours.icon }]}>Everything is on the planner.</Text> : null}
      {groups.map(({ group, child, unplaced }) => (
        <View key={group.id} style={styles.group}>
          <Text style={[styles.groupLine, { color: colours.text }]}>
            {groupLine(group, child, group.sessions.length - unplaced.length)}
          </Text>
          {unplaced.map(s => (
            <Pressable
              key={s.id}
              accessibilityRole="button"
              accessibilityLabel={spokenSession(group, child, s)}
              onPress={() => onSessionPress(s.id)}
              hitSlop={4}
              style={styles.session}
            >
              <Text style={styles.sessionText}>{sessionTime(s)}</Text>
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  tray: { paddingTop: 12 },
  title: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  empty: { fontSize: 14 },
  group: { marginTop: 8 },
  groupLine: { fontSize: 15, fontWeight: '600' },
  session: { paddingVertical: 6, paddingLeft: 12 },
  sessionText: { fontSize: 14, color: BLUE },
});
