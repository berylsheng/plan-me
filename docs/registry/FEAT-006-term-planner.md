# FEAT-006: School term planner

| Field | Value |
|---|---|
| Type | Feature |
| Status | In testing |
| Priority | Medium |
| Created | 02/12/2026 |
| Updated | 07/12/2026 |
| Released in | — |

## Summary
A Term tab for planning children's after-school activities for a school term: enter each child's activity groups and their session times, let the app work out the best weekly timetable by priority, adjust it by drag and drop, then add the chosen sessions to the family calendar.

## Details
- Pick the term (1–4) and year; NZ term dates fill in (2026–2028) and can be edited.
- Children (name and tag, no account); activity groups with priority (High/Medium/Low), "all sessions" or "pick N", sessions with day, start, end and optional location.
- Planning runs High, then Medium, then Low, with a confirm at each level; the app suggests moving a higher-priority activity to another of its times when that clears a clash, and only moves it on Accept.
- Best timetable: no clashes, then fewest days out, then least travel between places. Clashes show side by side in red; different places under 30 minutes apart show a warning. Children can be planned one at a time or all together; a plan setting allows children to be at different places at once.
- Drag and drop (and a tap menu): sessions always keep their own day and time; "⇄" marks blocks with other times to choose.
- Add to calendar makes weekly shared events for the term, and pressing it again brings the calendar in step with the plan.
- Plans are shared with the family like shared events, and work offline.

## Links
- Design: [2026-12-02-term-planner-design.md](../superpowers/specs/2026-12-02-term-planner-design.md)
- Plan: [2026-12-02-feat-006-term-planner.md](../superpowers/plans/2026-12-02-feat-006-term-planner.md)
- PR: —
- Related: [FEAT-002](FEAT-002-accounts-family-sharing.md), [FEAT-004](FEAT-004-event-edit-form.md)

## Testing notes
- Jest unit and component tests, typecheck and lint pass locally.
- The pgTAP tests (`supabase/tests/database/006-term-plans.test.sql`) and the sync integration test (`lib/term/__tests__/syncEngine.integration.test.ts`) haven't run locally: this machine has no Docker or Supabase CLI. They will run in CI.
- Drag and drop needs a check on a device (long press, dragging between the tray and the planner, dropping onto a block, scrolling while dragging).
- The `term_plans` migration reaches prod only through the release workflow.
