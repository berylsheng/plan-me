import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { BLUE } from '@/components/auth/styles';

type Props = { text: string; label?: string; onPress: () => void; strong?: boolean; danger?: boolean; disabled?: boolean };

/** A plain text button used across the planner's bars, cards and menus. */
export function TextButton({ text, label = text, onPress, strong = false, danger = false, disabled = false }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      style={[styles.button, disabled && styles.off]}
    >
      <Text style={[styles.text, strong && styles.strong, danger && styles.danger]}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { paddingVertical: 8 },
  text: { color: BLUE, fontSize: 15, fontWeight: '600' },
  strong: { fontWeight: '800' },
  danger: { color: '#dc3545' },
  off: { opacity: 0.5 },
});
