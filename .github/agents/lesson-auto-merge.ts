// #1048 (ADR-0018 decision 5): once every Lesson of a Lesson pull request has
// an answer, the job that records the last one turns on auto-merge (squash):
// the `slack` job after the last Approve or Reject pressed in #web-pm
// (slack-pm-receive.ts), and consolidation's `answer` job after a drop, typed
// `Drop L2` or a Reject's record (consolidation-pr.ts). It only turns
// auto-merge on: the `Policy check` (.github/policy/lessons.ts) decides
// whether the head may merge, so a Reject whose drop isn't pushed yet, or a
// change that isn't a Lesson or a Diary entry, keeps it waiting.
// The rules are in lesson-auto-merge-rules.ts; this file imports github.ts,
// which reads GITHUB_REPOSITORY and GITHUB_TOKEN on import.

import { api, post } from './github.ts';
import { lessonAutoMerge, lessonMergeComment } from './lesson-auto-merge-rules.ts';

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
