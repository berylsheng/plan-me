import { isDateKey } from '../events/repeat';
import { normaliseTag, tagProblem } from '../family/validation';
import type { Child, Group, Session, TermPlanDoc } from './types';

const MAX_CHILD_NAME = 40;
const MAX_GROUP_NAME = 60;
const MAX_LOCATION = 60;

const length = (text: string) => Array.from(text).length;

function nameProblem(name: string, max: number): string | undefined {
  const trimmed = name.trim();
  if (!trimmed) return 'Enter a name.';
  if (length(trimmed) > max) return `Use ${max} characters or fewer.`;
  return undefined;
}

export function childProblems(
  child: Child,
  doc: TermPlanDoc,
  memberTags: readonly string[],
): { name?: string; tag?: string } {
  const problems: { name?: string; tag?: string } = {};
  const name = nameProblem(child.name, MAX_CHILD_NAME);
  if (name) problems.name = name;

  // A child always has a tag, so a blank one fails the tag rule.
  const tag = normaliseTag(child.tag) ?? '';
  const ruleProblem = tagProblem(tag);
  if (ruleProblem) {
    problems.tag = ruleProblem;
  } else {
    const taken = [
      ...doc.children.filter((c) => c.id !== child.id).map((c) => c.tag),
      ...memberTags,
    ].some((t) => normaliseTag(t) === tag);
    if (taken) problems.tag = `Another child or family member already uses @${tag}.`;
  }
  return problems;
}

const sessionKey = (s: Session) => [s.weekday, s.start, s.end, (s.location ?? '').trim().toLowerCase()].join('|');

export function groupProblems(group: Group): {
  name?: string;
  pick?: string;
  sessions?: string;
  bySession: Record<string, string>;
} {
  const problems: { name?: string; pick?: string; sessions?: string; bySession: Record<string, string> } = {
    bySession: {},
  };
  const name = nameProblem(group.name, MAX_GROUP_NAME);
  if (name) problems.name = name;

  const count = group.sessions.length;
  if (count === 0) problems.sessions = 'Add at least one session.';
  // A group with one session is always "All", so a pick only applies from two sessions.
  if (group.pick !== null && count >= 2 && (group.pick < 1 || group.pick > count - 1)) {
    problems.pick = `Pick from 1 to ${count - 1}.`;
  }

  const seen = new Set<string>();
  for (const session of group.sessions) {
    const key = sessionKey(session);
    let problem: string | undefined;
    if (session.end <= session.start) problem = 'End must be after start.';
    else if (session.location !== undefined && length(session.location.trim()) > MAX_LOCATION)
      problem = 'Use 60 characters or fewer.';
    else if (seen.has(key)) problem = 'This session is already in the group.';
    seen.add(key);
    if (problem) problems.bySession[session.id] = problem;
  }
  return problems;
}

export function datesProblem(start: string, end: string): string | null {
  if (!isDateKey(start) || !isDateKey(end)) return 'Enter a date.';
  if (start >= end) return 'The term must start before it ends.';
  return null;
}
