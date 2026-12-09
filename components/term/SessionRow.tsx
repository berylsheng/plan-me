import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FormField } from '@/components/auth/FormField';
import { Chip } from '@/components/events/form/Chip';
import { TimeField } from '@/components/events/form/TimeField';
import type { Session, Weekday } from '@/lib/term/types';

export const WEEKDAYS: readonly { value: Weekday; label: string }[] = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 7, label: 'Sun' },
];

type Props = {
  /** 1-based, for the row's label. */
  number: number;
  session: Session;
  error?: string;
  onChange: (session: Session) => void;
  onRemove: () => void;
};

/** One weekly session of an activity: its day, start, end and where. */
export function SessionRow({ number, session, error, onChange, onRemove }: Props) {
  const set = (patch: Partial<Session>) => onChange({ ...session, ...patch });
  return (
    <View accessibilityLabel={`Session ${number}`} style={styles.row}>
      <View style={styles.header}>
        <Text style={styles.title}>Session {number}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove session ${number}`} onPress={onRemove} hitSlop={8}>
          <Text style={styles.danger}>Remove</Text>
        </Pressable>
      </View>
      <View style={styles.days}>
        {WEEKDAYS.map(d => (
          <Chip key={d.value} label={d.label} selected={session.weekday === d.value} onPress={() => set({ weekday: d.value })} />
        ))}
      </View>
      <TimeField label="Start" value={session.start} clearable={false} onChange={start => set({ start })} />
      <TimeField label="End" value={session.end} clearable={false} onChange={end => set({ end })} />
      <FormField label="Location (optional)" kind="plain" value={session.location ?? ''} onChangeText={location => set({ location })} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { borderTopWidth: 1, borderTopColor: '#eee', paddingTop: 12, marginTop: 4 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  title: { fontSize: 14, fontWeight: '700', color: '#555' },
  days: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
  danger: { color: '#dc3545', fontSize: 15, fontWeight: '600' },
  error: { color: '#dc3545', fontSize: 13, marginBottom: 8 },
});
