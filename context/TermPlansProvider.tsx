import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { newUuid } from '@/lib/events/ids';
import type { EventInput, EventRecord } from '@/lib/events/rows';
import type { KeyValueStorage } from '@/lib/events/store';
import { INITIAL_STATUS, SyncEngine, type SyncEngineLike, type SyncEngineOptions, type SyncStatus } from '@/lib/events/syncEngine';
import { termPlansAdapter } from '@/lib/term/adapter';
import { planCalendar } from '@/lib/term/calendarSync';
import { emptyDoc, isEditable } from '@/lib/term/doc';
import type { TermPlanRow } from '@/lib/term/rows';
import type { TermNumber } from '@/lib/term/termDates';
import type { TermPlanDoc, TermPlanRecord } from '@/lib/term/types';

import { useAuth } from './AuthProvider';
import { useEvents } from './EventsProvider';
import { useFamily } from './FamilyProvider';

export type AddToCalendarResult = { ok: true; added: number; removed: number } | { ok: false; message: string };

export type TermPlansValue = {
  /** Plans not deleted, newest year and term first. */
  plans: TermPlanRecord[];
  status: SyncStatus;
  /** The new plan's id, or null if it couldn't be stored on the phone. */
  createPlan: (year: number, term: TermNumber, doc?: TermPlanDoc) => Promise<string | null>;
  /** True once stored on the phone. False for a plan that's gone or that this version can't edit. */
  savePlan: (id: string, doc: TermPlanDoc) => Promise<boolean>;
  deletePlan: (id: string) => Promise<boolean>;
  /** Bring the calendar in step with the plan, then remember what it made. */
  addToCalendar: (id: string) => Promise<AddToCalendarResult>;
};

export type TermEngineOptions = SyncEngineOptions<TermPlanRecord, TermPlanRow>;

const SAVE_FAILED = "Couldn't save. Try again.";
const PLAN_DELETED = 'This plan was deleted.';
const PLAN_NEWER = 'Update Plan-Me to open this plan.';

const TermPlansContext = createContext<TermPlansValue | null>(null);

const defaultCreateEngine = (options: TermEngineOptions): SyncEngineLike<TermPlanRecord> => new SyncEngine(options);

const newestFirst = (a: TermPlanRecord, b: TermPlanRecord): number =>
  b.year - a.year || b.term - a.term || a.id.localeCompare(b.id);

/** A plan-made event as the event form would pass it, keeping its id, series and who sees it. */
const toEventInput = (r: EventRecord): EventInput => ({
  id: r.id,
  dateKey: r.dateKey,
  name: r.name,
  startTime: r.startTime,
  endTime: r.endTime,
  people: r.people,
  occurrenceId: r.occurrenceId,
  repeat: r.repeat,
  visibility: r.visibility,
  memberIds: r.memberIds,
});

type Props = {
  children: React.ReactNode;
  storage?: KeyValueStorage;
  createEngine?: (options: TermEngineOptions) => SyncEngineLike<TermPlanRecord>;
};

/** The signed-in user's term plans, kept on the phone first and synced like events. */
export function TermPlansProvider({ children, storage = AsyncStorage, createEngine = defaultCreateEngine }: Props) {
  const { client, user, session } = useAuth();
  const { records: eventRecords, saveEventChanges, registerForget } = useEvents();
  const { family } = useFamily();
  const userId = user?.id ?? null;
  const accessToken = session?.access_token ?? null;
  const inFamily = family !== null;

  // As in EventsProvider: state is tagged with its user so a stopped engine can't show another user's plans.
  const [engineState, setEngineState] = useState<{
    userId: string | null;
    records: Record<string, TermPlanRecord>;
    status: SyncStatus;
  }>({ userId: null, records: {}, status: INITIAL_STATUS });
  const sameUser = engineState.userId === userId;
  const records = useMemo(() => (sameUser ? engineState.records : {}), [sameUser, engineState.records]);
  const status = sameUser ? engineState.status : INITIAL_STATUS;

  const engineRef = useRef<SyncEngineLike<TermPlanRecord> | null>(null);
  const tokenRef = useRef(accessToken);
  tokenRef.current = accessToken;
  const recordsRef = useRef(records);
  recordsRef.current = records;
  const eventRecordsRef = useRef(eventRecords);
  eventRecordsRef.current = eventRecords;
  const inFamilyRef = useRef(inFamily);
  inFamilyRef.current = inFamily;

  // One engine per signed-in user. Sign-out and account deletion clear its storage too.
  useEffect(() => {
    setEngineState({ userId: null, records: {}, status: INITIAL_STATUS });
    if (!userId) return;
    const engine = createEngine({
      client,
      userId,
      storage,
      canSync: tokenRef.current !== null,
      adapter: termPlansAdapter,
      onChange: (next, nextStatus) => setEngineState({ userId, records: next, status: nextStatus }),
    });
    engineRef.current = engine;
    const unregister = registerForget(() => engine.clearLocalData());
    void engine.start();
    return () => {
      engine.stop();
      unregister();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, [client, userId, storage, createEngine, registerForget]);

  // A session arrived or was refreshed: changes can go out now.
  useEffect(() => {
    engineRef.current?.setCanSync(accessToken !== null);
  }, [accessToken]);

  // Joining or leaving a family changes which shared plans this user can see: fetch them all again.
  const familyId = family?.id ?? null;
  const familyIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const previous = familyIdRef.current;
    familyIdRef.current = familyId;
    if (previous !== undefined && previous !== familyId) void engineRef.current?.sync(true);
  }, [familyId]);

  // Back in the foreground: catch up.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void engineRef.current?.sync(true);
    });
    return () => subscription.remove();
  }, []);

  const createPlan = useCallback(
    async (year: number, term: TermNumber, doc?: TermPlanDoc): Promise<string | null> => {
      const engine = engineRef.current;
      if (!userId || !engine) return null;
      const id = newUuid();
      const plan: TermPlanRecord = {
        id,
        ownerId: userId,
        visibility: inFamilyRef.current ? 'shared' : 'personal',
        year,
        term,
        doc: doc ?? emptyDoc(year, term),
        updatedAt: null,
      };
      return (await engine.create([plan])) ? id : null;
    },
    [userId],
  );

  const savePlan = useCallback(async (id: string, doc: TermPlanDoc): Promise<boolean> => {
    const engine = engineRef.current;
    const existing = recordsRef.current[id];
    if (!engine || !existing || !isEditable(existing)) return false;
    return engine.apply({ remove: [], update: [{ ...existing, doc }], create: [] });
  }, []);

  const deletePlan = useCallback(async (id: string): Promise<boolean> => {
    const engine = engineRef.current;
    if (!engine || !(id in recordsRef.current)) return false;
    return engine.apply({ remove: [id], update: [], create: [] });
  }, []);

  const addToCalendar = useCallback(
    async (id: string): Promise<AddToCalendarResult> => {
      const plan = recordsRef.current[id];
      if (!plan) return { ok: false, message: PLAN_DELETED };
      if (!isEditable(plan)) return { ok: false, message: PLAN_NEWER };
      if (!userId) return { ok: false, message: SAVE_FAILED };
      const calendar = planCalendar(plan, eventRecordsRef.current, userId, inFamilyRef.current);
      const stored = await saveEventChanges({
        remove: calendar.changes.remove,
        update: [],
        create: calendar.changes.create.map(toEventInput),
      });
      if (!stored) return { ok: false, message: SAVE_FAILED };
      // Remember what was made only once the events are stored. Edits made meanwhile are kept.
      const latest = recordsRef.current[id];
      const doc = latest && isEditable(latest) ? latest.doc : plan.doc;
      if (!(await savePlan(id, { ...doc, synced: calendar.synced }))) return { ok: false, message: SAVE_FAILED };
      return { ok: true, added: calendar.added, removed: calendar.removed };
    },
    [userId, saveEventChanges, savePlan],
  );

  const plans = useMemo(() => Object.values(records).sort(newestFirst), [records]);
  const value = useMemo(
    () => ({ plans, status, createPlan, savePlan, deletePlan, addToCalendar }),
    [plans, status, createPlan, savePlan, deletePlan, addToCalendar],
  );
  return <TermPlansContext.Provider value={value}>{children}</TermPlansContext.Provider>;
}

export function useTermPlans(): TermPlansValue {
  const value = useContext(TermPlansContext);
  if (!value) throw new Error('useTermPlans must be used inside <TermPlansProvider>');
  return value;
}
