import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Notice } from '@/components/auth/Notice';
import { BLUE } from '@/components/auth/styles';
import { Colors } from '@/constants/theme';
import { useTermPlans } from '@/context/TermPlansProvider';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { newUuid } from '@/lib/events/ids';
import { firstDateOn } from '@/lib/term/calendarSync';
import { isEditable, place, placedSessionIds, replace, sessionById, unplace } from '@/lib/term/doc';
import { acceptSuggestion, confirmStep, currentStep, groupsOf, movableGroupsFor, replan, workOutAgain, type Step } from '@/lib/term/stages';
import { suggest, type Suggestion } from '@/lib/term/suggest';
import type { TermPlanDoc } from '@/lib/term/types';

import { sessionTime } from './Block';
import { BlockMenu } from './BlockMenu';
import { SAVE_FAILED } from './NewPlanForm';
import { Message } from './PlanEditor';
import { StageBar, stepKey } from './StageBar';
import { SuggestionCard } from './SuggestionCard';
import { TextButton } from './TextButton';
import { Tray } from './Tray';
import { placedProblems, WeekGrid } from './WeekGrid';

type Panel = { kind: 'block'; placementId: string } | { kind: 'tray'; sessionId: string } | { kind: 'calendar' } | null;

type Note = { tone: 'error' | 'info'; text: string };

const suggestionKey = (s: Suggestion) => `${s.placementId}>${s.toSessionId}`;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The week view of a plan: stages, suggestions, the grid, what's still to place, and Add to calendar. */
export function PlannerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { plans, status, savePlan, addToCalendar } = useTermPlans();
  const colours = Colors[useColorScheme() ?? 'light'];
  const [panel, setPanel] = useState<Panel>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [busy, setBusy] = useState(false);
  // Dismissed suggestions belong to the step they were dismissed in.
  const [dismissed, setDismissed] = useState<{ step: string; keys: string[] }>({ step: '', keys: [] });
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
  const step = currentStep(doc);
  const currentKey = step ? stepKey(step) : '';
  const hidden = dismissed.step === currentKey ? dismissed.keys : [];
  const suggestions = step
    ? suggest(doc, groupsOf(doc, step), movableGroupsFor(doc, step)).filter(s => !hidden.includes(suggestionKey(s)))
    : [];

  /** Every change goes through here; on failure the stored doc, still on screen, is unchanged. */
  const save = async (next: TermPlanDoc): Promise<boolean> => {
    if (busy) return false;
    setNote(null);
    setBusy(true);
    let ok = false;
    try {
      ok = await savePlan(plan.id, next);
    } catch {
      ok = false;
    }
    setBusy(false);
    if (!ok) setNote({ tone: 'error', text: SAVE_FAILED });
    return ok;
  };

  const saveAndClose = async (next: TermPlanDoc) => {
    if (await save(next)) setPanel(null);
  };

  const swap = (placementId: string, sessionId: string) => {
    // replace drops the target when the session is already placed, so never offer that.
    if (placedSessionIds(doc).has(sessionId)) return;
    void saveAndClose(replace(doc, placementId, sessionId, newUuid()));
  };

  const dismiss = (s: Suggestion) =>
    setDismissed({ step: currentKey, keys: [...hidden, suggestionKey(s)] });

  const runAddToCalendar = async () => {
    if (busy) return;
    setNote(null);
    setBusy(true);
    let result: Awaited<ReturnType<typeof addToCalendar>>;
    try {
      result = await addToCalendar(plan.id);
    } catch {
      result = { ok: false, message: SAVE_FAILED };
    }
    setBusy(false);
    setPanel(null);
    setNote(
      result.ok
        ? { tone: 'info', text: `Added ${result.added}, removed ${result.removed}.` }
        : { tone: 'error', text: result.message },
    );
  };

  const sessions = sessionById(doc);
  const toAdd = doc.placements.filter(p => {
    const entry = sessions.get(p.sessionId);
    return entry !== undefined && firstDateOn(doc.startDate, doc.endDate, entry.session.weekday) !== null;
  }).length;
  const clashes = placedProblems(doc).filter(p => p.kind === 'clash').length;
  const trayEntry = panel?.kind === 'tray' ? sessions.get(panel.sessionId) : undefined;

  return (
    <ScrollView style={[styles.screen, { backgroundColor: colours.background }]} contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>
        {`Term ${plan.term} ${plan.year}`}
      </Text>
      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}

      <StageBar
        doc={doc}
        onConfirm={() => void save(confirmStep(doc, newUuid))}
        onWorkOutAgain={() => void save(workOutAgain(doc, newUuid))}
        onReplan={(s: Step) => void save(replan(doc, s))}
      />

      {suggestions.map(s => (
        <SuggestionCard
          key={suggestionKey(s)}
          suggestion={s}
          onAccept={() => void save(acceptSuggestion(doc, s, newUuid))}
          onDismiss={() => dismiss(s)}
        />
      ))}

      <WeekGrid doc={doc} onBlockPress={placementId => setPanel({ kind: 'block', placementId })} />

      {panel?.kind === 'block' ? (
        <BlockMenu
          key={panel.placementId}
          doc={doc}
          placementId={panel.placementId}
          onSwap={sessionId => swap(panel.placementId, sessionId)}
          onRemove={() => void saveAndClose(unplace(doc, panel.placementId))}
          onClose={() => setPanel(null)}
        />
      ) : null}

      {panel?.kind === 'tray' && trayEntry ? (
        <View style={styles.panel}>
          <Text style={[styles.panelTitle, { color: colours.text }]}>
            {`${trayEntry.group.name} (${trayEntry.child.name}) · ${sessionTime(trayEntry.session)}`}
          </Text>
          <TextButton text="Add to planner" onPress={() => void saveAndClose(place(doc, panel.sessionId, newUuid()))} />
          <TextButton text="Cancel" onPress={() => setPanel(null)} />
        </View>
      ) : null}

      <Tray doc={doc} onSessionPress={sessionId => setPanel({ kind: 'tray', sessionId })} />

      {doc.started ? (
        <View style={styles.panel}>
          {panel?.kind === 'calendar' ? (
            <>
              <Text style={[styles.panelTitle, { color: colours.text }]}>
                {`Add ${plural(toAdd, 'session', 'sessions')} to the calendar?`}
              </Text>
              {clashes > 0 ? (
                <Text style={[styles.warning, { color: colours.text }]}>
                  {`${plural(clashes, 'clash', 'clashes')} still on the plan. Add anyway?`}
                </Text>
              ) : null}
              <TextButton text="Add" strong onPress={() => void runAddToCalendar()} />
              <TextButton text="Cancel" onPress={() => setPanel(null)} />
            </>
          ) : (
            <TextButton text="Add to calendar" strong onPress={() => setPanel({ kind: 'calendar' })} />
          )}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
  title: { fontSize: 22, fontWeight: 'bold', color: BLUE, marginBottom: 8 },
  panel: { marginTop: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#ccc' },
  panelTitle: { fontSize: 16, fontWeight: '700' },
  warning: { fontSize: 14, marginTop: 4 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
