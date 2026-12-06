import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HICCUPS_ONLY_SUMMARY, addedSince, hiccupFilesAdded, hiccupsOnlyWhy, newHiccups, startsModel, type Hiccup } from '../.github/agents/consolidation-rules';

// #285, the follow-ups of #246: a due run with no new Diary entries starts the
// model only for hiccups added to main since the last applied run (1), it runs
// without a `diaries` branch and the daily check checks the hiccups out (2),
// and its summary says why it started (4).

const yml = readFileSync('.github/workflows/consolidation.yml', 'utf8');
const dueSrc = readFileSync('.github/agents/consolidation-due.ts', 'utf8');
const addedSrc = readFileSync('.github/agents/consolidation-added.ts', 'utf8');
const applySrc = readFileSync('.github/agents/consolidation-apply.ts', 'utf8');

const OLD = 'docs/agents/hiccups/2026-12-01-120-shots-refused.md';
const NEW = 'docs/agents/hiccups/2026-12-05-150-shots-refused-again.md';
const OTHER = 'docs/agents/hiccups/2026-12-05-151-other.md';
const h = (id: string): Hiccup => ({ id, followUp: 'none', text: '' });

test.describe('only hiccups added since the last applied run count (#285, item 1)', () => {
  test("a commit's added hiccup files count; changed, renamed, nested and other files don't", () => {
    const commits = [
      { files: [{ filename: NEW, status: 'added' }, { filename: OLD, status: 'modified' }, { filename: 'docs/agents/hiccups.md', status: 'modified' }] },
      { files: [{ filename: OTHER, status: 'added' }, { filename: 'docs/agents/hiccups/2026-12-05-152-moved.md', status: 'renamed' }, { filename: 'docs/agents/hiccups/sub/2026-12-05-153-x.md', status: 'added' }] },
      { files: [{ filename: NEW, status: 'added' }, { filename: 'src/pages/index.astro', status: 'added' }] },
      {},
    ];
    expect(hiccupFilesAdded(commits)).toEqual([NEW, OTHER]);
    expect(hiccupFilesAdded([])).toEqual([]);
  });

  test('with no last run every hiccup counts; otherwise only the added ones', () => {
    expect(addedSince([h(OLD), h(NEW)], null).map((x) => x.id)).toEqual([OLD, NEW]);
    expect(addedSince([h(OLD), h(NEW)], [NEW]).map((x) => x.id)).toEqual([NEW]);
    expect(addedSince([h(OLD)], [])).toEqual([]);
  });

  test('one uncited hiccup the last run already read no longer starts the model', () => {
    // OLD is open and cited by no ticket (it repeats nothing), but it was on main before the last run.
    const fresh = addedSince(newHiccups([h(OLD)], []), []);
    expect(startsModel({ entries: 0, newHiccups: fresh.length })).toBe(false);
    // A new one added since does, and a cited new one doesn't.
    expect(startsModel({ entries: 0, newHiccups: addedSince(newHiccups([h(OLD), h(NEW)], []), [NEW]).length })).toBe(true);
    expect(startsModel({ entries: 0, newHiccups: addedSince(newHiccups([h(OLD), h(NEW)], [[NEW]]), [NEW]).length })).toBe(false);
  });

  test("the daily check counts the new hiccups added since the last run, from main's commits", () => {
    // #356: the earlier tickets come from one listing, which also names the closed ones.
    expect(dueSrc).toContain('addedSince(newHiccups(runHiccups(\'HEAD\', { closedCited, today: todayUtc() }), tickets.map((t) => t.cited)), await hiccupFilesAddedSince(last))');
    expect(dueSrc).toContain('const start = verdict.due && startsModel({ entries: batch.length, newHiccups: fresh });');
    expect(addedSrc).toContain('if (!since) return null;');
    expect(addedSrc).toContain("const DIR = 'docs/agents/hiccups';");
    expect(addedSrc).toContain('/commits?sha=main&path=${DIR}&since=${encodeURIComponent(since)}');
    // The decide job's token reads contents, which the commits API needs.
    expect(yml).toMatch(/name: Is it due[\s\S]*?contents: read/);
  });
});

test.describe('a run for hiccups alone without a `diaries` branch (#285, item 2)', () => {
  test("the daily check's sparse checkout holds docs/agents/hiccups, in cone mode", () => {
    const decide = yml.slice(yml.indexOf('name: Is it due'), yml.indexOf('name: Consolidate'));
    expect(decide).toMatch(/sparse-checkout: \|\n\s+\.github\/agents\n\s+docs\/agents\/hiccups\n/);
    expect(decide).not.toContain('sparse-checkout-cone-mode: false');
  });

  test('the model job fetches `diaries` only when the daily check pinned a commit', () => {
    expect(yml).toContain('if [ -n "$DIARIES" ]; then git fetch --no-tags origin diaries; fi');
    expect(yml).not.toMatch(/^\s+git fetch --no-tags origin diaries\n/m);
  });

  test('the context file is written with an empty DIARIES, and still needs OUT and BATCH', () => {
    const dir = mkdtempSync(join(tmpdir(), 'consolidation-285-'));
    try {
      const out = join(dir, 'context.md');
      const env = { PATH: process.env.PATH ?? '', BATCH: '2026-12-09', DIARIES: '', OUT: out };
      execFileSync('node', ['.github/agents/consolidation-context.ts'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env });
      const text = readFileSync(out, 'utf8');
      expect(text).toContain("## This run's batch: 0 new Diary entries");
      expect(text).toMatch(/## Open hiccups: \d+/);
      expect(() => execFileSync('node', ['.github/agents/consolidation-context.ts'], { stdio: 'pipe', env: { ...env, BATCH: '' } })).toThrow(/OUT and BATCH are required/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe("a hiccups-only run's summary says why it started (#285, item 4)", () => {
  test('the daily check names the hiccups and the last run', () => {
    const why = hiccupsOnlyWhy([NEW, OTHER], '2026-12-04T06:00:00Z');
    expect(why).toContain('Started for hiccups alone: no new Diary entries, and 2 open hiccups added since the last run (2026-12-04T06:00:00Z)');
    expect(why).toContain(`- ${NEW}\n- ${OTHER}`);
    expect(hiccupsOnlyWhy([NEW], null)).toContain('1 open hiccup on main (no run yet)');
    expect(dueSrc).toContain('if (start && !batch.length) {');
    expect(dueSrc).toContain('const why = hiccupsOnlyWhy(freshIds, last);');
    expect(dueSrc).toContain('appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${why}\\n\\n`)');
  });

  test("the apply job's summary says it too, before the nothing-to-learn line", () => {
    expect(HICCUPS_ONLY_SUMMARY).toMatch(/^Started for hiccups alone: no new Diary entries since the last run/);
    const i = applySrc.indexOf('if (!batch.length) summary(HICCUPS_ONLY_SUMMARY);');
    expect(i).toBeGreaterThan(applySrc.indexOf('if (!output.lessons.length) {'));
    expect(i).toBeLessThan(applySrc.indexOf('summary(`Nothing new to learn from'));
  });
});
