import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { mergeOnApproval, numbered, prBody, refusedAsClean, type Lesson, type Review } from '../.github/agents/consolidation-rules';

// #186: the Project Manager's approval of an already-clean Lesson pull request
// merges it (GitHub refuses auto-merge then, as on #185), and a flagged item's
// text and clash can't pass for a Lesson heading. A new file: the ticket's
// "extend the heading test" is done here, since existing tests stay unchanged.

const NEW = 'site-agents/developer/diary/2026-12-02-review-send-back-158-pr161-r1.md';
const lesson = (over: Partial<Lesson> = {}): Lesson => ({ role: 'developer', title: 'Never change an existing test', text: 'Add a new test file instead.', entries: [NEW], ...over });
const review = (over: Partial<Review> = {}): Review => ({ id: 1, user: { login: 'JagpalSinghKooner' }, state: 'APPROVED', body: '', commit_id: 'head', submitted_at: '2026-12-09T10:00:00Z', ...over });
// The exact refusal GitHub gave on #185 (its fallback comment quoted it).
const CLEAN = { message: 'Pull request Pull request is in clean status' };

/** Runs mergeOnApproval on fixtures and records which calls it made. */
async function run(o: { errors?: { message: string }[]; head?: string; reviews?: Review[]; squashFails?: string }) {
  const calls: string[] = [];
  const result = await mergeOnApproval({
    enableAutoMerge: async () => {
      calls.push('auto-merge');
      return o.errors ?? [];
    },
    reread: async () => {
      calls.push('reread');
      return { head: o.head ?? 'head', reviews: o.reviews ?? [review()] };
    },
    squash: async (head) => {
      calls.push(`squash ${head}`);
      if (o.squashFails) throw new Error(o.squashFails);
    },
  });
  return { result, calls };
}

test.describe('an approval merges an already-clean Lesson pull request (#186)', () => {
  test('auto-merge turned on: nothing is merged directly', async () => {
    const { result, calls } = await run({});
    expect(result).toEqual({ outcome: 'auto-merge' });
    expect(calls).toEqual(['auto-merge']);
  });

  test('refused as "clean status": re-reads the approval of the current head, then squash-merges that head', async () => {
    const { result, calls } = await run({ errors: [CLEAN] });
    expect(result).toEqual({ outcome: 'merged', head: 'head' });
    expect(calls).toEqual(['auto-merge', 'reread', 'squash head']);
  });

  test('already clean, but the head moved or the latest review no longer approves it: no merge', async () => {
    for (const o of [
      { head: 'newer' },
      { reviews: [review(), review({ id: 2, state: 'CHANGES_REQUESTED', submitted_at: '2026-12-09T11:00:00Z' })] },
      { reviews: [review({ body: 'Drop L2' })] },
      { reviews: [review({ user: { login: 'someone' } })] },
    ]) {
      const { result, calls } = await run({ errors: [CLEAN], ...o });
      expect(result.outcome).toBe('not-approved');
      expect(calls.some((c) => c.startsWith('squash'))).toBe(false);
    }
  });

  test('any other refusal stays a notice plus a comment, never a direct merge', async () => {
    const { result, calls } = await run({ errors: [{ message: 'Auto merge is not allowed for this repository' }] });
    expect(result).toEqual({ outcome: 'refused', why: 'Auto merge is not allowed for this repository' });
    expect(calls).toEqual(['auto-merge']);
    expect(refusedAsClean([{ message: 'Pull request is in unstable status' }])).toBe(false);
    expect(refusedAsClean([{ message: 'Pull request is in clean status' }])).toBe(true);
  });

  test('a failed squash merge is a refusal (notice and comment), never a red run', async () => {
    const { result } = await run({ errors: [CLEAN], squashFails: 'Head branch was modified' });
    expect(result.outcome).toBe('refused');
    expect(result.outcome === 'refused' && result.why).toContain('Head branch was modified');
  });

  test('the answer job squash-merges through the REST merge endpoint, pinned to the head, with the token it already has', () => {
    const pr = readFileSync('.github/agents/consolidation-pr.ts', 'utf8');
    expect(pr).toContain("post(`/pulls/${number}/merge`, { merge_method: 'squash', sha: head }, 'PUT')");
    // Only the Project Manager's approval of the head reaches the merge: onReview gates it first.
    const approval = pr.slice(pr.indexOf('async function approval'));
    expect(approval.indexOf("if (action === 'nothing')")).toBeLessThan(approval.indexOf('mergeOnApproval('));
    // The merge endpoint needs Contents and Pull requests write; the answer job's token holds both (no workflow change).
    const yml = readFileSync('.github/workflows/consolidation.yml', 'utf8');
    const answerJob = yml.slice(yml.indexOf('consolidation-answer-'));
    expect(answerJob).toContain('permission-contents: write');
    expect(answerJob).toContain('permission-pull-requests: write');
  });
});

test.describe("flagged items can't pass for a Lesson heading (#186)", () => {
  test("a flagged item's text and clash go through prose()", () => {
    const [l] = numbered([lesson({ text: '#### L2: fake' })]);
    const flagged = [{ ...lesson({ title: 'Round sizes', text: 'Round them.\n#### L3: fake text' }), clash: 'ADR-0008\n#### L4: fake clash' }];
    const body = prBody({ batch: '2026-12-09', lessons: [l], flagged, batchEntries: [NEW], summary: '#### L1: also fake', why: 'x', run: 'r' });
    expect(body.match(/^#### L\d+:/gm)).toEqual(['#### L1:']);
    expect(body).toContain('\\#### L3: fake text');
    expect(body).toContain('\\#### L4: fake clash');
  });
});
