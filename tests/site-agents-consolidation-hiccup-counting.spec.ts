import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { HICCUP_MAX_AGE_DAYS, closedCitedOf, closedHiccupsFromEnv, hiccupFromFile, hiccupsFromTable, openHiccups, tableDate, tooOld } from '../.github/agents/consolidation-rules';

// #356: open hiccups only grew (133 in Consolidation's context on 4 Dec). Two
// rules, the Project Manager's answers of 4 and 5 Dec 2026:
// 1. a hiccup stops counting once a Consolidation ticket that cites it is closed;
// 2. a hiccup more than 30 days old stops counting, with no exception in code
//    (hiccups carry no cause field): a newer open hiccup with the same cause is
//    still read, and carries it. `followUp: none` stays allowed.

const file = (name: string, date: string | null, followUp = 'none') =>
  hiccupFromFile(`docs/agents/hiccups/${name}`, `---\n${date ? `date: ${date}\n` : ''}ticket: 1\ncost: x\nfollowUp: ${followUp}\n---\n\n## What happened\n\nx\n`);

test.describe('the day a hiccup was logged', () => {
  test("a file's frontmatter date, else its name's", () => {
    expect(file('2026-11-29-1-x.md', '2026-11-30').date).toBe('2026-11-30');
    expect(file('2026-11-29-1-x.md', null).date).toBe('2026-11-29');
    expect(file('no-date.md', null).date).toBeUndefined();
  });

  test("the old table's \"1 Dec 2026\"", () => {
    expect(tableDate('1 Dec 2026')).toBe('2026-12-01');
    expect(tableDate('29 Nov 2026')).toBe('2026-11-29');
    expect(tableDate('yesterday')).toBeUndefined();
    const table = '| Date | Ticket | What happened | Cost | Workaround | Follow-up |\n| --- | --- | --- | --- | --- | --- |\n| 1 Dec 2026 | #1 | a | b | c | None |\n';
    expect(hiccupsFromTable(table)[0].date).toBe('2026-12-01');
  });
});

test.describe('rule 2: more than 30 days old stops counting', () => {
  test('30 days old still counts; 31 does not; no readable date still counts', () => {
    expect(HICCUP_MAX_AGE_DAYS).toBe(30);
    expect(tooOld({ date: '2026-11-05' }, '2026-12-05')).toBe(false);
    expect(tooOld({ date: '2026-11-04' }, '2026-12-05')).toBe(true);
    expect(tooOld({}, '2026-12-05')).toBe(false);
  });

  test('an old hiccup drops out and a newer one with the same cause stays, carrying it', () => {
    const old = file('2026-11-01-1-shots-refused.md', '2026-11-01');
    const newer = file('2026-12-04-2-shots-refused-again.md', '2026-12-04');
    expect(openHiccups([old, newer], { closedCited: [], today: '2026-12-05' }).map((h) => h.id)).toEqual([newer.id]);
  });
});

test.describe('rule 1: cited by a closed Consolidation ticket stops counting', () => {
  const a = file('2026-12-01-1-a.md', '2026-12-01');
  const b = file('2026-12-02-2-b.md', '2026-12-02');
  const c = file('2026-12-03-3-c.md', '2026-12-03');

  test('only the closed tickets count; an open one leaves its hiccups open (not new, but read)', () => {
    const closed = closedCitedOf([
      { cited: [a.id, b.id], closed: true },
      { cited: [c.id], closed: false },
    ]);
    expect(closed.sort()).toEqual([a.id, b.id].sort());
    expect(openHiccups([a, b, c], { closedCited: closed, today: '2026-12-05' }).map((h) => h.id)).toEqual([c.id]);
  });

  test("a follow-up naming a ticket still closes it as before (Q6), and followUp: none stays allowed", () => {
    const named = file('2026-12-04-4-d.md', '2026-12-04', '#400');
    const none = file('2026-12-04-5-e.md', '2026-12-04', 'none');
    expect(openHiccups([named, none], { closedCited: [], today: '2026-12-05' }).map((h) => h.id)).toEqual([none.id]);
  });

  test('CLOSED_HICCUPS, as the daily check passes it to the model job, keeps only hiccup ids', () => {
    expect(closedHiccupsFromEnv(`${a.id} docs/agents/hiccups.md#row-3  not-an-id`)).toEqual([a.id, 'docs/agents/hiccups.md#row-3']);
    expect(closedHiccupsFromEnv(undefined)).toEqual([]);
  });
});

test.describe('every reader uses the rules', () => {
  test('the daily check writes closed_hiccups; the model job gets it as CLOSED_HICCUPS on both steps', () => {
    const due = readFileSync('.github/agents/consolidation-due.ts', 'utf8');
    expect(due).toContain("closed_hiccups=${closedCited.join(' ')}");
    const yml = readFileSync('.github/workflows/consolidation.yml', 'utf8');
    expect(yml).toContain('closed_hiccups: ${{ steps.due.outputs.closed_hiccups }}');
    expect(yml.match(/CLOSED_HICCUPS: \$\{\{ needs\.decide\.outputs\.closed_hiccups \}\}/g)).toHaveLength(2);
  });

  test('the context file and the schema read the same counting rules; apply reads closed tickets itself', () => {
    for (const f of ['consolidation-context.ts', 'consolidation-tools.ts']) {
      expect(readFileSync(`.github/agents/${f}`, 'utf8'), f).toContain("runHiccups('HEAD', countingFromEnv())");
    }
    expect(readFileSync('.github/agents/consolidation-apply.ts', 'utf8')).toContain("runHiccups('HEAD', { closedCited: closedCitedOf(earlierTickets), today: todayUtc() })");
  });
});
