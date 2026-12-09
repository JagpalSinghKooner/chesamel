// Rules for report.ts that need no GitHub call, so a test can read them.

import { NEEDS_HUMAN, NEEDS_INFO } from './engine.ts';

// #652: a builder Role's push job posts its own stop comment when it fails,
// naming why the push failed (Project Manager, 6 Dec 2026, option A). The
// Report job then skips its "ended without a pull request" stop, so one
// failure leaves one comment. PUSH_RESULT is `needs.push.result`, set by every
// builder Role's workflow since #1161 gave each a push job (the Harness
// Developer's since #630).
export function pushJobStopped(pushResult: string | undefined): boolean {
  return pushResult === 'failure';
}

// #793: a fix run that left its pull request's head unchanged (it only edited
// the description, through the push job since #1161, or its merge of `main` was a no-op)
// pushed no commit, so no CI run and no review would start. The Report job
// then starts `Agent review` again on that same head (the role workflow's
// `review-again` job, review.yml with `unchanged: true`), and CI isn't re-run
// on an unchanged tree. A new head (any file changed, the merge of `main`
// included) is left to CI as before. A stopped run (`needs-info` or
// `needs-human` on the ticket or the pull request) is never reviewed again,
// and any doubt about the head starts nothing. Returns the pull request, or null.
export function reviewAgain(o: { mode: string; pr: number; headBefore: string; headNow: string | null | undefined; labels: string[] }): number | null {
  if (o.mode !== 'fix' || !Number.isInteger(o.pr) || o.pr < 1) return null;
  if (!/^[0-9a-f]{40}$/.test(o.headBefore) || o.headNow !== o.headBefore) return null;
  if (o.labels.some((l) => l === NEEDS_INFO || l === NEEDS_HUMAN)) return null;
  return o.pr;
}
