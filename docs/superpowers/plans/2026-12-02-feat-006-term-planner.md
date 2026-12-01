# School Term Planner (FEAT-006) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Term tab where a parent enters children's activity groups for a school term, the app works out the best weekly timetable level by level (High, Medium, Low), the parent adjusts it by drag and drop or a tap menu, and "Add to calendar" puts the chosen sessions on the shared calendar.

**Architecture:** All planning logic is pure TypeScript in `lib/term/` (model, validation, evaluation, search, suggestions, staging, calendar sync), fully unit-tested. Plans are one `public.term_plans` row each holding a versioned JSON doc, synced offline-first by the existing `SyncEngine`, generalised over a table adapter so events keep their behaviour. A `TermPlansProvider` exposes plans; screens under `app/term/` and `components/term/` render them.

**Tech Stack:** Expo SDK 54, expo-router 6, React Native 0.81, React 19.1, TypeScript strict, Supabase (Postgres, RLS, Realtime, pgTAP), Jest (jest-expo) + React Native Testing Library, react-native-gesture-handler ~2.28, react-native-reanimated ~4.1.

**Spec:** [docs/superpowers/specs/2026-12-02-term-planner-design.md](../specs/2026-12-02-term-planner-design.md). Read it before starting any task; section numbers below refer to it.

## Global Constraints

- Read https://docs.expo.dev/versions/v54.0.0/ (and its gesture-handler / reanimated pages) before writing Expo code. No new npm dependency is expected; adding one needs the user's OK.
- TypeScript strict; `npm test` and `npm run typecheck` pass at the end of every task. `npm run lint` stays clean.
- TZ is Pacific/Auckland (Jest already sets it). Screens show dates as dd/mm/yyyy and times via `formatClock` (`lib/dates.ts`), NZ English copy.
- Offline-first: every user change is stored on the phone first, then synced; latest save wins.
- Never read `.env` files; never log tokens or passwords; only the publishable key in the app.
- Never push the seed; don't run `.github/workflows/release.yml`. Migrations reach prod only through that workflow.
- Commits as `Beryl Sheng <40646590+berylsheng@users.noreply.github.com>` (check `git config user.email` first), messages prefixed `FEAT-006:` and ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. The repo is public: no employer references.
- Anti-goals (spec): the app never moves a confirmed placement without Accept; a session never changes its day or time; plan sync never touches events the plan didn't make; clashes never block placing.

## Review Focus

1. **Re-adding a removed session after Add to calendar** — the new events must appear, not collide with the soft-deleted rows. Covered by placement ids feeding the deterministic ids (Task 6 test `re-adding a removed session makes new event ids`).
2. **Editing a session's time after its group was placed** — the placement stays and moves with the session; the next Add to calendar recreates that series. Task 6 test `a changed session recreates its series`; Task 2 test `editing a session keeps its placement`.
3. **Removing a child or group that has placements and synced events** — placements go, and the next Add to calendar deletes those series. Task 2 test `removing a group drops its placements`; Task 6 test `a removed placement deletes its series`.
4. **A plan doc from a newer app version (`v: 2`) or a damaged doc arriving by Realtime** — shown read-only, never overwritten, never crashes. Task 2 test `unknown version is kept read-only`; Task 8 test `a newer plan is not editable`.
5. **Term dates edited so start is after end, or a session whose weekday never falls in the term** — save is blocked with a message; a session with no date in range makes no events. Task 2 test `start after end is a problem`; Task 6 test `no date in range makes no series`.

---

## File structure

**Create**
- `lib/term/types.ts`: the doc and record types.
- `lib/term/doc.ts`: `isTermPlanDoc`, `emptyDoc` and the edit helpers (children, groups, sessions, placements).
- `lib/term/validation.ts`: field problems.
- `lib/term/termDates.ts`: the built-in table and `defaultTermDates`.
- `lib/term/uuidv5.ts`: SHA-1 and UUIDv5.
- `lib/term/evaluate.ts`: overlap, clash, short gap, score and compare.
- `lib/term/solve.ts`: the search and the fallback.
- `lib/term/suggest.ts`: suggestions.
- `lib/term/stages.ts`: the staging state machine.
- `lib/term/calendarSync.ts`: the doc and records to `EventChanges`.
- `lib/term/rows.ts`, `lib/term/adapter.ts`: the table mapping for the sync engine.
- `lib/sync/adapter.ts`: the `SyncAdapter<Rec, Row>` interface. Events get `lib/events/adapter.ts`.
- `supabase/migrations/20261202120000_term_plans.sql`, `supabase/tests/database/006-term-plans.test.sql`.
- `context/TermPlansProvider.tsx`.
- `app/(tabs)/term.tsx`, `app/term/new.tsx`, `app/term/[id]/index.tsx` (entry), `app/term/[id]/planner.tsx`.
- `components/term/*`: `PlanList`, `NewPlanForm`, `PlanEditor`, `ChildForm`, `GroupForm`, `SessionRow`, `PlannerScreen`, `WeekGrid`, `Block`, `Tray`, `StageBar`, `SuggestionCard`, `BlockMenu`, `useDragDrop.ts`.
- Tests next to each under `__tests__/`.

**Modify**
- `lib/events/syncEngine.ts`, `outbox.ts`, `store.ts`, `pull.ts`, `merge.ts`: make them generic over the adapter, keeping the event-specific exports.
- `app/(tabs)/_layout.tsx` (the Term tab), `components/ui/icon-symbol.tsx` (map `calendar.badge.clock` to `event-note`), `app/_layout.tsx` (the provider).
- `context/EventsProvider.tsx`: sign-out and account deletion also clear term plans, through a small hook, see Task 8.
- `supabase/migrations`: a new migration updates `_remove_from_family` and `delete_account` for term plans. Previous migrations are never edited.
- Docs: `docs/specs/features.md`, `docs/specs/architecture.md`, `docs/registry/FEAT-006-term-planner.md`, `docs/registry/INDEX.md`, `CHANGELOG.md`.

---

### Task 1: Term dates and UUIDv5

**Files:**
- Create: `lib/term/termDates.ts`, `lib/term/uuidv5.ts`
- Test: `lib/term/__tests__/termDates.test.ts`, `lib/term/__tests__/uuidv5.test.ts`

**Interfaces:**
- Produces: `type TermNumber = 1 | 2 | 3 | 4`; `TERM_DATES: Record<number, Record<TermNumber, { start: string; end: string }>>`; `defaultTermDates(year: number, term: TermNumber): { start: string; end: string } | null` (dates `yyyy-mm-dd`); `uuidV5(name: string, namespace?: string): string`; `TERM_NAMESPACE` (a fixed v4 uuid constant you pick once).

- [ ] **Step 1: Write failing tests.** Each row of the spec's section 6 table is asserted, e.g. `expect(defaultTermDates(2027, 1)).toEqual({ start: '2027-02-03', end: '2027-04-09' })`, `defaultTermDates(2028, 4)` → `{ start: '2028-10-16', end: '2028-12-15' }`, `defaultTermDates(2026, 2)` → `{ start: '2026-04-20', end: '2026-07-03' }`, and `defaultTermDates(2029, 1)` → `null`. For UUIDv5, the RFC 4122 vector: `uuidV5('www.example.com', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')` → `'2ed6657d-e927-568b-95e1-2665a8aea6a2'`. The result passes `isUuid` and is the same on every call.
- [ ] **Step 2: Run** `npx jest lib/term/__tests__/termDates.test.ts lib/term/__tests__/uuidv5.test.ts`. Expected: FAIL, the modules aren't found.
- [ ] **Step 3: Implement.** Copy the table verbatim from spec section 6. UUIDv5 uses a pure-TS SHA-1 over UTF-8 bytes (no native crypto; it must run under Hermes and Jest), with version nibble 5 and variant 10.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit** `FEAT-006: Add built-in NZ term dates and UUIDv5`.

### Task 2: Plan model, doc validation and edit helpers

**Files:**
- Create: `lib/term/types.ts`, `lib/term/doc.ts`, `lib/term/validation.ts`
- Test: `lib/term/__tests__/doc.test.ts`, `lib/term/__tests__/validation.test.ts`

**Interfaces:**
- Consumes: `TermNumber`, `defaultTermDates` (Task 1); `normaliseTag`, `tagProblem` (`lib/family/validation.ts`); `isDateKey` (`lib/events/repeat.ts`).
- Produces (`types.ts`):
  ```ts
  export type Priority = 'high' | 'medium' | 'low';
  export const PRIORITIES: readonly Priority[] = ['high', 'medium', 'low'];
  export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7; // Mon = 1
  export type Session = { id: string; weekday: Weekday; start: string; end: string; location?: string }; // 'HH:mm'
  export type Group = { id: string; childId: string; name: string; priority: Priority; pick: number | null /* null = all */; sessions: Session[] };
  export type Child = { id: string; name: string; tag: string; colour: number };
  export type Placement = { id: string; sessionId: string };
  export type Confirmation = { level: Priority; childId: string | null /* null in 'together' */ };
  export type PlanMode = 'together' | 'oneByOne';
  export type SyncLink = { seriesId: string; fingerprint: string };
  export type TermPlanDoc = {
    v: 1; startDate: string; endDate: string; mode: PlanMode; allowApart: boolean;
    children: Child[]; groups: Group[]; placements: Placement[];
    started: boolean; confirmed: Confirmation[]; childOrder: string[];
    synced: Record<string /* placementId */, SyncLink>;
  };
  export type TermPlanRecord = {
    id: string; ownerId: string | null; visibility: 'personal' | 'shared';
    year: number; term: TermNumber; doc: TermPlanDoc | unknown /* unknown = newer/damaged, read-only */;
    updatedAt: string | null;
  };
  ```
  A placement gets a fresh id each time it's placed. That id feeds the event ids (Task 6), so re-adding a session makes new events. This replaces the spec's `placed: sessionId[]` with the same meaning.
- Produces (`doc.ts`): `isTermPlanDoc(v: unknown): v is TermPlanDoc`; `isEditable(r: TermPlanRecord): r is TermPlanRecord & { doc: TermPlanDoc }`; `emptyDoc(year, term): TermPlanDoc` (dates from `defaultTermDates`, `''` when null; mode `'together'`; `allowApart: false`); `sessionById(doc): Map<string, { session: Session; group: Group; child: Child }>`; `placedSessionIds(doc): Set<string>`. Pure edit helpers, each `(doc, …) => TermPlanDoc`, with ids passed in so the helpers stay deterministic:
  - `upsertChild(doc, child)`, `removeChild(doc, childId)` (also removes its groups, placements, confirmations and its `childOrder` entry)
  - `upsertGroup(doc, group)` (keeps placements whose session ids still exist), `removeGroup(doc, groupId)`
  - `place(doc, sessionId, placementId)` (no-op when it's already placed), `unplace(doc, placementId)`, `replace(doc, targetPlacementId, sessionId, placementId)`
  - `nextColour(doc): number` (the smallest colour index not in use, in palette order)
- Produces (`validation.ts`): `childProblems(child, doc, memberTags: readonly string[]): { name?: string; tag?: string }`, `groupProblems(group): { name?: string; pick?: string; sessions?: string; bySession: Record<string, string> }`, `datesProblem(start, end): string | null`. The copy is fixed:
  - name over 40: `"Use 40 characters or fewer."`
  - group name over 60: `"Use 60 characters or fewer."`
  - a blank name: `"Enter a name."`
  - a duplicate tag: `"Another child or family member already uses @XX."`
  - pick out of range: `"Pick from 1 to N−1."` (with the real numbers)
  - no sessions: `"Add at least one session."`
  - end not after start: `"End must be after start."`
  - duplicate sessions: `"This session is already in the group."`
  - location over 60: `"Use 60 characters or fewer."`
  - start not before end: `"The term must start before it ends."`
  - a date that isn't real or is missing: `"Enter a date."`

- [ ] **Step 1: Write failing tests.**
  - `isTermPlanDoc` accepts `emptyDoc(2027, 2)` and a JSON round trip of a full doc. It rejects `{ v: 2 }`, a missing field, a bad weekday (8), `start: '9:00'`, and a pick that isn't an integer.
  - `unknown version is kept read-only`: `isEditable({ …, doc: { v: 2 } })` is false.
  - `removing a group drops its placements`.
  - `removeChild` removes that child's groups, placements, confirmations and `childOrder` entry.
  - `editing a session keeps its placement`: change a placed session's start time with `upsertGroup`, and the placement keeps the same id.
  - `place` twice is a no-op.
  - `replace` removes the target and adds the new one.
  - One test per validation message above.
  - `start after end is a problem`: `datesProblem('2027-05-01', '2027-04-01')` → `"The term must start before it ends."`.
- [ ] **Step 2: Run** `npx jest lib/term/__tests__/doc.test.ts lib/term/__tests__/validation.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** in the three files, using the signatures above.
- [ ] **Step 4: Run.** Expected: PASS. Then run `npm run typecheck`.
- [ ] **Step 5: Commit** `FEAT-006: Add term plan model, validation and edit helpers`.

### Task 3: Evaluating a timetable

**Files:**
- Create: `lib/term/evaluate.ts`
- Test: `lib/term/__tests__/evaluate.test.ts`

**Interfaces:**
- Consumes: the types (Task 2).
- Produces:
  ```ts
  export type Slot = { sessionId: string; childId: string; weekday: Weekday; start: number; end: number /* minutes */; place: string | null /* normalised */ };
  export type Problem = { kind: 'clash' | 'gap'; a: string; b: string /* sessionIds, a < b */ };
  export type Score = { clashes: number; days: number; travel: number; earliness: number; key: string };
  export function normalisePlace(location?: string): string | null; // trim, collapse spaces, lower-case; '' → null
  export function toSlot(session: Session, childId: string): Slot;
  export function problems(slots: readonly Slot[], allowApart: boolean): Problem[];
  export function score(slots: readonly Slot[], allowApart: boolean): Score;
  export function compareScores(x: Score, y: Score): number; // < 0 means x is better
  ```
  Rules (spec section 3.1–3.2):
  - **Overlap** is `a.start < b.end && b.start < a.end` on the same weekday.
  - **A clash** is an overlap for the same child, or for different children when `!allowApart` and the places differ (a null place differs from everything).
  - **A gap** is two slots on the same weekday with `0 <= gap < 30` minutes and different places, for the same child (or for any children when `!allowApart`), that don't overlap.
  - **`days`** is the number of distinct weekdays.
  - **`travel`** counts location changes. For each child (and across all children when `!allowApart`), sort that day's slots by start and count each consecutive pair whose places differ. Each gap adds 1.
  - **`earliness`** is the sum of starts.
  - **`key`** is the sorted session ids joined, for the final tie-break.
  - **`compareScores`** compares clashes, then days, then travel, then earliness, then key.

- [ ] **Step 1: Write failing tests.**
  - Touching times (16:00–17:00 and 17:00–18:00) don't overlap.
  - The same child overlapping is a clash.
  - Different children at `'Pool'` and `' pool '` overlapping is fine.
  - Different children at different places overlapping is a clash with `allowApart` false and fine with it true.
  - A missing location counts as different.
  - A gap of 29 minutes between different places is a `gap`, and 30 is not.
  - A gap at the same place is not a gap.
  - `days` counts distinct weekdays across children.
  - `travel`: Pool, Pool, Studio on one day gives 1; Pool, Studio, Pool gives 2.
  - In `compareScores`, fewer clashes beats fewer days, fewer days beats less travel, less travel beats earlier, and equal scores tie-break on key.
- [ ] **Step 2: Run** `npx jest lib/term/__tests__/evaluate.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `evaluate.ts`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `FEAT-006: Score timetables for clashes, days out and travel`.

### Task 4: Search and suggestions

**Files:**
- Create: `lib/term/solve.ts`, `lib/term/suggest.ts`
- Test: `lib/term/__tests__/solve.test.ts`, `lib/term/__tests__/suggest.test.ts`

**Interfaces:**
- Consumes: `toSlot`, `problems`, `score`, `compareScores` (Task 3); `sessionById`, `placedSessionIds` (Task 2).
- Produces:
  ```ts
  export const SEARCH_CAP = 50_000;
  /** Session ids to add so each of `groups` is complete; everything already placed counts as fixed. */
  export function solveStep(doc: TermPlanDoc, groupIds: readonly string[]): string[];
  export type Suggestion = { placementId: string; toSessionId: string; clash: Problem; text: string };
  /** At most one per clash involving a session of `groupIds`; movable = placements of `movableGroupIds` whose group has unplaced sessions. */
  export function suggest(doc: TermPlanDoc, groupIds: readonly string[], movableGroupIds: readonly string[]): Suggestion[];
  ```
  How `solveStep` works:
  - For each group, `need` is the sessions still to place. An "all" group needs every session not yet placed. A "pick N" group needs `N − placed`, chosen from its unplaced sessions. When `need` is 0, there's nothing to do.
  - The candidates are the cartesian product of each group's choices (an all group has one choice; a pick group has C(unplaced, need)). Each candidate is scored together with every placement already there, and the best by `compareScores` wins.
  - When the product is larger than `SEARCH_CAP`, take the groups in order of fewest choices first, then by id. Choose each group's best option given what's already placed plus the choices made so far.

  How `suggest` works:
  - For each clash in `problems(...)` where one side belongs to `groupIds`, try each movable placement involved in that clash (the other side) against each unplaced session of its group.
  - Keep a move when it removes that clash and doesn't increase the total clash count. Pick the best by `score`.
  - De-duplicate the moves and return at most 3, ordered by score.
  - `text` is `Move ${group.name} (${child.name}) from ${Day} ${formatClock(from.start)} to ${Day} ${formatClock(to.start)} so ${otherGroup.name} fits`, with Day as Mon…Sun.

- [ ] **Step 1: Write failing tests.**
  - Pick 1 of 3 Ballet (Tue 16:00, Wed 16:00, Thu 17:00) with Swimming fixed on Tue 15:00 at a different place: the result is the Tue session if it doesn't clash (fewest days), checking the gap and travel ordering.
  - Same location back to back is preferred over a different-location option on the same day.
  - An "all" group returns every unplaced session.
  - Sessions placed by hand before their level runs are kept, and only what's missing is added.
  - When every option clashes, the least-clashing one is still returned (clashes never block).
  - The same input gives the same output every time.
  - Above the cap, a synthetic plan with 8 groups of 6 sessions, pick 2 each, returns a valid result and completes all groups.
  - `suggest`:
    - It proposes moving High Ballet (which has an unplaced alternative) when that clears a clash with a Medium activity.
    - It never proposes moving a group with no unplaced sessions.
    - It never proposes a move that creates a new clash.
    - It gives at most one suggestion per clash.
    - Its text matches `"Move Ballet (Mia) from Tue 4:00 pm to Thu 5:00 pm so Swimming fits"`.
- [ ] **Step 2: Run** `npx jest lib/term/__tests__/solve.test.ts lib/term/__tests__/suggest.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Run.** Expected: PASS. A test also asserts the cap case runs in under 2 seconds.
- [ ] **Step 5: Commit** `FEAT-006: Work out the best timetable and suggest moves`.

### Task 5: Planning by priority (stages)

**Files:**
- Create: `lib/term/stages.ts`
- Test: `lib/term/__tests__/stages.test.ts`

**Interfaces:**
- Consumes: `solveStep`, `suggest` (Task 4); the edit helpers (Task 2).
- Produces:
  ```ts
  export type Step = { level: Priority; childId: string | null };
  export function steps(doc: TermPlanDoc): Step[];            // in order, skipping levels with no groups
  export function currentStep(doc: TermPlanDoc): Step | null;  // first step not confirmed; null when all done or !started
  export function groupsOf(doc: TermPlanDoc, step: Step): string[];
  export function movableGroupsFor(doc: TermPlanDoc, step: Step): string[]; // confirmed earlier steps' groups
  export function startPlanning(doc: TermPlanDoc, newId: () => string): TermPlanDoc; // started = true, childOrder defaulted, runs first step
  export function runStep(doc: TermPlanDoc, newId: () => string): TermPlanDoc;      // places solveStep(current) results
  export function workOutAgain(doc: TermPlanDoc, newId: () => string): TermPlanDoc; // unplace current step's placements, then runStep
  export function confirmStep(doc: TermPlanDoc, newId: () => string): TermPlanDoc;  // confirm current, then runStep for the next
  export function replan(doc: TermPlanDoc, step: Step): TermPlanDoc;
  export function acceptSuggestion(doc: TermPlanDoc, s: Suggestion, newId: () => string): TermPlanDoc;
  ```
  - **Step order.** In `'together'` mode the steps are High, Medium, Low, each with `childId: null`. In `'oneByOne'` mode, for each child in `childOrder` the steps are that child's High, Medium and Low. `childOrder` defaults to the order children were added.
  - **`replan(step)`** removes that step's confirmation and every lower-level confirmation, and unplaces the groups of those lower steps:
    - in `'together'`, for every child;
    - in `'oneByOne'`, only that child. Later children keep their placements and confirmations (the user's choice in the spec).

    The step's own placements stay for review.
  - **`acceptSuggestion`** replaces the placement (`replace`) with a new placement id and leaves confirmations as they are.

- [ ] **Step 1: Write failing tests.**
  - The step order in each mode, with empty levels skipped.
  - `startPlanning` runs the High step.
  - `confirmStep` advances and fills the next level around the fixed ones.
  - Confirming the last step makes `currentStep` null.
  - Replanning High in `'together'` clears Medium and Low.
  - In `'oneByOne'`, replanning Mia's High clears Mia's Medium and Low but keeps Jack's placements and confirmations, and a clash between them now shows in `problems`.
  - `workOutAgain` keeps the other steps' placements.
  - `movableGroupsFor` (Mia's Medium) includes Mia's confirmed High groups. For Jack's steps in oneByOne it includes all of Mia's confirmed groups.
  - Nothing moves a confirmed placement except `acceptSuggestion` and the hand helpers.
- [ ] **Step 2: Run** `npx jest lib/term/__tests__/stages.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `FEAT-006: Plan by priority level with confirm and re-plan`.

### Task 6: Add to calendar (pure)

**Files:**
- Create: `lib/term/calendarSync.ts`
- Test: `lib/term/__tests__/calendarSync.test.ts`

**Interfaces:**
- Consumes: `uuidV5`, `TERM_NAMESPACE` (Task 1); `occurrenceDates`, `addDays` (`lib/events/repeat.ts`); `EventRecord`, `newRecord` (`lib/events/rows.ts`); `EventChanges` (`lib/events/syncEngine.ts`).
- Produces:
  ```ts
  export function firstDateOn(startDate: string, endDate: string, weekday: Weekday): string | null;
  export function eventTitle(groupName: string, location?: string): string; // '<activity>' or '<activity> · <location>', ≤ 200 chars
  export function fingerprint(doc: TermPlanDoc, placement: Placement, visibility: 'personal' | 'shared'): string;
  export type CalendarPlan = { changes: EventChanges; synced: TermPlanDoc['synced']; clashes: number; added: number; removed: number };
  export function planCalendar(plan: TermPlanRecord & { doc: TermPlanDoc }, records: Readonly<Record<string, EventRecord>>, ownerId: string, inFamily: boolean): CalendarPlan;
  ```
  - **`seriesId`** is `uuidV5(`${plan.id}/${placement.id}/${fingerprint}`, TERM_NAMESPACE)`, and each event id is `uuidV5(`${seriesId}/${date}`, TERM_NAMESPACE)`.
  - **Each event** has the title from `eventTitle`, `people: [child.tag]` and `memberIds: []`. Visibility is `'shared'` when `inFamily`, else `'personal'`. It also has `occurrenceId: seriesId` and `repeat: { every: 1, unit: 'week', until: endDate }`, over the dates from `occurrenceDates(first, repeat)`.
  - **Removal** deletes `records` whose `occurrenceId === link.seriesId`. Occurrences edited out of the series are left alone.
  - **An unchanged fingerprint** produces no changes for that placement.
  - **`synced`** in the result maps exactly the current placements that have a series.

- [ ] **Step 1: Write failing tests.**
  - `firstDateOn('2027-04-27', '2027-07-02', 1)` → `'2027-05-03'`. Weekday 2 gives `'2027-04-27'`.
  - `no date in range makes no series`: a term from Tue to Wed and weekday 5 → null, and the placement is left out of `synced`.
  - Creating gives weekly dates through the end inclusive, with ids that pass `isUuid`, are stable across calls, and match for two plans with the same placements (the two-phone case).
  - `a removed placement deletes its series`, and an occurrence with a different `occurrenceId` is not touched.
  - `a changed session recreates its series`: the old ids are removed and new ids created.
  - An unchanged plan gives empty changes.
  - `re-adding a removed session makes new event ids`: unplace then place gives a new placement id and new event ids.
  - Visibility follows `inFamily`.
  - `clashes` counts problems of kind `clash`.
  - Events not made by the plan are never in `remove` or `update`.
- [ ] **Step 2: Run** `npx jest lib/term/__tests__/calendarSync.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `FEAT-006: Turn a term plan into calendar changes`.

### Task 7: Database: `term_plans`

**Files:**
- Create: `supabase/migrations/20261202120000_term_plans.sql`, `supabase/tests/database/006-term-plans.test.sql`

**Interfaces:**
- Produces: the table `public.term_plans` (columns as in spec section 7), the trigger `term_plans_guard`, the policies `term_plans_select/insert/update` (the same expressions as the events policies), the grants `select, insert, update` to authenticated, and the table in `supabase_realtime`. The checks:
  - `year between 2020 and 2100`
  - `term between 1 and 4`
  - `jsonb_typeof(doc) = 'object'`
  - `octet_length(doc::text) <= 262144`
  - `(visibility = 'shared') = (family_id is not null)`
  - `owner_id is not null or visibility = 'shared'`

  The same migration replaces `public._remove_from_family` so the last member's shared term plans become personal, alongside events. It also replaces `public.delete_account` so it deletes the caller's personal term plans. Keep every other line of both functions identical. Use `create or replace`.

- [ ] **Step 1: Write the failing pgTAP test** `006-term-plans.test.sql`, modelled on `002-events.test.sql` and using `tests.create_user` / `tests.login_as`.
  - A personal plan is seen only by its creator.
  - A shared plan is seen and updated by a family member and is invisible to an outsider.
  - Insert as another owner is refused.
  - An id change or owner change raises `id_cannot_change` / `owner_cannot_change`.
  - `term = 5`, `year = 1999` and a doc that's an array each raise `23514`.
  - A doc over 256 KB is refused.
  - Shared without a family raises `not_in_family`.
  - The last member leaving makes their shared plans personal.
  - `delete_account` removes personal plans and keeps shared ones with `owner_id` null.
  - `delete` is not granted.
- [ ] **Step 2: Run** `npm run db:start` (if not running), then `npm run db:reset` (local only), then `npm run db:test`. Expected: `006` FAILs and the others pass.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** `npm run db:reset && npm run db:test`. Expected: every file passes.
- [ ] **Step 5: Commit** `FEAT-006: Add term_plans table with family access rules`.

### Task 8: Generic sync engine, term plan sync and provider

**Files:**
- Create: `lib/sync/adapter.ts`, `lib/events/adapter.ts`, `lib/term/rows.ts`, `lib/term/adapter.ts`, `context/TermPlansProvider.tsx`
- Modify: `lib/events/syncEngine.ts`, `outbox.ts`, `store.ts`, `pull.ts`, `merge.ts`, `context/EventsProvider.tsx`, `app/_layout.tsx`
- Test: `lib/term/__tests__/rows.test.ts`, `lib/term/__tests__/syncEngine.test.ts`, `lib/term/__tests__/syncEngine.integration.test.ts`, `context/__tests__/TermPlansProvider.test.tsx`. The existing `lib/events/__tests__/*` stay unchanged and must pass.

**Interfaces:**
- Produces (`lib/sync/adapter.ts`):
  ```ts
  export type SyncAdapter<Rec extends { id: string; updatedAt: string | null }, Row extends { id: string; updated_at: string; deleted_at: string | null }> = {
    table: string; columns: string; keyPrefix: string; /* storage keys `${keyPrefix}:records|outbox|sync:${userId}`; events keep 'planme:events' etc. */
    isRecord(v: unknown): v is Rec; isRow(v: unknown): v is Row; fromRow(row: Row): Rec;
    insertPayload(r: Rec): object; updatePayload(r: Rec): object;
  };
  ```
  - `SyncEngine<Rec, Row>`, `enqueue`, `flushOutbox`, `loadUserData`, `fetchVisible` and the merge functions take the adapter. The existing event exports keep their names and signatures as wrappers bound to `eventsAdapter`. `SyncEngineOptions` gains an optional `adapter`, which defaults to events.
  - **The events storage keys must not change.** Old users' stored data must still load. The adapter carries the exact current key strings from `userKeys`.
- Produces (`lib/term/rows.ts`): `TermPlanRow`, `isTermPlanRow`, `isTermPlanRecord`, `recordFromRow`, `insertPayload`, `updatePayload`. `doc` passes through as is: an unknown or damaged doc is kept as `unknown`, so the record stays valid but read-only.
- Produces (`TermPlansProvider`):
  ```ts
  type TermPlansValue = {
    plans: TermPlanRecord[]; // not deleted, newest year/term first
    status: SyncStatus;
    createPlan(year: number, term: TermNumber, doc?: TermPlanDoc): Promise<string | null>; // id, or null if not stored
    savePlan(id: string, doc: TermPlanDoc): Promise<boolean>;
    deletePlan(id: string): Promise<boolean>;
    addToCalendar(id: string): Promise<{ ok: true; added: number; removed: number } | { ok: false; message: string }>; // planCalendar → events apply, then savePlan(synced)
  };
  export function useTermPlans(): TermPlansValue;
  ```
  - New plans are shared when `useFamily().family` is set.
  - `addToCalendar` calls `useEvents().saveEventChanges`, which needs `FormChanges`. Map `EventChanges` records to `EventInput` with visibility and memberIds set. Only when that resolves true does it save `synced`. On false it returns `{ ok: false, message: "Couldn't save. Try again." }`.
  - Order the providers in `app/_layout.tsx` as `EventsProvider` > `FamilyProvider` > `TermPlansProvider`.
  - **Sign-out and account deletion** also clear term plans. `EventsProvider` exposes `registerForget(fn: () => Promise<void>): () => void`. `TermPlansProvider` registers its `engine.clearLocalData`, and `signOutAndForget` / `deleteAccountAndForget` await every registered function where they already clear events.

- [ ] **Step 1: Write failing tests.**
  - The term rows round-trip, and a row with `doc: { v: 2 }` gives a non-editable record.
  - The term engine (using `test-utils/memoryStorage` and a fake client, as in `lib/events/__tests__/syncEngine.test.ts`) does all of these:
    - creates offline and queues
    - flushes inserts to table `term_plans`
    - treats a duplicate insert as done
    - applies a Realtime update and ignores an older one
    - stores under `planme:termplans:<userId>` keys
  - The provider:
    - `createPlan` is shared in a family
    - `addToCalendar` saves `synced` only after events are stored
    - `a newer plan is not editable`: `savePlan` on a non-editable record returns false
    - sign-out clears the term plan storage
  - The integration test (local Supabase, `npm run test:integration`): a shared plan round-trips between two users in one family.
- [ ] **Step 2: Run** `npx jest lib/term context/__tests__/TermPlansProvider.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Generalise the engine.** Run the existing tests with `npx jest lib/events context`. Expected: they pass unchanged before you add anything term-specific.
- [ ] **Step 4: Implement** the term adapter, rows and provider. Run `npm test`, `npm run typecheck`, and `npm run test:integration` (local DB). Expected: all pass.
- [ ] **Step 5: Commit** `FEAT-006: Sync term plans offline-first with a generic sync engine`.

### Task 9: Term tab, plan list and entry screens

**Files:**
- Create: `app/(tabs)/term.tsx`, `app/term/new.tsx`, `app/term/[id]/index.tsx`, `components/term/PlanList.tsx`, `NewPlanForm.tsx`, `PlanEditor.tsx`, `ChildForm.tsx`, `GroupForm.tsx`, `SessionRow.tsx`
- Modify: `app/(tabs)/_layout.tsx`, `components/ui/icon-symbol.tsx`
- Test: `components/term/__tests__/PlanList.test.tsx`, `NewPlanForm.test.tsx`, `PlanEditor.test.tsx`

**Interfaces:**
- Consumes: `useTermPlans` (Task 8); `useFamily().members` for member tags; the doc helpers and validation (Task 2); `defaultTermDates` (Task 1); the start time picker from `@react-native-community/datetimepicker` and the month calendar, as `components/events/form` already uses them.
- Produces: the routes `/term` (tab), `/term/new`, `/term/[id]` (entry), and `/term/[id]/planner` (Task 10). The entry screen's **Start planning** button calls `startPlanning` and goes to the planner. Once started, it reads **Open planner**.

Behaviour (spec sections 1 and 8):
- **The plan list** shows rows like "Term 2 2027 · 2 children · Planned", where the status is Not started, Planning or Planned. It has **New term plan**.
- **Each row's menu** has **Copy to new term** and **Delete**. Copy carries over children, groups, sessions and priorities, and clears placements, confirmations and synced. Delete asks "Delete this plan?". When `synced` is non-empty it also offers "Also remove its events from the calendar", which runs `planCalendar` against an emptied copy of the placements before deleting.
- **The new plan screen** has year (this year or next), term, start and end dates (filled from the table, editable, dd/mm/yyyy), the mode, and the "Children can be at different places at the same time" switch. Saving is blocked by `datesProblem`.
- **Child order in `oneByOne` mode.** The entry screen shows Move up / Move down on each child, which sets `childOrder`, the order the children are planned in.
- **The entry screen** has a section per child with Add child, and per group: name, priority (High, Medium or Low; Medium by default), "All sessions" or "Pick N", and the sessions (weekday, start, end, location). Problems show under each field. When a doc can't be stored, it shows "Couldn't save. Try again.". A plan deleted elsewhere shows "This plan was deleted." with Back. A non-editable plan shows "Update Plan-Me to open this plan".

- [ ] **Step 1: Write failing RNTL tests.**
  - The list renders the status text.
  - The new plan screen pre-fills `03/02/2027` and `09/04/2027` for Term 1 2027, and blocks save when start is after end.
  - Adding a child with tag `az` when a member uses `AZ` shows the duplicate-tag message.
  - Adding a group with Pick 3 of 3 shows `"Pick from 1 to 2."`.
  - Start planning navigates to `/term/<id>/planner`.
  - The deleted-plan screen shows.
  - The newer-version message shows.
- [ ] **Step 2: Run** `npx jest components/term`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add the third tab `term` (title "Term", icon `calendar.badge.clock`) and the Material mapping `event-note`.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `FEAT-006: Add the Term tab and plan entry screens`.

### Task 10: The planner screen (without drag)

**Files:**
- Create: `app/term/[id]/planner.tsx`, `components/term/PlannerScreen.tsx`, `WeekGrid.tsx`, `Block.tsx`, `Tray.tsx`, `StageBar.tsx`, `SuggestionCard.tsx`, `BlockMenu.tsx`
- Test: `components/term/__tests__/PlannerScreen.test.tsx`, `WeekGrid.test.tsx`

**Interfaces:**
- Consumes: the stage functions (Task 5), `problems` (Task 3), `suggest` (Task 4), `planCalendar` and `addToCalendar` (Tasks 6 and 8), and the doc helpers.
- Produces: `WeekGrid` props `{ doc: TermPlanDoc; onBlockPress(placementId): void; renderBlock?: (...) => ReactNode }` and `Tray` props `{ doc; onSessionPress(sessionId): void }`. Task 11 wraps these in gestures.

Behaviour (spec section 4):
- **Grid columns** are the weekdays that have any session in the plan, Mon to Sun in order. Rows run from the earliest start to the latest end, at one hour per 60 pt (builder's choice). Overlapping blocks share a column side by side. The grid scrolls horizontally when the columns don't fit.
- **Each block** shows the activity, the child's initial, the colour from a fixed palette (8 colours, index `child.colour % 8`) and the location.
- **Problems on the grid.** A clash gets a red border and the label "Clash". A gap shows "⚠" between the two blocks.
- **The "⇄" icon** shows when the group has unplaced sessions.
- **Accessibility labels**, for example "Ballet, Mia, Tuesday 4:00 pm to 5:00 pm, Studio One, clashes with Swimming". "Has other times" is read when ⇄ shows.
- **The tray** is titled "Still to place". It lists short groups, such as "Ballet (Mia): pick 1 more of 3" or "Art (Jack): 1 session to add", and every unplaced session beneath its group.
- **The stage bar** shows "Planning: High (Mia)" and the **Confirm High** button, a **Work out again** button, and a "Re-plan" menu for confirmed steps. When everything is done it shows "Planned".
- **The block menu** has *Swap to another time*, which lists the group's unplaced sessions and calls `replace`, and *Remove from planner*, which calls `unplace`. Tapping a tray session offers *Add to planner*.
- **Suggestion cards** show up to 3, with **Accept** and **✕**. Dismissed suggestions are kept in component state per step key and cleared when the step changes.
- **Add to calendar** shows once `started`. It confirms with "Add N sessions to the calendar?", plus "2 clashes still on the plan. Add anyway?" when there are clashes. Then it shows the result: "Added 5, removed 1." or the error message.
- **Every change** goes through `savePlan`. On false it shows "Couldn't save. Try again." and keeps the previous doc on screen.

- [ ] **Step 1: Write failing tests.**
  - Only weekdays with sessions get columns.
  - Two clashing blocks render with the "Clash" label.
  - A 20-minute gap between places shows ⚠.
  - ⇄ shows on a pick group with alternatives.
  - The tray text reads "Ballet (Mia): pick 1 more of 3".
  - The block menu swap calls `savePlan` with the replaced doc, and the session keeps its day and time.
  - Confirm advances the stage bar to Medium.
  - Accepting a suggestion moves Ballet.
  - Add to calendar with clashes shows the warning and, on confirm, calls `addToCalendar`.
  - A save failure shows the message.
- [ ] **Step 2: Run** `npx jest components/term/__tests__/PlannerScreen.test.tsx components/term/__tests__/WeekGrid.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `FEAT-006: Add the planner week view, tray, stages and suggestions`.

### Task 11: Drag and drop

**Files:**
- Create: `components/term/useDragDrop.ts`
- Modify: `components/term/WeekGrid.tsx`, `Tray.tsx`, `PlannerScreen.tsx`
- Test: `components/term/__tests__/useDragDrop.test.ts`, plus cases in `PlannerScreen.test.tsx`

**Interfaces:**
- Consumes: `place`, `unplace`, `replace` (Task 2).
- Produces:
  - `type DropTarget = { kind: 'block'; placementId: string } | { kind: 'grid' } | { kind: 'tray' }`
  - pure `dropResult(doc, dragged: { from: 'tray'; sessionId } | { from: 'grid'; placementId }, target: DropTarget, newId): TermPlanDoc`
  - the hook `useDragDrop`, which measures the drop zones and calls `dropResult` on release

Rules (spec section 4):
- **From the tray onto the grid** places the session. It goes at its own time wherever it's released.
- **From the tray onto a block** replaces that block.
- **From the grid to the tray, or off the grid,** unplaces the session.
- **From the grid onto another block** removes the dragged placement and replaces the target with the dragged session. Its day and time never change.
- **From the grid onto the grid** with no block under it changes nothing, and the block snaps back.
- **Gestures.** Long-press (about 300 ms) to pick up, using `Gesture.LongPress().simultaneousWithExternalGesture(...)` and `Gesture.Pan()` from react-native-gesture-handler, and reanimated for the lifted block. Check the v54 gesture-handler docs for the API. Use haptics (`expo-haptics`) when a block is picked up.

- [ ] **Step 1: Write failing unit tests** for `dropResult`, one per rule, asserting the resulting placements. A test also asserts that the session's weekday, start and end are unchanged after any drop.
- [ ] **Step 2: Run** `npx jest components/term/__tests__/useDragDrop.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `dropResult` and the hook, and wire the hook into the grid and tray. Jest can't drive real gestures, so the RNTL test calls the hook's `onDrop` with a target directly.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS. Then manually check on the iOS simulator (`npx expo run:ios`) that a long-press lifts a block, that dropping it on a block replaces it, and that dropping it on the tray removes it.
- [ ] **Step 5: Commit** `FEAT-006: Drag sessions between the tray and the planner`.

### Task 12: Docs, registry, and the PR

**Files:**
- Modify: `docs/specs/features.md` (Term planner section), `docs/specs/architecture.md` (`lib/term`, `lib/sync/adapter.ts`, `term_plans`, provider), `docs/registry/FEAT-006-term-planner.md` (status "In testing", link this plan and the PR), `docs/registry/INDEX.md` (status and date), `CHANGELOG.md` (an Unreleased line).

- [ ] **Step 1: Update** the docs listed above.
- [ ] **Step 2: Run** `npm test`, `npm run typecheck`, `npm run lint` and `npm run db:test`. Expected: all pass.
- [ ] **Step 3: Commit** `FEAT-006: Document the term planner`.
- [ ] **Step 4: Push** the branch and open a PR to `main` with `"C:\Program Files\GitHub CLI\gh.exe" pr create`. Title: `FEAT-006: School term planner`. The body has a summary, the test plan and the migration note: it is pushed to prod by the release workflow, and the user runs it. End the body with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`. Bind it via `mcp__ccd_pr__get_status` / `bind_pr`. **Don't merge** until the user says so.
