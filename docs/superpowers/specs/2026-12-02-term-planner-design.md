# School term planner — design (FEAT-006)

Date: 02/12/2026. Status: approved by the user on 02/12/2026.

## Intent

- **Said by the user:** a new tab for planning a school term. Pick the term (1–4) and year, add children (name and tag), and give each child activity groups (e.g. Ballet) with one or more sessions (day of the week, time, optional location). For each group, either every session is required or only a number of them must be picked. When entry is done, the app works out the best timetable; the user adjusts it by drag and drop; then the chosen sessions go onto the Home calendar.
- **Why:** before enrolling the kids each term, see which combination of class times works for the family — fewest days out, least driving between places, no clashes — and then have it on the shared calendar without retyping it.
- **Success:** a parent enters two children's activities for Term 2, gets a sensible timetable in a few taps, fixes the rest by hand, taps **Add to calendar**, and the whole family sees the weekly sessions on Home for the term.

## Goals, non-goals, anti-goals

- **Goals:** entering activities quickly; a deterministic "best timetable" by the rules below, staged by priority; clear clash and short-gap feedback; drag-and-drop adjustment; shared with the family and working offline; repeatable "Add to calendar" that keeps the calendar in step with the plan.
- **Non-goals (v1):** real travel times or maps; public holidays inside a term; costs or enrolment tracking; notifications about the plan; activities with a custom time that isn't one of the entered sessions; school terms for private schools beyond editing the dates by hand.
- **Anti-goals:** the app must never move a session the user confirmed without them tapping Accept; must never change a session's day or time; must never touch events the user made themselves; must never block the user from placing something just because it clashes.

## Constraints

- Expo SDK 54, expo-router 6, RN 0.81, React 19.1, TypeScript strict. Read https://docs.expo.dev/versions/v54.0.0/ before writing Expo code. `react-native-gesture-handler` ~2.28 and `react-native-reanimated` ~4.1 are already installed — no new dependency is expected for drag and drop.
- Offline-first like events: changes apply locally, queue in an outbox, sync to Supabase, live via Realtime, latest save wins.
- Supabase with RLS and pgTAP tests. Migrations are pushed to prod only by the release workflow; never push the seed.
- NZ time (Pacific/Auckland), dd/mm/yyyy on screen, NZ English.

## Approaches (chosen: A)

- **A. One row per term plan holding a JSON document (chosen).** Children, groups, sessions, placements and settings live in one `doc jsonb`. Syncs through the same outbox/engine pattern as events. Trade-off: two people editing the same plan at the same moment — the last save wins for the whole plan, not per field. Accepted: events already behave this way, and it's rare for one family.
- **B. Normalised tables** (plans, children, groups, sessions). Field-level merges, but about four times the schema, RLS, pgTAP and sync work. Rejected as not worth it.
- **C. Store the plan as hidden calendar events.** No new table, but unchosen options and settings have no natural home and every event view would need filtering. Rejected.

## 1. Entering a plan

**Term tab.** A third tab, **Term** (SF Symbol `calendar.badge.clock`), lists the family's plans, newest term first ("Term 2 2027 · 2 children · Planned"), plus **New term plan** and, on an existing plan, **Copy to new term** (children, groups, sessions and priorities come across; placements, confirmations and sync links don't).

**New plan.** Year (this year or next) and term (1–4). Start and end dates fill in from the built-in table (section 6) and can be edited (dd/mm/yyyy, the month calendar already used in the edit form). Years not in the table need dates entered by hand. Two plan settings:
- **Plan children** — *One at a time* or *All together* (default All together).
- **Children can be at different places at the same time** — off by default.

**Children.** Name (required, ≤ 40 characters) and tag (2–4 letters, same rule and normalising as member tags; `tagProblem`). A child's tag must not be used by another child in the plan or by a family member. Each child gets a colour from a fixed palette, in order.

**Activity groups**, per child:
- Name (required, ≤ 60 characters), e.g. Ballet.
- Priority: High / Medium / Low (default Medium).
- Rule: **All sessions** or **Pick [N] of them** (1 ≤ N < number of sessions; a group with one session is always "All").
- Sessions: one or more of day of week (Mon–Sun), start time, end time (required, after start, same day), location (optional, ≤ 60 characters). Duplicate sessions (same day, start, end, location) aren't allowed.

Editing children or groups after planning has started keeps what still makes sense: a removed session leaves the planner; a changed session's placement is kept (it now sits at the new time); a group whose rule changed is checked again and shows as short if needed. Nothing re-runs automatically.

## 2. Planning by priority

**Start planning** runs the levels in order: High, then Medium, then Low (levels with no groups are skipped). At each level:

1. The solver (section 3) places that level's groups as the best timetable it can find, treating every already-confirmed placement as fixed.
2. The user reviews the planner, drags things if they like, and taps **Confirm <level>**.
3. If the level has clashes involving its sessions, the app first looks for **suggestions** (section 3.4). Each is a card: "Move Ballet (Mia) from Tue 4:00 pm to Thu 5:00 pm so Swimming fits" with **Accept** / **Dismiss**. Accepting changes only that placement.

Confirmed placements stay put. A confirmed level can be reopened (**Re-plan High**), which sets every level below it back to unplanned (their placements return to the tray).

**Several children**
- *All together:* each level covers all children's groups at once (every child's High before any child's Medium).
- *One at a time:* the user picks the order of children. All levels run for the first child, then for the next; earlier children's placements count as fixed, and suggestions may move them (still only on Accept). Re-planning a level of an earlier child resets only that child's lower levels; later children keep their placements and confirmations, and any new clashes with the earlier child show in red (with suggestions where a move would fix them).

**Placed by hand before their level runs** *(call made in review)*: a session the user dragged in early (e.g. a Low session during High review) stays where it is and counts as fixed when its level runs; the solver only fills in what's still missing for that group.

**Clashes never block.** If something can't fit, the solver still places it and it shows as a clash. The user can always drag any session in, even onto a clash.

## 3. The solver (pure, `lib/term/`)

### 3.1 What counts as a problem

Two placed sessions *overlap* when they're on the same weekday and their time ranges overlap (touching end/start, e.g. 4:00–5:00 and 5:00–6:00, doesn't overlap).
- **Clash (error):** an overlap for the same child; or an overlap between different children at different locations when *different places at the same time* is off. Different children at the same location, or with that setting on, is fine. Two sessions where either has no location count as different locations.
- **Short gap (warning):** two sessions on the same day with a gap under 30 minutes between them and different locations — for the same child, or for different children when that setting is off.

Locations compare after trimming, collapsing spaces and ignoring case.

### 3.2 What "best" means

Candidates are compared in this order; the first difference decides:
1. Fewest clashes.
2. Fewest days out — days with any placed session; across all children in *All together*, per the child being planned plus fixed ones in *One at a time* (i.e. family days).
3. Least travel — the number of location changes between consecutive sessions on the same day (per child, and across children when the setting is off), plus one extra for each short gap. Back-to-back at the same place costs nothing.
4. Earliest overall — the sum of start times, then a stable order by ids, so the same input always gives the same answer.

### 3.3 Search

For the level being placed, each "All" group contributes all its sessions; each "Pick N" group contributes one of its C(n, N) choices. The solver tries every combination and keeps the best. Plans are small; if the number of combinations exceeds a cap (builder's call, e.g. 50,000), it falls back to placing groups one at a time, most constrained first, keeping the best choice for each — and the result is still a valid, deterministic timetable.

### 3.4 Suggestions

When the level's result has clashes, for each clash the solver tries moving **one** confirmed, higher-priority (or, in One at a time, earlier-child) placement to another session of its own group — only groups with unchosen sessions, so required groups with no other times are never suggested. A move is suggested if it removes that clash without adding a clash, and is ranked by section 3.2. At most one suggestion per clash, at most three on screen; dismissed ones don't come back for that level.

## 4. The planner screen

```
Term 2 2027 · Planning: Medium              [Confirm Medium]
┌ Suggestion: Move Ballet (Mia) Tue 4pm → Thu 5pm  [Accept] [✕] ┐
      Mon      Tue        Wed      Thu
3pm
4pm  ▓Swim M  ▓Ballet M⇄ ▓Piano J
     ▓Swim J  ▓Footy J ⚠
5pm                              ▓Ballet M⇄
──────────── Still to place ────────────
 Ballet (Mia): pick 1 more of 3   Art (Jack) Wed 4pm   …
```

- **Grid:** columns are only the weekdays that have any session in the plan (placed or not), times down the side from the earliest to the latest session. Columns scroll sideways if they don't fit. Blocks show the activity, child initial and colour, and location.
- **Overlaps** sit side by side in the same column. Clashes have a red border and "Clash" label; short gaps show an amber ⚠ between the two blocks.
- **Other option icon (⇄)** on any placed block whose group has unchosen sessions.
- **Tray** (bottom sheet, "Still to place"): groups that are short (required sessions not placed, or "Pick N" with fewer than N), with every unplaced session of every group listed underneath its group.
- **Drag and drop** (long-press to pick up):
  - Tray → planner: the session goes in at its own day and time, wherever it's dropped.
  - Onto another block: replaces it — the dropped session goes in at its own time, the block it landed on goes back to the tray.
  - Planner → tray (or off the grid): back to the tray.
  - A session never changes its day or time.
- **Accessibility:** tapping a block opens a menu (*Swap to another time* — lists its group's other sessions; *Remove from planner*); tapping a tray session offers *Add to planner*. Everything drag does can be done this way, and VoiceOver reads clashes and warnings.

Manual changes during a level count as that level's review. Changes to sessions of an already-confirmed level are allowed by hand (the user is in control); only automatic changes are forbidden.

## 5. Add to calendar

Available once planning has started. It asks for confirmation, with a warning line if clashes remain ("2 clashes still on the plan. Add anyway?").

For each placed session it makes a weekly repeating event series:
- Title: `<activity>` or `<activity> · <location>` when there's a location (≤ 200 characters).
- Date: the first date on or after the term start that falls on the session's weekday; repeat `{ every: 1, unit: 'week', until: term end }` through the existing `occurrenceDates`.
- Start and end time from the session; people: the child's tag (stored as a legacy tag, as unmapped tags are today); shared with the family when in one, otherwise personal.

The plan remembers `sessionId → seriesId`. Pressing it again brings the calendar in step:
- New placement → create its series.
- Placement removed → delete its series' events. *(Call made in review:)* an occurrence the user has since edited on Home counts as the user's own event and is kept. Only an event still exactly as the plan made it (its plan-made id for that date, and the name, times, people and visibility the old fingerprint gives) is removed, because an edit that keeps the date also keeps the series id. A stale series with none of its events on the phone yet keeps its link, so the next press tries again.
- Placement whose session, child tag, term dates or title changed → delete and recreate its series.
- Unchanged → left alone, so single occurrences the user deleted (e.g. on a public holiday) stay deleted.

*(Call made in review:)* series and event ids are deterministic — UUIDv5 from plan id, placement id, fingerprint and the placement's previous series id (and the date, for each event), so an id is never made twice even when a session changes back — so two phones pressing Add to calendar for the same plan write the same rows instead of duplicate series. A create that finds its row already there counts as done, not refused.

All of this is one `apply(changes)` through the events sync engine. Events not made by the plan are never touched. Deleting a plan asks whether to also remove its calendar events.

## 6. Built-in term dates

From education.govt.nz (state and state-integrated schools). Default dates: Term 1 starts on the **latest** start in the Ministry's window (every school has started by then) and Term 4 ends on its "no later than" date; both editable.

| Year | Term 1 | Term 2 | Term 3 | Term 4 |
|---|---|---|---|---|
| 2026 | 09/02 – 02/04 | 20/04 – 03/07 | 20/07 – 25/09 | 12/10 – 18/12 |
| 2027 | 03/02 – 09/04 | 27/04 – 02/07 | 19/07 – 24/09 | 11/10 – 17/12 |
| 2028 | 08/02 – 13/04 | 01/05 – 07/07 | 24/07 – 29/09 | 16/10 – 15/12 |

Term 1 windows: 2026 26/01–09/02, 2027 28/01–03/02, 2028 31/01–08/02. The table lives in one file (`lib/term/termDates.ts`) so new years are a one-line change.

## 7. Storage and sync

**Table `public.term_plans`** (migration `<timestamp>_term_plans.sql`), modelled on `events`:
`id uuid pk` (made on the phone), `owner_id`, `family_id`, `visibility ('personal' | 'shared')`, `year int (2020–2100)`, `term int (1–4)`, `doc jsonb not null`, `created_at`, `updated_at`, `updated_by`, `deleted_at`. Same guard trigger rules (server timestamps, visibility decides family, id/owner can't change), same RLS (personal: creator only; shared: everyone in the family), soft delete only, Realtime publication. New plans are shared when the user is in a family. Several plans for the same term are allowed (no unique constraint — two phones could create one offline). A check keeps `doc` an object under a size cap (builder's call, e.g. 256 KB); the doc's inner shape is validated on the phone, not in SQL.

**Doc shape** (versioned, `v: 1`): `{ v, startDate, endDate, mode, allowApart, children[], groups[], placed: sessionId[], stage, confirmed: { level, childId? }[], childOrder?, synced: { [sessionId]: { seriesId, fingerprint } } }`. Every child, group and session has a uuid. Unknown versions are kept but shown read-only ("Update Plan-Me to open this plan").

**Phone:** a term-plan store, outbox and sync engine following the events engine (local first, retries, refused changes, Realtime, pull of visible rows). Whether this reuses the events engine via generics or is a sibling class is the builder's call — prefer sharing code where it's cheap without changing event behaviour. A `TermPlansProvider` exposes plans and actions, cleared on sign-out and account deletion with the rest of the user's data.

## 8. Errors

- Couldn't store on the phone: "Couldn't save. Try again." — the screen keeps the edit.
- Server refuses a change: the existing refused-change notice.
- A plan deleted elsewhere while open: "This plan was deleted." with Back.
- Validation messages appear under the field and stop saving that item.

## 9. Testing (TDD)

- **Solver:** overlap edges (touching times), clash vs fine for same/different child, location and setting; short-gap rule; each ranking rule in order and the deterministic tie-break; Pick N combinations; fixed placements respected; the cap fallback; suggestions (only movable groups, never adds a clash, at most one per clash).
- **Staging:** level order, skipping empty levels, confirm/reopen resetting lower levels, One at a time ordering.
- **Sync to calendar:** create, remove, change, unchanged-left-alone; first date per weekday; personal vs shared; never touching other events.
- **Term dates and validation:** table defaults, tag rules and uniqueness, Pick N bounds, session times.
- **Doc validation** round-trip and unknown version.
- **RNTL:** entering a child and group; planner shows clash, warning and ⇄; tap-menu swap and remove; tray contents; confirm flow; suggestion accept; Add to calendar confirmation with clash warning.
- **pgTAP:** RLS for every rule (as for events), guard trigger, checks.
- **Sync integration** against local Supabase, as for events.
- `npm test` and typecheck pass.

## What's left to the builder

Engine reuse vs sibling class; the search cap and fallback detail; exact palette, grid sizing and gesture thresholds; doc size cap; file layout under `lib/term/`, `components/term/`, `app/term/`; screen-by-screen navigation within the plan (entry → planner).

## Out of scope

Public holidays and school-specific closures; real distances; costs; reminders; custom times for a session; per-session priorities; more than one move per suggestion.
