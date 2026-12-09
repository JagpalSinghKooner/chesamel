// #1048 (ADR-0018 decision 5): the rules for turning on a Lesson pull
// request's auto-merge once every Lesson has an answer. The script that calls
// GitHub is lesson-auto-merge.ts; this file imports nothing that reads the
// environment (github.ts throws on import without GITHUB_TOKEN), so specs and
// CI's browserless test run can import it.
// No side effects on import.

import { refusedAsClean } from './consolidation-rules.ts';
import { PROJECT_MANAGER } from './engine.ts';

export type LessonMerge = { outcome: 'already' | 'auto-merge' | 'not-open' } | { outcome: 'merged'; head: string } | { outcome: 'refused'; why: string };

/**
 * Turns on auto-merge unless it is on already. GitHub refuses it when the
 * pull request can merge now (every required check green, the `Policy check`
 * included, "is in clean status", #186): then it is squash-merged, pinned to
 * the head it read, so a moved head fails the merge. Any other refusal, or a
 * failed merge, is `refused`. Network calls are passed in, so tests run it on
 * fixtures.
 */
export async function lessonAutoMerge(o: {
  pull: { state: string; head: { sha: string }; auto_merge: unknown };
  enableAutoMerge: () => Promise<{ message: string }[]>;
  squash: (head: string) => Promise<void>;
}): Promise<LessonMerge> {
  if (o.pull.state !== 'open') return { outcome: 'not-open' };
  if (o.pull.auto_merge) return { outcome: 'already' };
  const errors = await o.enableAutoMerge();
  if (!errors.length) return { outcome: 'auto-merge' };
  const why = errors.map((e) => e.message).join('; ');
  if (!refusedAsClean(errors)) return { outcome: 'refused', why };
  try {
    await o.squash(o.pull.head.sha);
  } catch (e) {
    return { outcome: 'refused', why: `the pull request was already clean, and the squash merge failed: ${(e as Error).message}` };
  }
  return { outcome: 'merged', head: o.pull.head.sha };
}

/** The comment for each outcome, or null when there is nothing to say. */
export function lessonMergeComment(r: LessonMerge): string | null {
  if (r.outcome === 'auto-merge') return 'Every Lesson has an answer, so auto-merge (squash) is on: this merges once every required check is green (ADR-0018 decision 5, #1048). The Lessons take effect from the next ticket each Role works.';
  if (r.outcome === 'merged') return 'Every Lesson has an answer and every required check was already green, so it is merged (squash) (ADR-0018 decision 5, #1048). The Lessons take effect from the next ticket each Role works.';
  if (r.outcome === 'refused') return `@${PROJECT_MANAGER}, every Lesson has an answer, but auto-merge couldn't be turned on (${r.why}). Merge it (squash) once every required check is green.`;
  return null;
}
