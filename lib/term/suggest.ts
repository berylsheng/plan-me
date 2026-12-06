import { formatClock } from '../dates';
import { placedSessionIds, sessionById } from './doc';
import { compareScores, problems, score, toSlot, type Problem, type Score, type Slot } from './evaluate';
import type { Session, TermPlanDoc } from './types';

/** Moving one placement to another session of its own group, so the clash's other side fits. */
export type Suggestion = { placementId: string; toSessionId: string; clash: Problem; text: string };

const MAX_SUGGESTIONS = 3;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const at = (s: Session): string => `${DAYS[s.weekday - 1]} ${formatClock(s.start)}`;

/**
 * At most one per clash involving a session of `groupIds`; movable = placements
 * of `movableGroupIds` whose group has unplaced sessions. A move must remove
 * that clash and must not create any clash pair that wasn't already there.
 * Never changes the doc.
 */
export function suggest(doc: TermPlanDoc, groupIds: readonly string[], movableGroupIds: readonly string[]): Suggestion[] {
  const sessions = sessionById(doc);
  const placed = placedSessionIds(doc);
  const targets = new Set(groupIds);
  const movable = new Set(movableGroupIds);

  const slots: Slot[] = [];
  const placementBySession = new Map<string, string>();
  for (const p of doc.placements) {
    const found = sessions.get(p.sessionId);
    if (!found) continue;
    slots.push(toSlot(found.session, found.child.id));
    placementBySession.set(p.sessionId, p.id);
  }
  const clashes = problems(slots, doc.allowApart).filter((p) => p.kind === 'clash');
  const pairKey = (p: Problem): string => `${p.a}|${p.b}`;
  const clashPairs = new Set(clashes.map(pairKey));

  const found: { suggestion: Suggestion; score: Score }[] = [];
  for (const clash of clashes) {
    let best: { suggestion: Suggestion; score: Score } | null = null;
    for (const [targetId, movingId] of [
      [clash.a, clash.b],
      [clash.b, clash.a],
    ]) {
      const target = sessions.get(targetId);
      const moving = sessions.get(movingId);
      const placementId = placementBySession.get(movingId);
      if (!target || !moving || placementId === undefined) continue;
      if (!targets.has(target.group.id) || !movable.has(moving.group.id)) continue;

      const rest = slots.filter((s) => s.sessionId !== movingId);
      for (const to of moving.group.sessions) {
        if (placed.has(to.id)) continue;
        const after = [...rest, toSlot(to, moving.child.id)];
        // Every clash pair after the move must already have existed; the moved
        // session's id changes, so this also means the target clash is gone.
        const addsClash = problems(after, doc.allowApart).some((p) => p.kind === 'clash' && !clashPairs.has(pairKey(p)));
        if (addsClash) continue;
        const candidate = score(after, doc.allowApart);
        if (best && compareScores(candidate, best.score) >= 0) continue;
        best = {
          score: candidate,
          suggestion: {
            placementId,
            toSessionId: to.id,
            clash,
            text: `Move ${moving.group.name} (${moving.child.name}) from ${at(moving.session)} to ${at(to)} so ${target.group.name} fits`,
          },
        };
      }
    }
    if (!best) continue;
    const move = best.suggestion;
    if (found.some((f) => f.suggestion.placementId === move.placementId && f.suggestion.toSessionId === move.toSessionId)) continue;
    found.push(best);
  }

  return found
    .sort((x, y) => compareScores(x.score, y.score))
    .slice(0, MAX_SUGGESTIONS)
    .map((f) => f.suggestion);
}
