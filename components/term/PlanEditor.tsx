import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Notice } from '@/components/auth/Notice';
import { PrimaryButton } from '@/components/auth/PrimaryButton';
import { BLUE } from '@/components/auth/styles';
import { Colors } from '@/constants/theme';
import { useFamily } from '@/context/FamilyProvider';
import { useTermPlans } from '@/context/TermPlansProvider';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { formatClock } from '@/lib/dates';
import { newUuid } from '@/lib/events/ids';
import { isEditable, nextColour, removeChild, removeGroup, upsertChild, upsertGroup } from '@/lib/term/doc';
import { startPlanning } from '@/lib/term/stages';
import type { Child, Group, Session, TermPlanDoc } from '@/lib/term/types';
import { datesProblem } from '@/lib/term/validation';

import { ChildForm } from './ChildForm';
import { GroupForm, PRIORITY_LABEL } from './GroupForm';
import { PlanSettingsFields, SAVE_FAILED, type Settings } from './NewPlanForm';
import { WEEKDAYS } from './SessionRow';

type Editing = { kind: 'child'; child: Child; isNew: boolean } | { kind: 'group'; group: Group; isNew: boolean };

const sessionText = (s: Session) =>
  `${WEEKDAYS[s.weekday - 1].label} ${formatClock(s.start)} – ${formatClock(s.end)}${s.location ? ` · ${s.location}` : ''}`;

const ruleText = (g: Group) => (g.pick === null ? 'All sessions' : `Pick ${g.pick} of ${g.sessions.length}`);

/** childOrder kept to existing children, then the rest in the order they were added. */
function orderedChildren(doc: TermPlanDoc): Child[] {
  const byId = new Map(doc.children.map(c => [c.id, c]));
  const ids = [...new Set(doc.childOrder.filter(id => byId.has(id)))];
  for (const c of doc.children) if (!ids.includes(c.id)) ids.push(c.id);
  return ids.map(id => byId.get(id)!);
}

/** A full-screen line of text with a Back link, for a plan that is gone or unreadable. */
export function Message({ text, onBack }: { text: string; onBack: () => void }) {
  const colours = Colors[useColorScheme() ?? 'light'];
  return (
    <View style={[styles.centre, { backgroundColor: colours.background }]}>
      <Text style={[styles.centreText, { color: colours.text }]}>{text}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} hitSlop={8}>
        <Text style={styles.linkStrong}>Back</Text>
      </Pressable>
    </View>
  );
}

/** A plan's entry screen: its dates and settings, children and their activities, and the way into the planner. */
export function PlanEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { plans, status, savePlan } = useTermPlans();
  const { members } = useFamily();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Settings as edited but not yet stored: kept while the dates are invalid or a save failed.
  const [draft, setDraft] = useState<Settings | null>(null);
  const plan = plans.find(p => p.id === id);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/term'));

  if (!plan) {
    if (status.state === 'loading') {
      return (
        <View style={styles.centre}>
          <ActivityIndicator accessibilityLabel="Loading" color={BLUE} />
        </View>
      );
    }
    return <Message text="This plan was deleted." onBack={back} />;
  }
  if (!isEditable(plan)) return <Message text="Update Plan-Me to open this plan." onBack={back} />;

  const doc = plan.doc;
  const title = `Term ${plan.term} ${plan.year}`;
  const memberTags = members.flatMap(m => (m.tag ? [m.tag] : []));
  const oneByOne = doc.mode === 'oneByOne';
  const children = oneByOne ? orderedChildren(doc) : doc.children;
  const settings: Settings = draft ?? {
    startDate: doc.startDate,
    endDate: doc.endDate,
    mode: doc.mode,
    allowApart: doc.allowApart,
  };
  const datesError = datesProblem(settings.startDate, settings.endDate);
  const blocked = datesError
    ? 'Fix the term dates first.'
    : !doc.started && doc.groups.length === 0
      ? 'Add an activity to start planning.'
      : null;

  const save = async (next: TermPlanDoc): Promise<boolean> => {
    setMessage(null);
    let ok = false;
    try {
      ok = await savePlan(plan.id, next);
    } catch {
      ok = false;
    }
    if (!ok) setMessage(SAVE_FAILED);
    return ok;
  };

  const saveAndClose = async (next: TermPlanDoc): Promise<boolean> => {
    const ok = await save(next);
    if (ok) setEditing(null);
    return ok;
  };

  const changeSettings = async (patch: Partial<Settings>) => {
    // Mode only changes before planning starts: confirmed steps belong to the mode they were made in.
    const next = { ...settings, ...patch, ...(doc.started ? { mode: doc.mode } : {}) };
    setDraft(next);
    if (datesProblem(next.startDate, next.endDate)) return;
    if (await save({ ...doc, ...next })) setDraft(null);
  };

  const move = (index: number, by: -1 | 1) => {
    const ids = children.map(c => c.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    void save({ ...doc, childOrder: ids });
  };

  const confirmRemoveChild = (child: Child) =>
    Alert.alert(`Remove ${child.name}?`, 'Their activities are removed too.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void save(removeChild(doc, child.id)) },
    ]);

  const confirmRemoveGroup = (group: Group) =>
    Alert.alert(`Remove ${group.name}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void save(removeGroup(doc, group.id)) },
    ]);

  const addChild = () =>
    setEditing({ kind: 'child', child: { id: newUuid(), name: '', tag: '', colour: nextColour(doc) }, isNew: true });

  const addGroup = (child: Child) =>
    setEditing({
      kind: 'group',
      group: { id: newUuid(), childId: child.id, name: '', priority: 'medium', pick: null, sessions: [] },
      isNew: true,
    });

  const openPlanner = async () => {
    if (!doc.started && !(await save(startPlanning(doc, newUuid)))) return;
    router.push(`/term/${plan.id}/planner`);
  };

  const childForm = (child: Child) => (
    <ChildForm
      key={child.id}
      child={child}
      doc={doc}
      memberTags={memberTags}
      onSave={c => saveAndClose(upsertChild(doc, c))}
      onCancel={() => setEditing(null)}
    />
  );

  const groupForm = (group: Group) => (
    <GroupForm key={group.id} group={group} onSave={g => saveAndClose(upsertGroup(doc, g))} onCancel={() => setEditing(null)} />
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      {message ? <Notice tone="error">{message}</Notice> : null}

      <View style={styles.section}>
        <PlanSettingsFields
          {...settings}
          datesError={datesError}
          modeLocked={doc.started}
          onChange={patch => void changeSettings(patch)}
        />
      </View>

      {children.map((child, index) => (
        <View key={child.id} style={styles.section}>
          {editing?.kind === 'child' && editing.child.id === child.id ? (
            childForm(editing.child)
          ) : (
            <View style={styles.childHeader}>
              <Text style={styles.heading}>{`${child.name} @${child.tag}`}</Text>
              <View style={styles.links}>
                {oneByOne && index > 0 ? (
                  <Link label={`Move ${child.name} up`} text="Move up" onPress={() => move(index, -1)} />
                ) : null}
                {oneByOne && index < children.length - 1 ? (
                  <Link label={`Move ${child.name} down`} text="Move down" onPress={() => move(index, 1)} />
                ) : null}
                <Link label={`Edit ${child.name}`} text="Edit" onPress={() => setEditing({ kind: 'child', child, isNew: false })} />
                <Link label={`Remove ${child.name}`} text="Remove" danger onPress={() => confirmRemoveChild(child)} />
              </View>
            </View>
          )}

          {doc.groups
            .filter(g => g.childId === child.id)
            .map(group =>
              editing?.kind === 'group' && editing.group.id === group.id ? (
                groupForm(editing.group)
              ) : (
                <View key={group.id} style={styles.group}>
                  <Text style={styles.groupName}>{`${group.name} · ${PRIORITY_LABEL[group.priority]} · ${ruleText(group)}`}</Text>
                  {group.sessions.map(s => (
                    <Text key={s.id} style={styles.session}>
                      {sessionText(s)}
                    </Text>
                  ))}
                  <View style={styles.links}>
                    <Link label={`Edit ${group.name}`} text="Edit" onPress={() => setEditing({ kind: 'group', group, isNew: false })} />
                    <Link label={`Remove ${group.name}`} text="Remove" danger onPress={() => confirmRemoveGroup(group)} />
                  </View>
                </View>
              ),
            )}

          {editing?.kind === 'group' && editing.isNew && editing.group.childId === child.id ? (
            groupForm(editing.group)
          ) : (
            <Link label={`Add activity for ${child.name}`} text="Add activity" onPress={() => addGroup(child)} />
          )}
        </View>
      ))}

      <View style={styles.section}>
        {editing?.kind === 'child' && editing.isNew ? childForm(editing.child) : <Link label="Add child" text="Add child" onPress={addChild} />}
      </View>

      {blocked ? <Text style={styles.hint}>{blocked}</Text> : null}
      <PrimaryButton
        title={doc.started ? 'Open planner' : 'Start planning'}
        disabled={blocked !== null}
        onPress={() => (blocked ? undefined : void openPlanner())}
      />
    </ScrollView>
  );
}

function Link({ label, text, onPress, danger = false }: { label: string; text: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={styles.link}>
      <Text style={[styles.linkText, danger && styles.danger]}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f4f4f4' },
  content: { padding: 20, paddingBottom: 40 },
  title: { fontSize: 24, fontWeight: 'bold', color: BLUE, marginBottom: 12 },
  section: { backgroundColor: '#fff', borderRadius: 10, padding: 16, marginBottom: 16 },
  childHeader: { marginBottom: 4 },
  heading: { fontSize: 18, fontWeight: 'bold', color: '#333' },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  link: { paddingVertical: 6 },
  linkText: { color: BLUE, fontSize: 15, fontWeight: '600' },
  linkStrong: { color: BLUE, fontSize: 16, fontWeight: '600' },
  danger: { color: '#dc3545' },
  group: { borderTopWidth: 1, borderTopColor: '#eee', paddingTop: 8, marginTop: 8 },
  groupName: { fontSize: 15, fontWeight: '600', color: '#333' },
  session: { fontSize: 14, color: '#555', marginTop: 2 },
  hint: { fontSize: 14, color: '#555', marginTop: 8 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: '#f4f4f4' },
  centreText: { fontSize: 16, color: '#333' },
});
