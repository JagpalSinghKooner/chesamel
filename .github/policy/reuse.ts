// #676 (from #490, part of #432): the `Policy check` reads less, with every
// verdict as before. Plain logic, no network: run.ts asks these two things.
//
// 1. waitsOnReview(): whether a green `Agent review` could change this
//    result. Only then does run.ts read the head's check runs. #430's
//    `agentReviewGreen` matters only for a wait it clears (`awaits-review`
//    and `role-scope`); without one of those failures the result is the same
//    either way, so the read is skipped.
// 2. lastPosted() and samePosted(): the head's newest `Policy check` from
//    chesamel-bot, and whether it already says exactly what this run would
//    post (conclusion, title and summary). Then nothing is posted again: the
//    check on the head already gives the verdict, and a new copy changes
//    nothing anyone reads. A could-not-run check (#371) never matches a real
//    result, so it is always replaced.

import { BOT_APP, type PolicyResult } from './policy.ts';

/** The name of the check run.ts posts. */
export const POLICY_CHECK = 'Policy check';

/** The failures a green `Agent review` clears (#430). */
const CLEARED_BY_REVIEW: string[] = ['awaits-review', 'role-scope'];

/** Whether a green `Agent review` would change `result` (evaluated without one). */
export const waitsOnReview = (result: PolicyResult) => result.failures.some((f) => CLEARED_BY_REVIEW.includes(f.rule));
/** #1046 (ADR-0018 decision 3): the failures the Project Manager's Approve in Slack clears, their list (`risky-path`) included. */
const CLEARED_BY_PM_PRESS: string[] = [...CLEARED_BY_REVIEW, 'risky-path'];
/**
 * #865: every failure is one the Project Manager's Approve in Slack clears,
 * so clearing them turns the check green. Only then does run.ts read the pull
 * request's comments for that Approve's record. #1046: their list included.
 */
export const onlyWaitsOnPmPress = (result: PolicyResult) => result.failures.length > 0 && result.failures.every((f) => CLEARED_BY_PM_PRESS.includes(f.rule));

/** A check run as the head's check-runs list gives it. */
export interface PostedCheck {
  id: number;
  name: string;
  conclusion: string | null;
  app?: { slug: string } | null;
  output?: { title?: string | null; summary?: string | null } | null;
}

/** The head's newest `Policy check` posted by chesamel-bot (#377), or null. */
export function lastPosted(runs: PostedCheck[]): PostedCheck | null {
  return runs.filter((r) => r.name === POLICY_CHECK && r.app?.slug === BOT_APP).sort((a, b) => b.id - a.id)[0] ?? null;
}

/** Whether `last` already says exactly this. */
export function samePosted(last: PostedCheck | null, conclusion: string, output: { title: string; summary: string }): boolean {
  return !!last && last.conclusion === conclusion && (last.output?.title ?? '') === output.title && (last.output?.summary ?? '') === output.summary;
}
