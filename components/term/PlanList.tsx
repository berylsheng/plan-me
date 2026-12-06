import { router } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Notice } from '@/components/auth/Notice';
import { PrimaryButton } from '@/components/auth/PrimaryButton';
import { BLUE } from '@/components/auth/styles';
import { Chip } from '@/components/events/form/Chip';
import { useAuth } from '@/context/AuthProvider';
import { useEvents } from '@/context/EventsProvider';
import { useFamily } from '@/context/FamilyProvider';
import { useTermPlans } from '@/context/TermPlansProvider';
import { toNZDateKey } from '@/lib/dates';
import { planCalendar } from '@/lib/term/calendarSync';
import { isEditable } from '@/lib/term/doc';
import { currentStep } from '@/lib/term/stages';
import { defaultTermDates, type TermNumber } from '@/lib/term/termDates';
import type { TermPlanDoc, TermPlanRecord } from '@/lib/term/types';

import { SAVE_FAILED, TERMS } from './NewPlanForm';

const termName = (plan: { year: number; term: number }) => `Term ${plan.term} ${plan.year}`;

/** A new plan is shared when in a family, so it waits until the family is known. */
const FAMILY_LOADING = 'Loading your family…';

function statusText(doc: TermPlanDoc): string {
  if (!doc.started) return 'Not started';
  return currentStep(doc) ? 'Planning' : 'Planned';
}

/** "Term 2 2027 · 2 children · Planned". */
export function planSummary(plan: TermPlanRecord): string {
  if (!isEditable(plan)) return `${termName(plan)} · Needs a newer Plan-Me`;
  const count = plan.doc.children.length;
  return `${termName(plan)} · ${count} ${count === 1 ? 'child' : 'children'} · ${statusText(plan.doc)}`;
}

/** The term after this one; Term 4 rolls over to Term 1 of the next year. */
export const nextTerm = (year: number, term: TermNumber): { year: number; term: TermNumber } =>
  term === 4 ? { year: year + 1, term: 1 } : { year, term: (term + 1) as TermNumber };

/** A copy for another term: children, groups, sessions and priorities, but nothing planned or synced. */
export function copyForTerm(doc: TermPlanDoc, year: number, term: TermNumber): TermPlanDoc {
  const dates = defaultTermDates(year, term);
  return {
    ...doc,
    startDate: dates?.start ?? '',
    endDate: dates?.end ?? '',
    placements: [],
    confirmed: [],
    synced: {},
    started: false,
  };
}

type Open = { id: string; kind: 'menu' | 'copy' | 'delete' };

export function PlanList() {
  const { plans, status } = useTermPlans();
  const { loading: familyLoading } = useFamily();
  const [open, setOpen] = useState<Open | null>(null);
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>
        Term plans
      </Text>
      <PrimaryButton title="New term plan" onPress={() => router.push('/term/new')} disabled={familyLoading} />
      {familyLoading ? <Text style={styles.hint}>{FAMILY_LOADING}</Text> : null}
      {plans.length === 0 ? (
        status.state === 'loading' ? (
          <ActivityIndicator accessibilityLabel="Loading" color={BLUE} style={styles.empty} />
        ) : (
          <Text style={styles.empty}>No term plans yet.</Text>
        )
      ) : null}
      {plans.map(plan => (
        <PlanRow
          key={plan.id}
          plan={plan}
          open={open?.id === plan.id ? open.kind : null}
          onOpen={kind => setOpen(kind ? { id: plan.id, kind } : null)}
        />
      ))}
    </ScrollView>
  );
}

type RowProps = { plan: TermPlanRecord; open: Open['kind'] | null; onOpen: (kind: Open['kind'] | null) => void };

function PlanRow({ plan, open, onOpen }: RowProps) {
  const summary = planSummary(plan);
  return (
    <View style={styles.row}>
      <View style={styles.rowLine}>
        <Pressable accessibilityRole="button" accessibilityLabel={summary} onPress={() => router.push(`/term/${plan.id}`)} style={styles.rowMain}>
          <Text style={styles.rowText}>{summary}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`More for ${termName(plan)}`}
          onPress={() => onOpen(open ? null : 'menu')}
          hitSlop={8}
        >
          <Text style={styles.more}>•••</Text>
        </Pressable>
      </View>
      {open === 'menu' ? (
        <View style={styles.panel}>
          {isEditable(plan) ? <Action label="Copy to new term" onPress={() => onOpen('copy')} /> : null}
          <Action label="Delete" danger onPress={() => onOpen('delete')} />
          <Action label="Cancel" onPress={() => onOpen(null)} />
        </View>
      ) : null}
      {open === 'copy' && isEditable(plan) ? <CopyPanel plan={plan} onClose={() => onOpen(null)} /> : null}
      {open === 'delete' ? <DeletePanel plan={plan} onClose={() => onOpen(null)} /> : null}
    </View>
  );
}

type ActionProps = { label: string; onPress: () => void; danger?: boolean; strong?: boolean; disabled?: boolean };

function Action({ label, onPress, danger = false, strong = false, disabled = false }: ActionProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.action}
    >
      <Text style={[styles.actionText, danger && styles.danger, strong && styles.strong, disabled && styles.disabled]}>{label}</Text>
    </Pressable>
  );
}

function CopyPanel({ plan, onClose }: { plan: TermPlanRecord & { doc: TermPlanDoc }; onClose: () => void }) {
  const { createPlan } = useTermPlans();
  const { loading: familyLoading } = useFamily();
  const [target, setTarget] = useState(() => nextTerm(plan.year, plan.term));
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const thisYear = Number(toNZDateKey(new Date()).slice(0, 4));
  const years = [...new Set([thisYear, thisYear + 1, target.year])].sort((a, b) => a - b);

  const copy = async () => {
    setMessage(null);
    setBusy(true);
    let id: string | null = null;
    try {
      id = await createPlan(target.year, target.term, copyForTerm(plan.doc, target.year, target.term));
    } catch {
      id = null;
    } finally {
      setBusy(false);
    }
    if (!id) return setMessage(SAVE_FAILED);
    onClose();
    router.push(`/term/${id}`);
  };

  return (
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>Copy to which term?</Text>
      {message ? <Notice tone="error">{message}</Notice> : null}
      <View style={styles.chips}>
        {years.map(y => (
          <Chip key={y} label={String(y)} selected={target.year === y} onPress={() => setTarget(t => ({ ...t, year: y }))} />
        ))}
      </View>
      <View style={styles.chips}>
        {TERMS.map(t => (
          <Chip key={t} label={`Term ${t}`} selected={target.term === t} onPress={() => setTarget(s => ({ ...s, term: t }))} />
        ))}
      </View>
      {familyLoading ? <Text style={styles.hint}>{FAMILY_LOADING}</Text> : null}
      <Action label="Copy" strong disabled={familyLoading} onPress={() => (busy ? undefined : void copy())} />
      <Action label="Cancel" onPress={onClose} />
    </View>
  );
}

function DeletePanel({ plan, onClose }: { plan: TermPlanRecord; onClose: () => void }) {
  const { deletePlan } = useTermPlans();
  const { records, saveEventChanges } = useEvents();
  const { user } = useAuth();
  const { family } = useFamily();
  const hasEvents = isEditable(plan) && Object.values(plan.doc.synced).some(link => link.fingerprint !== '');
  const [alsoEvents, setAlsoEvents] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const attempt = async (step: () => Promise<boolean>): Promise<boolean> => {
    try {
      return await step();
    } catch {
      return false;
    }
  };

  const remove = async () => {
    setMessage(null);
    setBusy(true);
    let ok = true;
    if (alsoEvents && isEditable(plan)) {
      // With nothing placed, the plan's calendar is every event it made, all to be removed.
      const emptied = { ...plan, doc: { ...plan.doc, placements: [] } };
      const { changes } = planCalendar(emptied, records, user?.id ?? '', family !== null);
      ok = await attempt(() => saveEventChanges({ remove: changes.remove, update: [], create: [] }));
    }
    if (ok) ok = await attempt(() => deletePlan(plan.id));
    setBusy(false);
    if (ok) onClose();
    else setMessage(SAVE_FAILED);
  };

  return (
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>Delete this plan?</Text>
      {message ? <Notice tone="error">{message}</Notice> : null}
      {hasEvents ? (
        <Chip role="checkbox" label="Also remove its events from the calendar" selected={alsoEvents} onPress={() => setAlsoEvents(v => !v)} />
      ) : null}
      <Action label="Delete plan" danger onPress={() => (busy ? undefined : void remove())} />
      <Action label="Cancel" onPress={onClose} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f4f4f4' },
  content: { padding: 20, paddingTop: 60, paddingBottom: 40 },
  title: { fontSize: 28, fontWeight: 'bold', color: BLUE, marginBottom: 16 },
  empty: { marginTop: 24, textAlign: 'center', color: '#777', fontSize: 15 },
  row: { backgroundColor: '#fff', borderRadius: 10, padding: 16, marginTop: 12 },
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowMain: { flex: 1 },
  rowText: { fontSize: 16, color: '#333', fontWeight: '600' },
  more: { fontSize: 16, color: BLUE, fontWeight: '700' },
  panel: { marginTop: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#eee' },
  panelTitle: { fontSize: 16, fontWeight: '700', color: '#333', marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  action: { paddingVertical: 10 },
  actionText: { fontSize: 16, color: BLUE },
  danger: { color: '#dc3545' },
  strong: { fontWeight: '700' },
  disabled: { color: '#999' },
  hint: { marginTop: 8, color: '#777', fontSize: 14 },
});
