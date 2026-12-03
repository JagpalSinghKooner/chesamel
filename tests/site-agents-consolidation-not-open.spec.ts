import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { mergeOnApproval, type Review } from '../.github/agents/consolidation-rules';

// #242: when GitHub refuses auto-merge as already clean, mergeOnApproval
// re-reads the pull request. If someone merged or closed it in the gap, it
// stops quietly (a log line, no comment, no merge) instead of a failed squash
// and a comment wrongly asking the Project Manager to merge by hand. A new
// file: existing tests stay unchanged.

const review = (over: Partial<Review> = {}): Review => ({ id: 1, user: { login: 'JagpalSinghKooner' }, state: 'APPROVED', body: '', commit_id: 'head', submitted_at: '2026-12-09T10:00:00Z', ...over });
const CLEAN = { message: 'Pull request Pull request is in clean status' };

async function run(now: { state?: string; merged?: boolean }) {
  const calls: string[] = [];
  const result = await mergeOnApproval({
    enableAutoMerge: async () => {
      calls.push('auto-merge');
      return [CLEAN];
    },
    reread: async () => {
      calls.push('reread');
      return { head: 'head', reviews: [review()], ...now };
    },
    squash: async (head) => {
      calls.push(`squash ${head}`);
    },
  });
  return { result, calls };
}

test.describe('an already-merged or closed Lesson pull request stops quietly (#242)', () => {
  test('merged by hand in the gap: not-open (merged), no squash', async () => {
    const { result, calls } = await run({ state: 'closed', merged: true });
    expect(result).toEqual({ outcome: 'not-open', state: 'merged' });
    expect(calls).toEqual(['auto-merge', 'reread']);
  });

  test('closed without merging: not-open (closed), no squash', async () => {
    const { result, calls } = await run({ state: 'closed', merged: false });
    expect(result).toEqual({ outcome: 'not-open', state: 'closed' });
    expect(calls).toEqual(['auto-merge', 'reread']);
  });

  test('still open and approved: squash-merges as before', async () => {
    const { result, calls } = await run({ state: 'open', merged: false });
    expect(result).toEqual({ outcome: 'merged', head: 'head' });
    expect(calls).toEqual(['auto-merge', 'reread', 'squash head']);
  });

  test('the answer job re-reads state and merged, and a not-open outcome only logs (no comment)', () => {
    const pr = readFileSync('.github/agents/consolidation-pr.ts', 'utf8');
    const approval = pr.slice(pr.indexOf('async function approval'));
    expect(approval).toContain('state: now.state, merged: now.merged');
    const line = approval.split('\n').find((l) => l.includes("result.outcome === 'not-open'"));
    expect(line).toBeDefined();
    expect(line).toContain('return console.log(');
    expect(line).not.toContain('comment(');
  });
});
