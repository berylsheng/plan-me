import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { placedSessionIds, sessionById } from '@/lib/term/doc';
import type { TermPlanDoc } from '@/lib/term/types';

import { sessionTime } from './Block';
import { TextButton } from './TextButton';

type Props = {
  doc: TermPlanDoc;
  placementId: string;
  onSwap: (sessionId: string) => void;
  onRemove: () => void;
  onClose: () => void;
  /** A save is running: actions are off. */
  busy?: boolean;
};

/** What a tapped block can do: swap to another of its group's unplaced sessions, or come off the planner. */
export function BlockMenu({ doc, placementId, onSwap, onRemove, onClose, busy = false }: Props) {
  const scheme = useColorScheme() ?? 'light';
  const [choosing, setChoosing] = useState(false);
  const placement = doc.placements.find(p => p.id === placementId);
  const entry = placement ? sessionById(doc).get(placement.sessionId) : undefined;
  if (!entry) return null;

  const placed = placedSessionIds(doc);
  const others = entry.group.sessions.filter(s => !placed.has(s.id));

  return (
    <View>
      <Text style={[styles.title, { color: Colors[scheme].text }]}>
        {`${entry.group.name} (${entry.child.name}) · ${sessionTime(entry.session)}`}
      </Text>
      {others.length > 0 ? <TextButton text="Swap to another time" onPress={() => setChoosing(c => !c)} /> : null}
      {choosing ? (
        <View style={styles.options}>
          {others.map(s => (
            <TextButton key={s.id} text={sessionTime(s)} label={`Swap to ${sessionTime(s)}`} disabled={busy} onPress={() => onSwap(s.id)} />
          ))}
        </View>
      ) : null}
      <TextButton text="Remove from planner" danger disabled={busy} onPress={onRemove} />
      <TextButton text="Cancel" onPress={onClose} />
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 16, fontWeight: '700' },
  options: { paddingLeft: 12 },
});
