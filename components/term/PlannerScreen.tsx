import { router, useLocalSearchParams } from 'expo-router';
import React, { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Notice } from '@/components/auth/Notice';
import { BLUE } from '@/components/auth/styles';
import { Colors } from '@/constants/theme';
import { useAuth } from '@/context/AuthProvider';
import { useEvents } from '@/context/EventsProvider';
import { useFamily } from '@/context/FamilyProvider';
import { useTermPlans } from '@/context/TermPlansProvider';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { newUuid } from '@/lib/events/ids';
import { planCalendar } from '@/lib/term/calendarSync';
import { isEditable, place, placedSessionIds, replace, sessionById, unplace } from '@/lib/term/doc';
import { acceptSuggestion, confirmStep, currentStep, groupsOf, movableGroupsFor, replan, workOutAgain, type Step } from '@/lib/term/stages';
import { suggest, type Suggestion } from '@/lib/term/suggest';
import type { TermPlanDoc, TermPlanRecord } from '@/lib/term/types';

import { sessionTime } from './Block';
import { BlockMenu } from './BlockMenu';
import { DragGhost, Draggable } from './DragLayer';
import { SAVE_FAILED } from './NewPlanForm';
import { Message } from './PlanEditor';
import { StageBar, stepKey } from './StageBar';
import { SuggestionCard } from './SuggestionCard';
import { TextButton } from './TextButton';
import { Tray } from './Tray';
import { placedProblems, WeekGrid } from './WeekGrid';
import { useDragDrop } from './useDragDrop';

export const CALENDAR_FAILED = "Couldn't add to the calendar. Try again.";

type Panel = { kind: 'block'; placementId: string } | { kind: 'tray'; sessionId: string } | { kind: 'calendar' } | null;

type Note = { tone: 'error' | 'info'; text: string };

const suggestionKey = (s: Suggestion) => `${s.placementId}>${s.toSessionId}`;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const UP_TO_DATE = 'The calendar is already up to date.';

/** The calendar sheet's question for what Add to calendar would change, or null when nothing would. */
function calendarQuestion(added: number, removed: number): string | null {
  const events = (n: number) => plural(n, 'event', 'events');
  if (added > 0 && removed > 0) return `Add ${events(added)} and remove ${removed} from the calendar?`;
  if (added > 0) return `Add ${events(added)} to the calendar?`;
  if (removed > 0) return `Remove ${events(removed)} from the calendar?`;
  return null;
}

/** What Add to calendar did, in the same unit as the question. */
function calendarResult(added: number, removed: number): string {
  const events = (n: number) => plural(n, 'event', 'events');
  if (added > 0 && removed > 0) return `Added ${events(added)} and removed ${removed}.`;
  if (added > 0) return `Added ${events(added)}.`;
  if (removed > 0) return `Removed ${events(removed)}.`;
  return UP_TO_DATE;
}

/** The least space below a sheet's last button; more where the home indicator needs it. */
const SHEET_BOTTOM = 32;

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
  const { bottom } = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheetRoot}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={styles.backdrop} onPress={onClose} />
        <View
          testID="sheet"
          style={[styles.sheet, { backgroundColor: colours.background, paddingBottom: Math.max(SHEET_BOTTOM, bottom + 16) }]}
        >
          {children}
        </View>
      </View>
    </Modal>
  );
}

/** The planner for the plan in the route, or why it can't be shown. */
export function PlannerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { plans, status } = useTermPlans();
  const colours = Colors[useColorScheme() ?? 'light'];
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
  return <Planner plan={plan} />;
}

/** The week view of a plan: stages, suggestions and the grid, with the tray and notes docked below. */
function Planner({ plan }: { plan: TermPlanRecord & { doc: TermPlanDoc } }) {
  const { savePlan, addToCalendar } = useTermPlans();
  const { records: eventRecords } = useEvents();
  const { user } = useAuth();
  const { family } = useFamily();
  const colours = Colors[useColorScheme() ?? 'light'];
  const insets = useSafeAreaInsets();
  const [panel, setPanel] = useState<Panel>(null);
  const [note, setNote] = useState<Note | null>(null);
  // The ref stops a second press before the re-render; the state turns the buttons off.
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  // Dismissed suggestions belong to the step they were dismissed in.
  const [dismissed, setDismissed] = useState<{ step: string; keys: string[] }>({ step: '', keys: [] });
  const doc = plan.doc;
  const drag = useDragDrop(doc, next => void save(next), busy);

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

  /** Closes the sheet an action started from, unless another one has been opened since. */
  const closeIfStill = (from: Panel) => setPanel(open => (open === from ? null : open));

  /** Every change goes through here; on failure the stored doc, still on screen, is unchanged. Closes the sheet it came from. */
  const save = (next: TermPlanDoc) => {
    const from = panel;
    return exclusive(async () => {
      let ok = false;
      try {
        ok = await savePlan(plan.id, next);
      } catch {
        ok = false;
      }
      closeIfStill(from);
      if (!ok) setNote({ tone: 'error', text: SAVE_FAILED });
    });
  };

  const swap = (placementId: string, sessionId: string) => {
    const next = swapPlacement(doc, placementId, sessionId, newUuid());
    if (next) void save(next);
  };

  const dismiss = (s: Suggestion) => setDismissed({ step: currentKey, keys: [...hidden, suggestionKey(s)] });

  const runAddToCalendar = () => {
    const from = panel;
    return exclusive(async () => {
      let result: Awaited<ReturnType<typeof addToCalendar>>;
      try {
        result = await addToCalendar(plan.id);
      } catch {
        result = { ok: false, message: CALENDAR_FAILED };
      }
      closeIfStill(from);
      setNote(
        result.ok
          ? { tone: 'info', text: calendarResult(result.added, result.removed) }
          : { tone: 'error', text: result.message },
      );
    });
  };

  const sessions = sessionById(doc);
  // Only worked out while the sheet is open: it's what Add to calendar would change now.
  const preview = panel?.kind === 'calendar' ? planCalendar(plan, eventRecords, user?.id ?? '', family !== null) : null;
  const question = preview ? calendarQuestion(preview.added, preview.removed) : null;
  const clashes = placedProblems(doc).filter(p => p.kind === 'clash').length;
  const trayEntry = panel?.kind === 'tray' ? sessions.get(panel.sessionId) : undefined;
  const close = () => setPanel(null);
  const dragging = drag.lifted !== null;

  return (
    <View ref={drag.ref('root')} collapsable={false} style={[styles.screen, { backgroundColor: colours.background }]}>
      <View ref={drag.ref('viewport')} collapsable={false} style={styles.main}>
        <ScrollView scrollEnabled={!dragging} contentContainerStyle={styles.content}>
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

          <View ref={drag.ref('grid')} collapsable={false}>
            <WeekGrid
              doc={doc}
              scrollEnabled={!dragging}
              onBlockPress={placementId => setPanel({ kind: 'block', placementId })}
              renderBlock={(block, element) => (
                <Draggable drag={drag} from="grid" id={block.placementId} label={`${block.group.name} (${block.child.name})`} style={styles.fill}>
                  {element}
                </Draggable>
              )}
            />
          </View>
        </ScrollView>
      </View>

      <View testID="planner-dock" style={[styles.dock, { paddingBottom: insets.bottom }]}>
        {note ? (
          <View style={styles.note}>
            <Notice tone={note.tone}>{note.text}</Notice>
          </View>
        ) : null}
        <View ref={drag.ref('tray')} collapsable={false}>
          <Tray
            doc={doc}
            scrollEnabled={!dragging}
            onSessionPress={sessionId => setPanel({ kind: 'tray', sessionId })}
            renderSession={({ session, group, child }, element) => (
              <Draggable drag={drag} from="tray" id={session.id} label={`${group.name} (${child.name})`}>
                {element}
              </Draggable>
            )}
          />
        </View>
      </View>

      <DragGhost drag={drag} />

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
          <Text style={[styles.panelTitle, { color: colours.text }]}>{question ?? UP_TO_DATE}</Text>
          {question && preview && preview.added > 0 && clashes > 0 ? (
            <Text style={[styles.warning, { color: colours.text }]}>
              {`${plural(clashes, 'clash', 'clashes')} still on the plan. Add anyway?`}
            </Text>
          ) : null}
          {question && preview ? (
            <TextButton text={preview.added > 0 ? 'Add' : 'Remove'} strong disabled={busy} onPress={() => void runAddToCalendar()} />
          ) : null}
          <TextButton text={question ? 'Cancel' : 'OK'} onPress={close} />
        </Sheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  main: { flex: 1 },
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 24 },
  title: { fontSize: 22, fontWeight: 'bold', color: BLUE, marginBottom: 8 },
  dock: { flexShrink: 0 },
  note: { paddingHorizontal: 16, paddingTop: 8 },
  panelTitle: { fontSize: 16, fontWeight: '700' },
  warning: { fontSize: 14, marginTop: 4 },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { borderTopLeftRadius: 12, borderTopRightRadius: 12, padding: 16 },
});
