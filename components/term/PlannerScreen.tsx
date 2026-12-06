import { router, useLocalSearchParams } from 'expo-router';
import React, { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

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

export const CALENDAR_FAILED = "Couldn't add to the calendar. Try again.";

type Panel = { kind: 'block'; placementId: string } | { kind: 'tray'; sessionId: string } | { kind: 'calendar' } | null;

type Note = { tone: 'error' | 'info'; text: string };

const suggestionKey = (s: Suggestion) => `${s.placementId}>${s.toSessionId}`;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The doc after swapping a placement to another session of its group, or null when that session is
 * already placed: `replace` would then silently drop the placement.
 */
export function swapPlacement(doc: TermPlanDoc, placementId: string, sessionId: string, newId: string): TermPlanDoc | null {
  if (placedSessionIds(doc).has(sessionId)) return null;
  return replace(doc, placementId, sessionId, newId);
}

/** A panel anchored at the bottom of the screen over a dimmed backdrop; tapping the backdrop closes it. */
function Sheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const colours = Colors[useColorScheme() ?? 'light'];
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheetRoot}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: colours.background }]}>{children}</View>
      </View>
    </Modal>
  );
}

/** The week view of a plan: stages, suggestions and the grid, with the tray and notes docked below. */
export function PlannerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { plans, status, savePlan, addToCalendar } = useTermPlans();
  const colours = Colors[useColorScheme() ?? 'light'];
  const [panel, setPanel] = useState<Panel>(null);
  const [note, setNote] = useState<Note | null>(null);
  // The ref stops a second press before the re-render; the state turns the buttons off.
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  // Dismissed suggestions belong to the step they were dismissed in.
  const [dismissed, setDismissed] = useState<{ step: string; keys: string[] }>({ step: '', keys: [] });
  const plan = plans.find(p => p.id === id);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/term'));

  if (!plan) {
    if (status.state === 'loading') {
      return (
        <View style={[styles.centre, { backgroundColor: colours.background }]}>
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

  /** Runs one action at a time, with the buttons off while it runs. */
  const exclusive = async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNote(null);
    try {
      await action();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  /** Every change goes through here; on failure the stored doc, still on screen, is unchanged. Closes any sheet. */
  const save = (next: TermPlanDoc) =>
    exclusive(async () => {
      let ok = false;
      try {
        ok = await savePlan(plan.id, next);
      } catch {
        ok = false;
      }
      setPanel(null);
      if (!ok) setNote({ tone: 'error', text: SAVE_FAILED });
    });

  const swap = (placementId: string, sessionId: string) => {
    const next = swapPlacement(doc, placementId, sessionId, newUuid());
    if (next) void save(next);
  };

  const dismiss = (s: Suggestion) => setDismissed({ step: currentKey, keys: [...hidden, suggestionKey(s)] });

  const runAddToCalendar = () =>
    exclusive(async () => {
      let result: Awaited<ReturnType<typeof addToCalendar>>;
      try {
        result = await addToCalendar(plan.id);
      } catch {
        result = { ok: false, message: CALENDAR_FAILED };
      }
      setPanel(null);
      setNote(
        result.ok
          ? { tone: 'info', text: `Added ${result.added}, removed ${result.removed}.` }
          : { tone: 'error', text: result.message },
      );
    });

  const sessions = sessionById(doc);
  const toAdd = doc.placements.filter(p => {
    const entry = sessions.get(p.sessionId);
    return entry !== undefined && firstDateOn(doc.startDate, doc.endDate, entry.session.weekday) !== null;
  }).length;
  const clashes = placedProblems(doc).filter(p => p.kind === 'clash').length;
  const trayEntry = panel?.kind === 'tray' ? sessions.get(panel.sessionId) : undefined;
  const close = () => setPanel(null);

  return (
    <View style={[styles.screen, { backgroundColor: colours.background }]}>
      <ScrollView style={styles.main} contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>
          {`Term ${plan.term} ${plan.year}`}
        </Text>

        <StageBar
          doc={doc}
          busy={busy}
          onConfirm={() => void save(confirmStep(doc, newUuid))}
          onWorkOutAgain={() => void save(workOutAgain(doc, newUuid))}
          onReplan={(s: Step) => void save(replan(doc, s))}
        />
        {doc.started ? (
          <TextButton text="Add to calendar" strong disabled={busy} onPress={() => setPanel({ kind: 'calendar' })} />
        ) : null}

        {suggestions.map(s => (
          <SuggestionCard
            key={suggestionKey(s)}
            suggestion={s}
            busy={busy}
            onAccept={() => void save(acceptSuggestion(doc, s, newUuid))}
            onDismiss={() => dismiss(s)}
          />
        ))}

        <WeekGrid doc={doc} onBlockPress={placementId => setPanel({ kind: 'block', placementId })} />

      </ScrollView>

      <View style={styles.dock}>
        {note ? (
          <View style={styles.note}>
            <Notice tone={note.tone}>{note.text}</Notice>
          </View>
        ) : null}
        <Tray doc={doc} onSessionPress={sessionId => setPanel({ kind: 'tray', sessionId })} />
      </View>

      {panel?.kind === 'block' ? (
        <Sheet onClose={close}>
          <BlockMenu
            key={panel.placementId}
            doc={doc}
            placementId={panel.placementId}
            busy={busy}
            onSwap={sessionId => swap(panel.placementId, sessionId)}
            onRemove={() => void save(unplace(doc, panel.placementId))}
            onClose={close}
          />
        </Sheet>
      ) : null}

      {panel?.kind === 'tray' && trayEntry ? (
        <Sheet onClose={close}>
          <Text style={[styles.panelTitle, { color: colours.text }]}>
            {`${trayEntry.group.name} (${trayEntry.child.name}) · ${sessionTime(trayEntry.session)}`}
          </Text>
          <TextButton text="Add to planner" disabled={busy} onPress={() => void save(place(doc, panel.sessionId, newUuid()))} />
          <TextButton text="Cancel" onPress={close} />
        </Sheet>
      ) : null}

      {panel?.kind === 'calendar' ? (
        <Sheet onClose={close}>
          <Text style={[styles.panelTitle, { color: colours.text }]}>
            {`Add ${plural(toAdd, 'session', 'sessions')} to the calendar?`}
          </Text>
          {clashes > 0 ? (
            <Text style={[styles.warning, { color: colours.text }]}>
              {`${plural(clashes, 'clash', 'clashes')} still on the plan. Add anyway?`}
            </Text>
          ) : null}
          <TextButton text="Add" strong disabled={busy} onPress={() => void runAddToCalendar()} />
          <TextButton text="Cancel" onPress={close} />
        </Sheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  main: { flex: 1 },
  content: { padding: 16, paddingBottom: 24 },
  title: { fontSize: 22, fontWeight: 'bold', color: BLUE, marginBottom: 8 },
  dock: { flexShrink: 0 },
  note: { paddingHorizontal: 16, paddingTop: 8 },
  panelTitle: { fontSize: 16, fontWeight: '700' },
  warning: { fontSize: 14, marginTop: 4 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { borderTopLeftRadius: 12, borderTopRightRadius: 12, padding: 16, paddingBottom: 32 },
});
