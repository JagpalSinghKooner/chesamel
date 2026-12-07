import { test, expect } from '@playwright/test';
import { READY } from '../.github/agents/engine.ts';
import {
  MAIN_RED_COMMIT,
  MAIN_RED_LABELS,
  MAIN_RED_MARKER,
  MAX_NAMED,
  failingTests,
  mainRedComment,
  mainRedTicket,
  mergedPull,
  openMainRed,
  type FailedJob,
} from '../.github/agents/main-red-rules.ts';

// A red full suite on main (#792): the ticket main-red.yml's job opens.

const SHA = 'abcdef0123456789abcdef0123456789abcdef01';
const RUN = 'https://github.com/o/r/actions/runs/9';
const job = (name: string, ...titles: (string | { title?: string; path?: string; level?: string })[]): FailedJob => ({
  name,
  url: `https://github.com/o/r/actions/runs/9/job/${name.length}`,
  annotations: titles.map((t) => (typeof t === 'string' ? { title: t, path: 'tests/x.spec.ts', annotation_level: 'failure', message: 'Error' } : { title: t.title, path: t.path, annotation_level: t.level ?? 'failure' })),
});
const smoke = '[chromium] › smoke.spec.ts:5:3 › /contact/ loads without errors';
const a11y = '[chromium] › a11y.spec.ts:9:3 › /contact/ has no WCAG AA violations';

test.describe('the failing tests', () => {
  test("Playwright's failure annotations, one per test, sorted, across the shards", () => {
    expect(failingTests([job('Test shard 1 of 3', smoke, smoke), job('Test shard 3 of 3', a11y)])).toEqual([a11y, smoke]);
  });

  test("GitHub's own exit-code line and notices are left out", () => {
    expect(failingTests([job('Test shard 1 of 3', { title: '', path: '.github', level: 'failure' }, { title: 'Slow Test', path: 'tests/x.spec.ts', level: 'warning' })])).toEqual([]);
  });

  test('an annotation with only a spec path still names it', () => {
    expect(failingTests([job('Test shard 2 of 3', { title: 'Error: boom', path: 'tests/home.spec.ts' })])).toEqual(['tests/home.spec.ts › Error: boom']);
  });
});

test.describe('the merged pull request', () => {
  test('from the commit\'s pulls, the merged one', () => {
    expect(mergedPull([{ number: 3, title: 'Open', merged_at: null }, { number: 7, title: 'Merged', merged_at: '2026-12-07T00:00:00Z' }], 'x')).toEqual({ number: 7, title: 'Merged' });
  });

  test('else from the squash subject\'s "(#n)"', () => {
    expect(mergedPull([], 'Keep the slider hidden (#706) (#784)')).toEqual({ number: 784, title: 'Keep the slider hidden (#706)' });
    expect(mergedPull([], 'A direct commit')).toBeNull();
  });
});

test.describe('the ticket', () => {
  const r = { sha: SHA, pull: { number: 784, title: 'Keep the slider hidden' }, jobs: [job('Test shard 1 of 3', smoke, a11y)], runUrl: RUN };

  test('a role:developer priority:high ticket naming the tests, the merge and the run', () => {
    const t = mainRedTicket(r);
    expect(t.title).toBe('Full suite red on main after #784: 2 failing tests');
    expect(t.labels).toEqual(['role:developer', 'priority:high']);
    expect(MAIN_RED_LABELS).not.toContain(READY);
    for (const part of [MAIN_RED_MARKER, MAIN_RED_COMMIT(SHA), '#784 (Keep the slider hidden), merged as abcdef0', RUN, `\`${smoke}\``, `\`${a11y}\``]) expect(t.body).toContain(part);
  });

  test("it carries the ticket template's sections, Settled decisions included", () => {
    const t = mainRedTicket(r);
    for (const h of ['## Parent', '## What to build', '## Settled decisions', '## Acceptance criteria', '## Out of scope']) expect(t.body).toContain(h);
    expect(t.body).toContain('needs-info');
    expect(t.body).toContain('Nothing is rolled back');
  });

  test('a shard that failed before any test names its job instead', () => {
    const t = mainRedTicket({ ...r, pull: null, jobs: [job('Test shard 2 of 3')] });
    expect(t.title).toBe('Full suite red on main after abcdef0: a failed shard');
    expect(t.body).toContain('No failing test was named');
    expect(t.body).toContain('[Test shard 2 of 3](');
  });

  test(`at most ${MAX_NAMED} tests named, the rest counted`, () => {
    const many = Array.from({ length: MAX_NAMED + 5 }, (_, i) => `[chromium] › x.spec.ts:${i}:1 › test ${String(i).padStart(2, '0')}`);
    const t = mainRedTicket({ ...r, jobs: [job('Test shard 1 of 3', ...many)] });
    expect(t.body).toContain('…and 5 more');
    expect(t.body.match(/^- `/gm)).toHaveLength(MAX_NAMED);
  });

  test('a later red commit is a comment carrying its own marker', () => {
    const c = mainRedComment({ ...r, sha: 'ffff' + SHA.slice(4) });
    expect(c).toContain(MAIN_RED_COMMIT('ffff' + SHA.slice(4)));
    expect(c).toContain(`\`${smoke}\``);
    expect(c).not.toContain(MAIN_RED_MARKER);
  });
});

test('the open ticket: the lowest open issue carrying the marker, never a pull request', () => {
  const issues = [
    { number: 9, body: `${MAIN_RED_MARKER}\nx` },
    { number: 4, body: 'Not ours' },
    { number: 6, body: `${MAIN_RED_MARKER}\ny` },
    { number: 2, body: MAIN_RED_MARKER, pull_request: {} },
    { number: 1, body: null },
  ];
  expect(openMainRed(issues)?.number).toBe(6);
  expect(openMainRed([{ number: 4, body: 'Not ours' }])).toBeNull();
});
