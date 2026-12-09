// #1048 (ADR-0018 decision 5): once every Lesson of a Lesson pull request has
// an answer, the job that records the last one turns on auto-merge (squash):
// the `slack` job after the last Approve or Reject pressed in #web-pm
// (slack-pm-receive.ts), and consolidation's `answer` job after a drop, typed
// `Drop L2` or a Reject's record (consolidation-pr.ts). It only turns
// auto-merge on: the `Policy check` (.github/policy/lessons.ts) decides
// whether the head may merge, so a Reject whose drop isn't pushed yet, or a
// change that isn't a Lesson or a Diary entry, keeps it waiting.
// No side effects on import.

import { refusedAsClean } from './consolidation-rules.ts';
import { PROJECT_MANAGER } from './engine.ts';
import { api, post } from './github.ts';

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

/** Reads the pull request, turns on auto-merge (or merges it, #186) and comments; returns a line for the run summary. Never throws. */
export async function turnOnLessonAutoMerge(n: number): Promise<string> {
  try {
    const pull = await api<{ node_id: string; state: string; head: { sha: string }; auto_merge: unknown }>(`/pulls/${n}`);
    const r = await lessonAutoMerge({
      pull,
      enableAutoMerge: async () =>
        (
          await post<{ errors?: { message: string }[] }>('https://api.github.com/graphql', {
            query: 'mutation($id: ID!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: SQUASH }) { clientMutationId } }',
            variables: { id: pull.node_id },
          })
        ).errors ?? [],
      squash: async (head) => {
        await post(`/pulls/${n}/merge`, { merge_method: 'squash', sha: head }, 'PUT');
      },
    });
    const text = lessonMergeComment(r);
    if (text) await post(`/issues/${n}/comments`, { body: text });
    if (r.outcome === 'refused') console.log(`::notice::Auto-merge couldn't be turned on for Lesson pull request #${n}: ${r.why}`);
    return `Lesson pull request #${n}: ${r.outcome}`;
  } catch (e) {
    console.log(`::warning::Lesson pull request #${n}: auto-merge not turned on: ${(e as Error).message}`);
    return `Lesson pull request #${n}: auto-merge not turned on (${(e as Error).message})`;
  }
}
