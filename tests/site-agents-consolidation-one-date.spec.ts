import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { HICCUP_MARK, closedCitedOf, consolidationTicketsOf, hiccupFromFile, openHiccups, todayFrom } from '../.github/agents/consolidation-rules';
import { countingFromEnv, todayUtc } from '../.github/agents/consolidation-git';
import { BOT } from '../.github/agents/engine';

// #476, the Project Manager's decisions of 6 Dec 2026:
// 1. one date per run: the daily check works the date out once and passes it,
//    as TODAY, to the model job and Apply, so a run crossing midnight UTC uses
//    one date for #356's 30-day rule (and its branch name);
// 3. a Consolidation ticket closed as not planned still retires its hiccups.

type Step = { id?: string; name?: string; run?: string; env?: Record<string, string> };
type Job = { outputs?: Record<string, string>; steps?: Step[] };
const jobs = parse(readFileSync('.github/workflows/consolidation.yml', 'utf8')).jobs as Record<string, Job>;
const stepRunning = (job: Job, script: string) => job.steps?.find((s) => s.run?.includes(script));

const withToday = <T>(value: string | undefined, f: () => T): T => {
  const before = process.env.TODAY;
  if (value === undefined) delete process.env.TODAY;
  else process.env.TODAY = value;
  try {
    return f();
  } finally {
    if (before === undefined) delete process.env.TODAY;
    else process.env.TODAY = before;
  }
};

test.describe('the workflow passes the daily check\'s date to both jobs', () => {
  test('the daily check outputs today from its due step', () => {
    expect(jobs.decide.outputs?.today).toBe('${{ steps.due.outputs.today }}');
    expect(readFileSync('.github/agents/consolidation-due.ts', 'utf8')).toContain('today=${today}');
  });

  test('the model job gets it on the context and schema steps', () => {
    for (const script of ['consolidation-context.ts', 'consolidation-tools.ts']) {
      expect(stepRunning(jobs.work, script)?.env?.TODAY, script).toBe('${{ needs.decide.outputs.today }}');
    }
  });

  test('Apply gets it, and its batch (the branch name) is the same day', () => {
    const step = stepRunning(jobs.apply, 'consolidation-apply.ts');
    expect(step?.env?.TODAY).toBe('${{ needs.decide.outputs.today }}');
    expect(step?.env?.BATCH).toBe('${{ needs.decide.outputs.batch }}');
    const due = readFileSync('.github/agents/consolidation-due.ts', 'utf8');
    expect(due).toContain('const name = today;');
  });

  test('the daily check works the date out once and counts with it (#584)', () => {
    const due = readFileSync('.github/agents/consolidation-due.ts', 'utf8');
    expect(due.match(/todayUtc\(\)/g) ?? []).toHaveLength(1);
    expect(due).toContain('const today = todayUtc();');
    expect(due).toContain("runHiccups('HEAD', { closedCited, today })");
  });

  test('the scripts count with todayUtc(), which reads TODAY', () => {
    expect(readFileSync('.github/agents/consolidation-apply.ts', 'utf8')).toContain('today: todayUtc()');
    expect(readFileSync('.github/agents/consolidation-git.ts', 'utf8')).toContain('todayFrom(process.env.TODAY)');
  });
});

test.describe('TODAY over the clock', () => {
  test('a valid TODAY wins; unset or empty, the clock\'s UTC day', () => {
    const clock = new Date('2026-12-07T00:00:05Z');
    expect(todayFrom('2026-12-06', clock)).toBe('2026-12-06');
    expect(todayFrom(undefined, clock)).toBe('2026-12-07');
    expect(todayFrom('', clock)).toBe('2026-12-07');
    expect(withToday('2026-12-06', () => todayUtc())).toBe('2026-12-06');
    expect(withToday('2026-12-06', () => countingFromEnv().today)).toBe('2026-12-06');
    expect(withToday(undefined, () => todayUtc())).toBe(new Date().toISOString().slice(0, 10));
  });

  test('an invalid TODAY fails loudly', () => {
    for (const bad of ['2026-13-01', '2026-02-30', '6 Dec 2026', '2026-12-6', '2026-12-06T00:00:00Z', ' ']) {
      expect(() => todayFrom(bad), bad).toThrow(/TODAY must be a date as YYYY-MM-DD/);
    }
    expect(() => withToday('tomorrow', () => todayUtc())).toThrow(/TODAY must be a date/);
  });

  test('a hiccup 30 days before TODAY counts, though the clock is already a day later', () => {
    const h = hiccupFromFile('docs/agents/hiccups/2026-11-06-1-x.md', '---\ndate: 2026-11-06\nticket: 1\ncost: x\nfollowUp: none\n---\n\n## What happened\n\nx\n');
    const clock = new Date('2026-12-07T00:00:05Z'); // the run crossed midnight
    expect(openHiccups([h], { closedCited: [], today: todayFrom('2026-12-06', clock) }).map((x) => x.id)).toEqual([h.id]);
    expect(openHiccups([h], { closedCited: [], today: todayFrom(undefined, clock) })).toEqual([]);
  });
});

test.describe('closed as not planned still retires its hiccups', () => {
  test('either state reason counts as closed; an open ticket does not', () => {
    const issue = (n: number, ids: string[], state: string, state_reason: string | null) => ({ number: n, body: `x\n\n${HICCUP_MARK(ids)}`, state, state_reason, user: { login: BOT } });
    const tickets = consolidationTicketsOf([
      issue(1, ['docs/agents/hiccups/a.md', 'docs/agents/hiccups/b.md'], 'closed', 'not_planned'),
      issue(2, ['docs/agents/hiccups/c.md'], 'closed', 'completed'),
      issue(3, ['docs/agents/hiccups/d.md'], 'open', null),
      { ...issue(4, ['docs/agents/hiccups/e.md'], 'closed', 'not_planned'), user: { login: 'someone' } },
    ]);
    expect(tickets.map((t) => t.closed)).toEqual([true, true, false]);
    expect(closedCitedOf(tickets).sort()).toEqual(['docs/agents/hiccups/a.md', 'docs/agents/hiccups/b.md', 'docs/agents/hiccups/c.md']);
  });
});
