import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { FormField } from '@/components/auth/FormField';
import { BLUE } from '@/components/auth/styles';
import { Chip } from '@/components/events/form/Chip';
import { newUuid } from '@/lib/events/ids';
import { PRIORITIES, type Group, type Priority, type Session, type Weekday } from '@/lib/term/types';
import { groupProblems } from '@/lib/term/validation';

import { SessionRow } from './SessionRow';

export const PRIORITY_LABEL: Record<Priority, string> = { high: 'High', medium: 'Medium', low: 'Low' };

type Problems = ReturnType<typeof groupProblems>;

/** A new session on the day after the last one, so adding a few doesn't make duplicates. */
function newSession(sessions: Session[]): Session {
  const last = sessions[sessions.length - 1];
  if (!last) return { id: newUuid(), weekday: 1, start: '15:30', end: '16:30' };
  return { id: newUuid(), weekday: ((last.weekday % 7) + 1) as Weekday, start: last.start, end: last.end, location: last.location };
}

type Props = {
  group: Group;
  /** True once stored; the form stays open otherwise. */
  onSave: (group: Group) => Promise<boolean>;
  onCancel: () => void;
};

/** An activity: its name, priority, whether every session or only some are placed, and its sessions. */
export function GroupForm({ group, onSave, onCancel }: Props) {
  const [name, setName] = useState(group.name);
  const [priority, setPriority] = useState<Priority>(group.priority);
  const [picking, setPicking] = useState(group.pick !== null);
  const [pickText, setPickText] = useState(group.pick === null ? '' : String(group.pick));
  const [sessions, setSessions] = useState<Session[]>(group.sessions);
  const [problems, setProblems] = useState<Problems>({ bySession: {} });
  const [busy, setBusy] = useState(false);
  // A group with one session is always "All".
  const canPick = sessions.length >= 2;

  const save = async () => {
    const pick = picking && canPick ? Number.parseInt(pickText, 10) || 0 : null;
    const next: Group = {
      ...group,
      name: name.trim(),
      priority,
      pick,
      sessions: sessions.map(({ location, ...s }) => (location?.trim() ? { ...s, location: location.trim() } : s)),
    };
    const found = groupProblems(next);
    setProblems(found);
    if (found.name || found.pick || found.sessions || Object.keys(found.bySession).length > 0) return;
    setBusy(true);
    await onSave(next);
    setBusy(false);
  };

  return (
    <View style={styles.form}>
      <FormField label="Activity name" kind="plain" value={name} onChangeText={setName} error={problems.name} />
      <Text style={styles.label}>Priority</Text>
      <View style={styles.chips}>
        {PRIORITIES.map(p => (
          <Chip key={p} label={PRIORITY_LABEL[p]} selected={priority === p} onPress={() => setPriority(p)} />
        ))}
      </View>
      {canPick ? (
        <>
          <Text style={styles.label}>Sessions to place</Text>
          <View style={styles.chips}>
            <Chip label="All sessions" selected={!picking} onPress={() => setPicking(false)} />
            <Chip label="Pick" selected={picking} onPress={() => setPicking(true)} />
          </View>
          {picking ? (
            <View style={styles.pickRow}>
              <TextInput
                accessibilityLabel="How many to pick"
                keyboardType="number-pad"
                value={pickText}
                onChangeText={setPickText}
                style={[styles.pickInput, problems.pick ? styles.inputError : null]}
              />
              <Text style={styles.pickText}>of {sessions.length}</Text>
            </View>
          ) : null}
          {problems.pick ? <Text style={styles.error}>{problems.pick}</Text> : null}
        </>
      ) : null}
      {sessions.map((session, i) => (
        <SessionRow
          key={session.id}
          number={i + 1}
          session={session}
          error={problems.bySession[session.id]}
          onChange={next => setSessions(all => all.map(s => (s.id === next.id ? next : s)))}
          onRemove={() => setSessions(all => all.filter(s => s.id !== session.id))}
        />
      ))}
      {problems.sessions ? <Text style={styles.error}>{problems.sessions}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Add session" onPress={() => setSessions(all => [...all, newSession(all)])} style={styles.add}>
        <Text style={styles.link}>Add session</Text>
      </Pressable>
      <View style={styles.buttons}>
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={onCancel} hitSlop={8}>
          <Text style={styles.link}>Cancel</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Save activity" disabled={busy} onPress={() => void save()} hitSlop={8}>
          <Text style={[styles.link, styles.strong]}>Save activity</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { paddingVertical: 8 },
  label: { fontSize: 14, fontWeight: '600', color: '#333', marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  pickInput: { width: 64, borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 10, fontSize: 16, backgroundColor: '#fff' },
  inputError: { borderColor: '#dc3545' },
  pickText: { fontSize: 16, color: '#333' },
  error: { color: '#dc3545', fontSize: 13, marginBottom: 8 },
  add: { paddingVertical: 10 },
  link: { color: BLUE, fontSize: 16 },
  strong: { fontWeight: '700' },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 24, marginTop: 8 },
});
