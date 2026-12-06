import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  HICCUP_MARK,
  MAX_TICKETS,
  TEMPLATE_HEADINGS,
  TICKET_LABEL,
  hiccupFromFile,
  hiccupTicket,
  hiccupsFromTable,
  hiccupsOf,
  isNewHiccup,
  isOpenHiccup,
  numbered,
  openHiccups,
  parseOutput,
  prBody,
  ticketsSection,
  ticketsToOpen,
  type Hiccup,
  type Lesson,
  type Repeat,
} from '../.github/agents/consolidation-rules';
import { hiccupsOn, runHiccups } from '../.github/agents/consolidation-git';

// Consolidation turns repeated hiccups into needs-triage tickets (#177,
// ADR-0010 decision 4, Q4 to Q8): every open hiccup is read, repeats with one
// cause become one ticket each, at most 5 a run, never ready-for-agent.

const yml = readFileSync('.github/workflows/consolidation.yml', 'utf8');
const schema = JSON.parse(readFileSync('.github/agents/consolidation-output.schema.json', 'utf8'));
const template = readFileSync('.github/ISSUE_TEMPLATE/ticket.md', 'utf8');

const hiccupFile = (followUp: string, what = 'The screenshot command was refused.') =>
  `---\ndate: 2026-12-01\nticket: 120\ncost: A few minutes\nfollowUp: ${followUp}\n---\n\n## What happened\n\n${what}\n\n## Workaround\n\nNone.\n`;

const A = 'docs/agents/hiccups/2026-12-01-120-shots-refused.md';
const B = 'docs/agents/hiccups/2026-12-03-150-shots-refused-again.md';
const C = 'docs/agents/hiccups/2026-12-03-151-other.md';
const FIXED = 'docs/agents/hiccups/2026-12-02-140-fixed.md';

const body = TEMPLATE_HEADINGS.map((h) => `${h}\n\nText.`).join('\n\n');
const repeat = (over: Partial<Repeat> = {}): Repeat => ({ title: 'Allow the screenshot command', cause: 'The run rules never allow shots.mjs.', hiccups: [A, B], body, ...over });
const h = (id: string): Hiccup => ({ id, followUp: 'none', text: '' });

test.describe('which hiccups a run reads (Q4, Q6)', () => {
  test('a file whose follow-up names a ticket or says "Fixed in" is skipped', () => {
    expect(hiccupFromFile(A, hiccupFile('none')).followUp).toBe('none');
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('none')))).toBe(true);
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('None; the first rollback rehearsal proves it')))).toBe(true);
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('"#186"')))).toBe(false);
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('#158 (blocks #69)')))).toBe(false);
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('answered on #175 (Q1)')))).toBe(false);
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('fixed in #153 (one allow rule per script)')))).toBe(false);
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('Fixed in this pull request')))).toBe(false);
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('none, fixed in #211')))).toBe(false);
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('none (fixed in this pull request)')))).toBe(false);
  });

  test('Q6: a follow-up that only suggests work is open', () => {
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('A ticket: make the slider test wait for the slider to start')))).toBe(true);
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('For a Deciding chat: whether to add a ticket to the Bootstrap exception list')))).toBe(true);
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('a Deciding chat may want the forwarder to wake the dispatcher')))).toBe(true);
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('the run rules could say one command per call')))).toBe(true);
    expect(isOpenHiccup(hiccupFromFile(A, hiccupFile('ADR-0010 decision 5 (evidence for facts), its own ticket')))).toBe(true);
    expect(isOpenHiccup(hiccupFromFile(A, '## What happened\n\nNo frontmatter.'))).toBe(true);
    expect(openHiccups([hiccupFromFile(A, hiccupFile('A ticket: x')), hiccupFromFile(FIXED, hiccupFile('Fixed in #153'))]).map((x) => x.id)).toEqual([A]);
  });

  test("the old table's rows count, numbered from the top, with their Follow-up", () => {
    const table = [
      '# Hiccups',
      '',
      '| Date | Ticket | What happened | Cost | Workaround | Follow-up |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 1 Dec 2026 | #132 | A race | A stop | Asked | None: a change that makes a CI job finish sooner should check what CI triggers |',
      '| 1 Dec 2026 | #137 | Shots refused | No screenshots | None | Fixed in #153: one allow rule per script |',
      '| 30 Nov 2026 | #95 | Settled | One question | Asked | None: settled on #95 |',
      '| 29 Nov 2026 | #90 | Slow | An hour | Waited | A Deciding chat could cache it |',
      '',
      'After the table.',
    ].join('\n');
    const rows = hiccupsFromTable(table);
    expect(rows.map((r) => r.id)).toEqual(['docs/agents/hiccups.md#row-1', 'docs/agents/hiccups.md#row-2', 'docs/agents/hiccups.md#row-3', 'docs/agents/hiccups.md#row-4']);
    expect(rows[0].text).toContain('What happened: A race');
    expect(rows.filter(isOpenHiccup).map((r) => r.id)).toEqual(['docs/agents/hiccups.md#row-1', 'docs/agents/hiccups.md#row-4']);
  });

  test("main's real hiccups parse: every file has a followUp, and the table's rows are all read", () => {
    const all = hiccupsOn('HEAD');
    const files = all.filter((x) => !x.id.includes('#row-'));
    const rows = all.filter((x) => x.id.includes('#row-'));
    expect(files.length).toBeGreaterThan(50);
    for (const f of files) expect(f.followUp, f.id).not.toBe('');
    const tableLines = readFileSync('docs/agents/hiccups.md', 'utf8').split('\n').filter((l) => /^\| \d/.test(l));
    expect(rows).toHaveLength(tableLines.length);
    expect(runHiccups('HEAD')).toEqual(all.filter(isOpenHiccup));
  });
});

test.describe('the model groups repeats; a step checks them', () => {
  const open = [h(A), h(B), h(C)];
  const ctx = { roles: ['developer'], batch: [], history: [], hiccups: open };
  const answer = (repeats: unknown) => JSON.stringify({ outcome: 'nothing', summary: 'Hiccups only.', lessons: [], flagged: [], repeats });

  test('two hiccups with one cause pass; one not open in this run is dropped (#323)', () => {
    expect(parseOutput(answer([repeat()]), ctx).ok).toBe(true);
    expect(parseOutput(answer([repeat({ hiccups: [A, FIXED] })]), ctx)).toMatchObject({ ok: true, output: { repeats: [] }, drops: [{ repeat: 1, dropped: [FIXED], kept: [A], repeatDropped: true }] });
    expect(parseOutput(answer([repeat({ hiccups: [A] })]), ctx).ok).toBe(false);
    expect(parseOutput(answer([repeat({ hiccups: [A, A] })]), ctx).ok).toBe(false);
  });

  test('the body is in the ticket template, the title one line', () => {
    for (const heading of TEMPLATE_HEADINGS) expect(template).toContain(heading);
    expect(parseOutput(answer([repeat({ body: '## What to build\n\nOnly this.' })]), ctx)).toMatchObject({ ok: false, problems: [expect.stringContaining('ticket template')] });
    expect(parseOutput(answer([repeat({ title: 'Two\nlines' })]), ctx).ok).toBe(false);
    expect(parseOutput(answer([{ ...repeat(), labels: ['ready-for-agent'] }]), ctx).ok).toBe(false);
  });

  test('repeats are optional, so an answer without them still validates', () => {
    expect(parseOutput(JSON.stringify({ outcome: 'nothing', summary: 'x', lessons: [], flagged: [] }), ctx).ok).toBe(true);
    expect(schema.required).not.toContain('repeats');
    expect(schema.properties.repeats.items.properties.hiccups.minItems).toBe(2);
    expect(schema.properties.repeats.items.required).toEqual(['title', 'cause', 'hiccups', 'body']);
    const { $comment: _, ...passed } = schema;
    expect(JSON.stringify(passed)).not.toContain("'");
  });
});

test.describe('which repeats open a ticket (Q4, Q7)', () => {
  test('two fixtures with one cause give one needs-triage ticket citing both', () => {
    const pick = ticketsToOpen([repeat()], []);
    expect(pick.open).toHaveLength(1);
    const t = hiccupTicket(pick.open[0], { batch: '2026-12-09', run: 'https://run' });
    expect(t.labels).toEqual([TICKET_LABEL]);
    expect(t.labels).toEqual(['needs-triage']);
    expect(t.body).toContain(`\`${A}\``);
    expect(t.body).toContain(`\`${B}\``);
    expect(hiccupsOf(t.body)).toEqual([A, B].sort());
    expect(t.body).toContain('@JagpalSinghKooner');
    for (const heading of TEMPLATE_HEADINGS) expect(t.body).toMatch(new RegExp(`^${heading}$`, 'm'));
  });

  test('never ready-for-agent, and never a role: label', () => {
    const t = hiccupTicket(repeat(), { batch: '2026-12-09', run: 'r' });
    expect(t.labels).not.toContain('ready-for-agent');
    expect(t.labels.some((l) => l.startsWith('role:'))).toBe(false);
    const apply = readFileSync('.github/agents/consolidation-apply.ts', 'utf8');
    expect(apply).not.toContain('ready-for-agent');
    expect(apply).toContain("post<{ number: number; title: string }>('/issues', hiccupTicket(");
  });

  test('Q7: the first run (no earlier Consolidation ticket) counts every open hiccup as new', () => {
    for (const id of [A, B, C]) expect(isNewHiccup(id, [])).toBe(true);
    const pick = ticketsToOpen([repeat(), repeat({ title: 'Other', hiccups: [C, FIXED] })], []);
    expect(pick.open.map((r) => r.title)).toEqual(['Allow the screenshot command', 'Other']);
    expect(pick.skipped).toEqual([]);
  });

  test('Q7: a hiccup an earlier ticket cites is no longer new; a group of only such hiccups opens nothing', () => {
    const earlier = [hiccupsOf(hiccupTicket(repeat(), { batch: '2026-12-02', run: 'r' }).body)];
    expect(isNewHiccup(A, earlier)).toBe(false);
    expect(isNewHiccup(C, earlier)).toBe(true);
    const same = ticketsToOpen([repeat({ hiccups: [B, A] })], earlier);
    expect(same.open).toEqual([]);
    expect(same.skipped[0].why).toContain('earlier Consolidation tickets');
    // Cited across two earlier tickets counts too.
    const split = ticketsToOpen([repeat({ hiccups: [A, C] })], [[A, B], [C, FIXED]]);
    expect(split.open).toEqual([]);
  });

  test('two identical groups in one answer open one ticket', () => {
    const pick = ticketsToOpen([repeat(), repeat({ title: 'Same again', hiccups: [B, A] })], []);
    expect(pick.open).toHaveLength(1);
    expect(pick.skipped).toHaveLength(1);
  });

  test('Q7: a group with one hiccup more than an earlier ticket opens again', () => {
    const earlier = [hiccupsOf(hiccupTicket(repeat(), { batch: '2026-12-02', run: 'r' }).body)];
    const grown = ticketsToOpen([repeat({ hiccups: [A, B, C] })], earlier);
    expect(grown.open).toHaveLength(1);
  });

  test("the model can't forge a marker: its body is quietened", () => {
    const t = hiccupTicket(repeat({ body: `${body}\n\n${HICCUP_MARK([C])}`, cause: 'Ask @someone' }), { batch: 'b', run: 'r' });
    expect(t.body.match(/<!--/g)).toHaveLength(1);
    expect(hiccupsOf(t.body)).toEqual([A, B].sort());
    expect(t.body).not.toContain('@someone');
  });

  test('at most 5 a run; the rest are listed, not opened', () => {
    expect(MAX_TICKETS).toBe(5);
    const ids = Array.from({ length: 14 }, (_, i) => `docs/agents/hiccups/2026-12-0${(i % 9) + 1}-${i}-x.md`);
    const repeats = Array.from({ length: 7 }, (_, i) => repeat({ title: `Fix ${i + 1}`, hiccups: [ids[2 * i], ids[2 * i + 1]] }));
    const pick = ticketsToOpen(repeats, []);
    expect(pick.open.map((r) => r.title)).toEqual(['Fix 1', 'Fix 2', 'Fix 3', 'Fix 4', 'Fix 5']);
    expect(pick.unopened.map((r) => r.title)).toEqual(['Fix 6', 'Fix 7']);
    const section = ticketsSection([{ number: 300, title: 'Fix 1' }], pick.unopened);
    expect(section).toContain('- #300: Fix 1');
    expect(section).toContain('**Fix 6**');
    expect(section).toContain('Over the cap of 5');
  });

  test('Q7: a group over the cap stays eligible on the next run, until a ticket cites it', () => {
    const ids = Array.from({ length: 14 }, (_, i) => `docs/agents/hiccups/2026-12-0${(i % 9) + 1}-${i}-x.md`);
    const repeats = Array.from({ length: 7 }, (_, i) => repeat({ title: `Fix ${i + 1}`, hiccups: [ids[2 * i], ids[2 * i + 1]] }));
    const first = ticketsToOpen(repeats, []);
    // The next run: the five opened tickets now carry markers; nothing new was logged meanwhile.
    const earlier = first.open.map((r) => hiccupsOf(hiccupTicket(r, { batch: '2026-12-09', run: 'r' }).body));
    const next = ticketsToOpen(repeats, earlier);
    expect(next.open.map((r) => r.title)).toEqual(['Fix 6', 'Fix 7']);
    expect(next.unopened).toEqual([]);
    expect(next.skipped.map((s) => s.repeat.title)).toEqual(['Fix 1', 'Fix 2', 'Fix 3', 'Fix 4', 'Fix 5']);
    // And the run after that opens nothing.
    const after = ticketsToOpen(repeats, [...earlier, ...next.open.map((r) => hiccupsOf(hiccupTicket(r, { batch: '2026-12-16', run: 'r' }).body))]);
    expect(after.open).toEqual([]);
  });
});

test.describe('the Lesson pull request lists the tickets', () => {
  const lesson: Lesson = { role: 'developer', title: 'Check every criterion', text: 'Read the comments too.', entries: ['site-agents/developer/diary/2026-12-02-x.md'] };

  test('opened tickets and those over the cap appear in the body; none means no section', () => {
    const base = { batch: '2026-12-09', lessons: numbered([lesson]), flagged: [], batchEntries: lesson.entries, summary: 'One.', why: '7 days', run: 'r' };
    const withTickets = prBody({ ...base, tickets: { opened: [{ number: 301, title: 'Allow the screenshot command' }], unopened: [repeat({ title: 'Sixth' })] } });
    expect(withTickets).toContain('### Tickets from repeated hiccups');
    expect(withTickets).toContain('- #301: Allow the screenshot command');
    expect(withTickets).toContain('**Sixth**');
    expect(withTickets.indexOf('### Tickets from repeated hiccups')).toBeLessThan(withTickets.indexOf('### Diary entries merged'));
    expect(prBody({ ...base, tickets: { opened: [], unopened: [] } })).not.toContain('### Tickets from repeated hiccups');
    expect(prBody(base)).not.toContain('### Tickets from repeated hiccups');
  });
});

test.describe('the workflow (Q5, Q95)', () => {
  test("Q5: consolidation.yml adds no issues: write and opens tickets with the App token; it names the hiccups only in the daily check's sparse checkout (#285)", () => {
    // #285 lets the daily check check out docs/agents/hiccups; #356 passes the closed tickets' hiccups to the model job.
    expect(yml.split('\n').filter((l) => l.includes('hiccup') && !/closed_hiccups|CLOSED_HICCUPS|#356/.test(l)).map((l) => l.trim())).toEqual(['# docs/agents/hiccups (#285): the check reads the open hiccups on main.', 'docs/agents/hiccups']);
    expect(yml).toMatch(/name: Is it due[\s\S]*?sparse-checkout: \|\n\s+\.github\/agents\n\s+docs\/agents\/hiccups\n/);
    expect(yml).toMatch(/name: Apply[\s\S]*?permissions:\n\s*actions: read[^\n]*\n\s*steps:/);
    expect(yml).toMatch(/name: Apply[\s\S]*?permission-issues: write/);
    expect(yml).toMatch(/name: Consolidate[\s\S]*?permission-contents: read\n/);
  });

  // #356: the model job's steps also get CLOSED_HICCUPS, the one new input (they hold no token to read issues).
  test('the context and apply steps read the hiccups from the checkout, needing no other workflow input', () => {
    for (const f of ['consolidation-context.ts', 'consolidation-apply.ts']) {
      const src = readFileSync(`.github/agents/${f}`, 'utf8');
      expect(src, f).toContain('runHiccups(');
      expect(src, f).not.toMatch(/env\('(MAIN|LAST|HICCUPS)'\)|process\.env\.(MAIN|LAST)\b/);
    }
  });

  test('a run still skips while a Lesson pull request is open, tickets included (Q95)', () => {
    const apply = readFileSync('.github/agents/consolidation-apply.ts', 'utf8');
    expect(apply.indexOf("summary(`Lesson pull request #${open.number} opened meanwhile")).toBeLessThan(apply.indexOf("'/issues', hiccupTicket("));
  });
});
