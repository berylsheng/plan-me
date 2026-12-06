import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity } from 'react-native';

import { BLUE } from './styles';

type Props = { title: string; onPress: () => void; busy?: boolean; disabled?: boolean };

export function PrimaryButton({ title, onPress, busy = false, disabled = false }: Props) {
  const off = busy || disabled;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={[styles.button, off ? styles.busy : null]}
    >
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.text}>{title}</Text>}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { backgroundColor: BLUE, borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 8 },
  busy: { opacity: 0.7 },
  text: { color: '#fff', fontWeight: 'bold', fontSize: 16 },
});
