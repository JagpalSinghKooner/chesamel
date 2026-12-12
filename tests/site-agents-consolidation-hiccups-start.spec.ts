import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { TEMPLATE_HEADINGS, newHiccups, parseOutput, startsModel, ticketsToOpen, type Hiccup, type Repeat } from '../.github/agents/consolidation-rules';

// #246: on a due run, new hiccups alone (no new Diary entries) start the
// Consolidation model, so hiccup tickets open even when there are no Lessons
// (#177's Q4). "New" is #177's Q7: open, and cited by no earlier
// Consolidation ticket's marker.

const yml = readFileSync('.github/workflows/consolidation.yml', 'utf8');
const dueSrc = readFileSync('.github/agents/consolidation-due.ts', 'utf8');
const applySrc = readFileSync('.github/agents/consolidation-apply.ts', 'utf8');

const A = 'docs/agents/hiccups/2026-12-01-120-shots-refused.md';
const B = 'docs/agents/hiccups/2026-12-03-150-shots-refused-again.md';
const C = 'docs/agents/hiccups/2026-12-03-151-other.md';
const h = (id: string): Hiccup => ({ id, followUp: 'none', text: '' });
const body = TEMPLATE_HEADINGS.map((x) => `${x}\n\nText.`).join('\n\n');
const repeat: Repeat = { title: 'Allow the screenshot command', cause: 'The run rules never allow shots.mjs.', hiccups: [A, B], body };

// Runs the apply script up to the point it would call GitHub: a fake token
// and no network, so only its early exits and its first throw are reached.
function apply(env: Record<string, string>): { code: number; out: string } {
  try {
    const out = execFileSync('node', ['.github/agents/consolidation-apply.ts'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'fake', BATCH: '2026-12-09', RUN_URL: 'r', DIARIES: '', ...env },
    });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { code: err.status, out: `${err.stdout}${err.stderr}` };
  }
}

test.describe('which due runs start the model (#246)', () => {
  test('new hiccups alone start it; new Diary entries still do; neither does not', () => {
    expect(startsModel({ entries: 0, newHiccups: 1 })).toBe(true);
    expect(startsModel({ entries: 0, newHiccups: 3 })).toBe(true);
    expect(startsModel({ entries: 2, newHiccups: 0 })).toBe(true);
    expect(startsModel({ entries: 2, newHiccups: 2 })).toBe(true);
    expect(startsModel({ entries: 0, newHiccups: 0 })).toBe(false);
  });

  test('new means open and cited by no earlier Consolidation ticket (Q7)', () => {
    expect(newHiccups([h(A), h(B), h(C)], []).map((x) => x.id)).toEqual([A, B, C]);
    expect(newHiccups([h(A), h(B), h(C)], [[A, B]]).map((x) => x.id)).toEqual([C]);
    expect(newHiccups([h(A), h(B)], [[A], [B]])).toEqual([]);
    // Only hiccups already cited: the model doesn't start for them.
    expect(startsModel({ entries: 0, newHiccups: newHiccups([h(A), h(B)], [[A, B]]).length })).toBe(false);
  });

  test('the daily check writes start= from startsModel, counting new hiccups on main', () => {
    expect(dueSrc).toContain("import { closedCitedOf, consolidationTickets } from './consolidation-earlier.ts';");
    expect(dueSrc).toContain('newHiccups(runHiccups(\'HEAD\', { closedCited, today }), tickets.map((t) => t.cited))');
    expect(dueSrc).toContain('const start = verdict.due && startsModel({ entries: batch.length, newHiccups: fresh });');
    expect(dueSrc).toContain('start=${start}\\n');
  });

  test('the workflow: decide outputs start, the model job runs on it, apply reads it', () => {
    expect(yml).toContain('start: ${{ steps.due.outputs.start }}');
    // #1291: the same rule, beside the canary's own way in.
    expect(yml).toContain("(needs.decide.outputs.due == 'true' && (needs.decide.outputs.entries != '0' || needs.decide.outputs.start == 'true'))");
    expect(yml).toContain('START: ${{ needs.decide.outputs.start }}');
  });
});

test.describe('a due run with new hiccups and no new Diary entries opens hiccup tickets (#246)', () => {
  test('apply goes on past the old no-entries exit when the model started', () => {
    // ENTRIES 0 and an empty batch, but the model started: apply reaches the result check (here a failed run), not the exit.
    const r = apply({ ENTRIES: '0', START: 'true', RESULT: 'failure' });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain('The Consolidate job ended failure; nothing was posted (Q99).');
    expect(r.out).not.toContain('nothing to learn');
  });

  test('apply stops, posting nothing, when the model did not start', () => {
    const r = apply({ ENTRIES: '0', START: 'false', RESULT: 'skipped' });
    expect(r.code).toBe(0);
    expect(r.out).toContain('No new Diary entries and no new hiccups since the last run: nothing to learn, so no pull request and no hiccup ticket.');
  });

  test('an answer with an empty batch validates and its repeat opens a ticket', () => {
    const answer = { outcome: 'nothing', summary: 'No new Diary entries; two hiccups share a cause.', lessons: [], flagged: [], repeats: [repeat] };
    const parsed = parseOutput(JSON.stringify(answer), { roles: ['developer'], batch: [], history: [], hiccups: [h(A), h(B), h(C)] });
    expect(parsed.ok).toBe(true);
    const pick = ticketsToOpen(parsed.ok ? (parsed.output.repeats ?? []) : [], []);
    expect(pick.open.map((r) => r.title)).toEqual(['Allow the screenshot command']);
  });

  test('a Lesson still needs a new Diary entry, so an empty batch proposes none', () => {
    const answer = { outcome: 'lessons', summary: 's', lessons: [{ role: 'developer', title: 'T', text: 'x', entries: ['site-agents/developer/diary/old.md'] }], flagged: [], repeats: [] };
    const parsed = parseOutput(JSON.stringify(answer), { roles: ['developer'], batch: [], history: ['site-agents/developer/diary/old.md'], hiccups: [] });
    expect(parsed.ok).toBe(false);
  });

  test('apply and the daily check read earlier tickets the same way; the run rules cover a hiccups-only run', () => {
    // #356: one listing of the earlier tickets, as the daily check's.
    expect(applySrc).toContain('const earlierTickets = await consolidationTickets();');
    expect(applySrc).toContain('const earlier = earlierTickets.map((t) => t.cited);');
    expect(applySrc).toContain("if (env('START') !== 'true') {");
    expect(readFileSync('.github/agents/run-consolidation.md', 'utf8')).toContain('**A run for hiccups alone (#246).**');
  });
});
