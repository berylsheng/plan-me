import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type { Suggestion } from '@/lib/term/suggest';

import { TextButton } from './TextButton';

type Props = { suggestion: Suggestion; onAccept: () => void; onDismiss: () => void; busy?: boolean };

/** A move that would fix a clash, with Accept and ✕. */
export function SuggestionCard({ suggestion, onAccept, onDismiss, busy = false }: Props) {
  const scheme = useColorScheme() ?? 'light';
  return (
    <View style={[styles.card, { borderColor: Colors[scheme].icon }]}>
      <Text style={[styles.text, { color: Colors[scheme].text }]}>{suggestion.text}</Text>
      <View style={styles.actions}>
        <TextButton text="Accept" strong disabled={busy} onPress={onAccept} />
        <TextButton text="✕" label="Dismiss suggestion" onPress={onDismiss} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 8, padding: 10, marginBottom: 8 },
  text: { fontSize: 14 },
  actions: { flexDirection: 'row', gap: 20 },
});
