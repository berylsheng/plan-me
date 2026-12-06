import { router } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Notice } from '@/components/auth/Notice';
import { PrimaryButton } from '@/components/auth/PrimaryButton';
import { Chip } from '@/components/events/form/Chip';
import { DateField } from '@/components/events/form/DateField';
import { useTermPlans } from '@/context/TermPlansProvider';
import { toNZDateKey } from '@/lib/dates';
import { emptyDoc } from '@/lib/term/doc';
import { defaultTermDates, type TermNumber } from '@/lib/term/termDates';
import type { PlanMode, TermPlanDoc } from '@/lib/term/types';
import { datesProblem } from '@/lib/term/validation';

export const TERMS: readonly TermNumber[] = [1, 2, 3, 4];
export const SAVE_FAILED = "Couldn't save. Try again.";

export type Settings = Pick<TermPlanDoc, 'startDate' | 'endDate' | 'mode' | 'allowApart'>;

type SettingsProps = Settings & {
  datesError?: string | null;
  /** Mode is fixed once planning has started. */
  modeLocked?: boolean;
  onChange: (patch: Partial<Settings>) => void };

/** The plan's dates and how it plans: shared by the new plan screen and the plan's entry screen. */
export function PlanSettingsFields({ startDate, endDate, mode, allowApart, datesError, modeLocked = false, onChange }: SettingsProps) {
  const modes: { value: PlanMode; label: string }[] = [
    { value: 'together', label: 'All together' },
    { value: 'oneByOne', label: 'One at a time' },
  ];
  return (
    <View>
      <DateField label="Start date" value={startDate} onChange={date => onChange({ startDate: date })} />
      <DateField label="End date" value={endDate} onChange={date => onChange({ endDate: date })} error={datesError ?? undefined} />
      <Text style={styles.label}>Plan children</Text>
      <View style={styles.chips}>
        {modes.map(m => (
          <Chip
            key={m.value}
            label={m.label}
            selected={mode === m.value}
            disabled={modeLocked}
            onPress={() => onChange({ mode: m.value })}
          />
        ))}
      </View>
      {modeLocked ? <Text style={styles.hint}>Mode can&apos;t change once planning has started.</Text> : null}
      <View style={styles.switchRow}>
        <Text style={styles.switchText}>Children can be at different places at the same time</Text>
        <Switch
          accessibilityLabel="Children can be at different places at the same time"
          value={allowApart}
          onValueChange={value => onChange({ allowApart: value })}
        />
      </View>
    </View>
  );
}

/** The first term that hasn't started yet, this year or next. */
export function upcomingTerm(today: string): { year: number; term: TermNumber } {
  const year = Number(today.slice(0, 4));
  for (const y of [year, year + 1]) {
    for (const term of TERMS) {
      const dates = defaultTermDates(y, term);
      if (dates && dates.start >= today) return { year: y, term };
    }
  }
  return { year: year + 1, term: 1 };
}

const datesFor = (year: number, term: TermNumber) => {
  const dates = defaultTermDates(year, term);
  return { startDate: dates?.start ?? '', endDate: dates?.end ?? '' };
};

type Props = { today?: string };

export function NewPlanForm({ today = toNZDateKey(new Date()) }: Props) {
  const { createPlan } = useTermPlans();
  const thisYear = Number(today.slice(0, 4));
  const [{ year, term }, setTerm] = useState(() => upcomingTerm(today));
  const [settings, setSettings] = useState<Settings>(() => ({ ...datesFor(year, term), mode: 'together', allowApart: false }));
  const [tried, setTried] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const choose = (nextYear: number, nextTerm: TermNumber) => {
    setTerm({ year: nextYear, term: nextTerm });
    setSettings(s => ({ ...s, ...datesFor(nextYear, nextTerm) }));
  };

  const datesError = tried ? datesProblem(settings.startDate, settings.endDate) : null;

  const save = async () => {
    setTried(true);
    setMessage(null);
    if (datesProblem(settings.startDate, settings.endDate)) return;
    setBusy(true);
    let id: string | null = null;
    try {
      id = await createPlan(year, term, { ...emptyDoc(year, term), ...settings });
    } catch {
      id = null;
    } finally {
      setBusy(false);
    }
    if (id) router.replace(`/term/${id}`);
    else setMessage(SAVE_FAILED);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {message ? <Notice tone="error">{message}</Notice> : null}
      <Text style={styles.label}>Year</Text>
      <View style={styles.chips}>
        {[thisYear, thisYear + 1].map(y => (
          <Chip key={y} label={String(y)} selected={year === y} onPress={() => choose(y, term)} />
        ))}
      </View>
      <Text style={styles.label}>Term</Text>
      <View style={styles.chips}>
        {TERMS.map(t => (
          <Chip key={t} label={`Term ${t}`} selected={term === t} onPress={() => choose(year, t)} />
        ))}
      </View>
      <PlanSettingsFields {...settings} datesError={datesError} onChange={patch => setSettings(s => ({ ...s, ...patch }))} />
      <PrimaryButton title="Create plan" onPress={() => void save()} busy={busy} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f4f4f4' },
  content: { padding: 20, paddingBottom: 40 },
  label: { fontSize: 14, fontWeight: '600', color: '#333', marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
  hint: { fontSize: 13, color: '#777', marginBottom: 8 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  switchText: { flex: 1, fontSize: 14, color: '#333' },
});
