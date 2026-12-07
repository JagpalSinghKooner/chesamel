import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { reviewAgain } from '../.github/agents/report-rules';
import {
  MAX_ROUNDS,
  TITLES,
  UNCHANGED_MARK,
  hasRealReview,
  isUnchangedReview,
  nextAction,
  outcomeOf,
  posted,
  reviewRunPull,
  roundsBefore,
  roundsUsed,
  unchangedReReview,
  type Head,
} from '../.github/agents/review-rules';

// #793: a fix round that leaves the pull request's head unchanged (it only
// edited the description with `gh pr edit`, or its merge of `main` was a
// no-op) pushes no commit. Its Report job starts `Agent review` again on that
// same head (review.yml by workflow_dispatch, `unchanged: true`), so CI isn't
// re-run on an unchanged tree. A fix that changed any file, the merge of
// `main` included, pushes a new head, and CI runs as before. Each re-review of
// an unchanged head is marked in its title and counts as a fix round, so the
// third counted failure still adds `needs-human` and nothing loops.

const SHA = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const head = (sha: string, reviews: string[] = [], rebase = false): Head => ({ sha, reviews, rebase });
const sent = TITLES['send-back'];
const sentAgain = `${TITLES['send-back']}${UNCHANGED_MARK}`;
const red = `${TITLES['red-check']}: 1 failing`;

test.describe('the Report job: review the same head again', () => {
  const base = { mode: 'fix', pr: 501, headBefore: SHA, headNow: SHA, labels: [] as string[] };

  test('a fix run that left the head unchanged starts the review again on that head', () => {
    expect(reviewAgain(base)).toBe(501);
  });

  test('a fix run that pushed a new head (a file changed, or the merge of main) leaves it to CI', () => {
    expect(reviewAgain({ ...base, headNow: NEW })).toBeNull();
  });

  test('only a fix run: a build or rebase run never starts a review itself', () => {
    expect(reviewAgain({ ...base, mode: 'build' })).toBeNull();
    expect(reviewAgain({ ...base, mode: 'rebase' })).toBeNull();
  });

  test('a stopped run (needs-info or needs-human on the ticket or pull request) is never reviewed again', () => {
    expect(reviewAgain({ ...base, labels: ['needs-info'] })).toBeNull();
    expect(reviewAgain({ ...base, labels: ['agent-pr', 'needs-human'] })).toBeNull();
  });

  test('any doubt about the head starts nothing', () => {
    expect(reviewAgain({ ...base, headBefore: '' })).toBeNull();
    expect(reviewAgain({ ...base, headBefore: 'abc', headNow: 'abc' })).toBeNull();
    expect(reviewAgain({ ...base, headNow: null })).toBeNull();
    expect(reviewAgain({ ...base, pr: 0 })).toBeNull();
  });
});

test.describe('the gate: an unchanged re-review', () => {
  test('counts only when asked and the head already has chesamel-bot’s Agent review', () => {
    expect(unchangedReReview(true, [sent])).toBe(true);
    expect(unchangedReReview(true, [])).toBe(false);
    expect(unchangedReReview(false, [sent])).toBe(false);
  });
});

test.describe('the verdict: rounds on an unchanged head', () => {
  test('its title is marked, and still reads as its outcome', () => {
    const p = posted({ outcome: 'send-back', verdict: { verdict: 'send_back', summary: 's', findings: [] }, action: { do: 'wake', round: 2 }, run: 'r', unchanged: true });
    expect(p.title).toBe(sentAgain);
    expect(isUnchangedReview(p.title)).toBe(true);
    expect(outcomeOf(p.title)).toBe('send-back');
    expect(hasRealReview([p.title])).toBe(true);
    expect(p.summary).toContain('#793');
    const r = posted({ outcome: 'red-check', reasons: ['`Policy check` is failure'], action: { do: 'wake', round: 2 }, run: 'r', unchanged: true });
    expect(r.title).toBe(`${red}${UNCHANGED_MARK}`);
    expect(outcomeOf(r.title)).toBe('red-check');
    expect(posted({ outcome: 'send-back', verdict: { verdict: 'send_back', summary: 's', findings: [] }, action: { do: 'wake', round: 1 }, run: 'r' }).title).toBe(sent);
  });

  test('round 1 sent back, an unchanged fix, re-reviewed: round 2, and the head’s first failure counts', () => {
    const heads = [head(SHA, [sent])];
    expect(roundsBefore(heads, SHA, true)).toBe(1);
    expect(nextAction({ outcome: 'send-back', agentPr: true, rebaseHead: false, roundsBefore: roundsBefore(heads, SHA, true) })).toEqual({ do: 'wake', round: 2 });
  });

  test('a second unchanged re-review sent back is the third counted failure: needs-human, no loop', () => {
    const heads = [head(SHA, [sent, sentAgain])];
    expect(roundsBefore(heads, SHA, true)).toBe(MAX_ROUNDS);
    expect(nextAction({ outcome: 'send-back', agentPr: true, rebaseHead: false, roundsBefore: roundsBefore(heads, SHA, true) })).toEqual({ do: 'escalate', why: 'rounds' });
  });

  test('a marked re-review keeps counting after the next head is pushed', () => {
    const heads = [head(SHA, [sent, sentAgain]), head(NEW)];
    expect(roundsUsed(heads, NEW)).toBe(2);
    expect(roundsBefore(heads, NEW, false)).toBe(2);
  });

  test('a normal review still counts its head once, however often it was reviewed', () => {
    expect(roundsBefore([head(SHA, [sent]), head(NEW, [sent, sent])], NEW, false)).toBe(1);
    expect(roundsUsed([head(SHA, [red, sent])])).toBe(1);
  });

  test('on a rebase head, an unchanged re-review counts (otherwise it would wake uncounted forever)', () => {
    const heads = [head(SHA, [sent]), head(NEW, [sent], true)];
    expect(roundsBefore(heads, NEW, true)).toBe(1);
    expect(roundsUsed([head(NEW, [sent, sentAgain], true)])).toBe(1);
  });
});

test.describe('the workflows', () => {
  const yml = (f: string) => parse(readFileSync(`.github/workflows/${f}`, 'utf8'));
  const ROLES = ['role-developer.yml', 'role-content-writer.yml', 'role-seo-specialist.yml', 'role-harness-developer.yml'];

  test('review.yml takes `unchanged`, the gate passes it on, and the verdict counts it', () => {
    const w = yml('review.yml');
    expect(w.on.workflow_dispatch.inputs.unchanged).toMatchObject({ type: 'boolean', default: false, required: false });
    expect(w.jobs.gate.outputs.unchanged).toBe('${{ steps.gate.outputs.unchanged }}');
    const closeout = w.jobs.verdict.steps.find((s: { id?: string }) => s.id === 'closeout');
    expect(closeout.env.UNCHANGED).toBe('${{ needs.gate.outputs.unchanged }}');
    expect(w['run-name']).toContain("inputs.unchanged && 'again'");
  });

  test('a review run started again is still seen in flight by the sweep', () => {
    expect(reviewRunPull('Agent review: #12 again')).toBe(12);
  });

  for (const file of ROLES) {
    test(`${file}: the work job hands over the pull request and its head, and a no-secret job starts the review`, () => {
      const w = yml(file);
      expect(w.jobs.work.outputs.pr).toBe('${{ steps.guard.outputs.pr }}');
      expect(w.jobs.work.outputs.head_before).toBe('${{ steps.guard.outputs.head }}');
      const guard = w.jobs.work.steps.find((s: { id?: string }) => s.id === 'guard');
      expect(guard.run).toContain('headRefOid');
      expect(guard.run).toContain('echo "head=');
      const closeout = w.jobs.report.steps.find((s: { id?: string }) => s.id === 'closeout');
      expect(closeout.env.PR_NUMBER).toBe('${{ needs.work.outputs.pr }}');
      expect(closeout.env.HEAD_BEFORE).toBe('${{ needs.work.outputs.head_before }}');
      expect(w.jobs.report.outputs.review_again).toBe('${{ steps.closeout.outputs.review_again }}');
      const job = w.jobs['review-again'];
      expect(job.needs).toBe('report');
      expect(job.if).toBe("always() && needs.report.outputs.review_again != ''");
      expect(job.permissions).toEqual({ actions: 'write' });
      expect(job.environment).toBeUndefined();
      expect(job['timeout-minutes']).toBe(70);
      const run = job.steps.map((s: { run?: string }) => s.run ?? '').join('\n');
      expect(run).toContain('gh workflow run review.yml --repo "$GITHUB_REPOSITORY" --ref main -f pr="$PR" -f unchanged=true');
      expect(JSON.stringify(job)).not.toContain('secrets.');
    });
  }

  test('every pull-request Role’s mode fix pushes no empty commit for a body-only fix', () => {
    for (const role of ['developer', 'content-writer', 'seo-specialist', 'harness-developer']) {
      const md = readFileSync(`.github/agents/run-${role}.md`, 'utf8');
      const fix = md.slice(md.indexOf('### Mode `fix`'), md.indexOf('## Required steps'));
      expect(fix, role).not.toContain('--allow-empty');
      expect(fix, role).toContain('#793');
    }
  });
});
