import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { payloadProblem } from '../.github/agents/engine';
import {
  MAX_ROUNDS,
  TITLES,
  behindMain,
  nextAction,
  onlyUrlParityRed,
  outcomeOf,
  posted,
  redReasons,
  roundsUsed,
  touchesUrls,
  urlCommitsMissing,
  type Head,
} from '../.github/agents/review-rules';
import { withCheck } from '../.github/agents/review-fixtures';

// #221: a branch behind main fails `URL parity on Preview` for main's new
// redirects, since the check reads main's inventory but requests a Preview
// built from the branch. That red starts a `rebase` run and isn't a fix round,
// once per head. And every fix round merges main first.

const urlRed = redReasons(withCheck('URL parity on Preview', 'failure'));
const buildRed = redReasons(withCheck('Build and test', 'failure'));
const bothRed = redReasons([...withCheck('URL parity on Preview', 'failure').filter((c) => c.name !== 'Build and test'), { name: 'Build and test', status: 'completed', conclusion: 'failure' }]);

const redirects = { sha: 'aaaaaaa1111', files: ['public/_redirects', 'urls/inventory.json'] };
const inventoryOnly = { sha: 'bbbbbbb2222', files: ['urls/live-urls.txt'] };
const other = { sha: 'ccccccc3333', files: ['src/pages/index.astro', 'docs/changes-from-live.md', 'public/robots.txt', 'tests/urls.spec.ts'] };

const base = { outcome: 'red-check' as const, agentPr: true, reviewsOnHead: [] as string[] };

test.describe('which files make a branch stale (Q16)', () => {
  test('public/_redirects and anything under urls/ count; nothing else does', () => {
    expect(touchesUrls('public/_redirects')).toBe(true);
    expect(touchesUrls('urls/inventory.json')).toBe(true);
    expect(touchesUrls('public/_headers')).toBe(false);
    expect(touchesUrls('src/urls/x.ts')).toBe(false);
    expect(touchesUrls('tests/urls.spec.ts')).toBe(false);
  });

  test('only the missing commits that touched them are named', () => {
    expect(urlCommitsMissing([redirects, other, inventoryOnly])).toEqual([redirects.sha, inventoryOnly.sha]);
    expect(urlCommitsMissing([other])).toEqual([]);
    expect(urlCommitsMissing([])).toEqual([]);
  });
});

test.describe('the guard (Q4, Q10, Q16)', () => {
  test('a red URL parity on a branch missing a redirects commit on main is behind main, and starts rebase uncounted', () => {
    expect(onlyUrlParityRed(urlRed)).toBe(true);
    const behind = behindMain({ ...base, reasons: urlRed, urlCommits: urlCommitsMissing([other, redirects]) });
    expect(behind).toBe(true);
    expect(nextAction({ outcome: 'behind', agentPr: true, rebaseHead: false, roundsBefore: MAX_ROUNDS })).toEqual({ do: 'rebase' });
  });

  test('missing only other commits on main, the red counts as normal', () => {
    expect(behindMain({ ...base, reasons: urlRed, urlCommits: urlCommitsMissing([other]) })).toBe(false);
    expect(nextAction({ outcome: 'red-check', agentPr: true, rebaseHead: false, roundsBefore: 0 })).toEqual({ do: 'wake', round: 1 });
  });

  test('a second red on the same head after the rebase counts', () => {
    const p = posted({ outcome: 'behind', reasons: urlRed, urlCommits: [redirects.sha], action: { do: 'rebase' }, run: 'r' });
    expect(behindMain({ ...base, reasons: urlRed, urlCommits: [redirects.sha], reviewsOnHead: [p.title] })).toBe(false);
  });

  test('any other red check alongside it, or instead of it, counts (Q10)', () => {
    expect(onlyUrlParityRed(bothRed)).toBe(false);
    expect(onlyUrlParityRed(buildRed)).toBe(false);
    expect(onlyUrlParityRed([])).toBe(false);
    expect(behindMain({ ...base, reasons: bothRed, urlCommits: [redirects.sha] })).toBe(false);
    expect(behindMain({ ...base, reasons: buildRed, urlCommits: [redirects.sha] })).toBe(false);
  });

  test('only a red check on an agent pull request is guarded', () => {
    expect(behindMain({ ...base, agentPr: false, reasons: urlRed, urlCommits: [redirects.sha] })).toBe(false);
    expect(behindMain({ ...base, outcome: 'send-back', reasons: urlRed, urlCommits: [redirects.sha] })).toBe(false);
    expect(nextAction({ outcome: 'behind', agentPr: false, rebaseHead: false, roundsBefore: 0 })).toEqual({ do: 'comment' });
  });
});

test.describe('the round count', () => {
  const red = `${TITLES['red-check']}: 1 failing`;
  const head = (sha: string, reviews: string[]): Head => ({ sha, reviews, rebase: false });

  test('a Behind main head never counts; a red on it after the guard does', () => {
    const behind = posted({ outcome: 'behind', reasons: urlRed, urlCommits: [redirects.sha], action: { do: 'rebase' }, run: 'r' }).title;
    expect(outcomeOf(behind)).toBe('behind');
    expect(roundsUsed([head('a', [behind])])).toBe(0);
    expect(roundsUsed([head('a', [behind, red])])).toBe(1);
  });

  test('the posted review says it is no fix round and names the commits', () => {
    const p = posted({ outcome: 'behind', reasons: urlRed, urlCommits: [redirects.sha], action: { do: 'rebase' }, run: 'r', role: 'seo-specialist' });
    expect(p.conclusion).toBe('failure');
    expect(p.title).toBe(TITLES.behind);
    expect(p.summary).toContain('`aaaaaaa`');
    expect(p.summary).toContain('The SEO Specialist is starting a rebase run');
    expect(p.summary).toContain('isn’t one of the fix rounds (#221)');
  });
});

test.describe('the rebase run', () => {
  test('`rebase` is a payload kind that needs a ticket', () => {
    expect(payloadProblem({ kind: 'rebase', ticket: 85, actor: 'chesamel-bot[bot]', message: '208' })).toBeNull();
    expect(payloadProblem({ kind: 'rebase', ticket: null, actor: 'chesamel-bot[bot]', message: '208' })).toMatch(/needs a ticket/);
  });

  test('the verdict job sends it and the dispatcher starts the Role in mode rebase', () => {
    const verdict = readFileSync('.github/agents/verdict.ts', 'utf8');
    expect(verdict).toContain("dispatch({ kind: 'rebase', ticket: ticket!, actor: BOT, message: String(number) })");
    expect(verdict).toContain('`/compare/${sha}...main`');
    const dispatch = readFileSync('.github/agents/dispatch.ts', 'utf8');
    expect(dispatch).toContain("if (p.kind === 'rebase') await rebase(p.ticket!, workflows);");
    expect(dispatch).toMatch(/async function rebase[\s\S]*?startJob\(file, \{ ticket: String\(n\), mode: 'rebase' \}\)/);
  });
});

test.describe('every fix round merges main first (Q5, Q11)', () => {
  for (const f of ['run-developer.md', 'run-content-writer.md', 'run-seo-specialist.md']) {
    test(f, () => {
      const text = readFileSync(`.github/agents/${f}`, 'utf8');
      const fix = text.slice(text.indexOf('### Mode `fix`'));
      const step1 = fix.split('\n').find((l) => l.startsWith('1. '));
      expect(step1, f).toBeDefined();
      expect(step1!).toContain('always `git merge origin/main` first (never rebase)');
      expect(step1!).not.toMatch(/if .*fix needs/i);
      expect(fix).not.toContain('git rebase');
    });
  }
});
