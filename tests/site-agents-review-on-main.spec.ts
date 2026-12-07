import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { reviewFollowUps, type Client } from '../.github/agents/follow-ups-github';
import { parseVerdict, findingsList, type Finding, type Schema } from '../.github/agents/review-rules';
import { routeFindings } from '../.github/agents/diary-rules';
import { CLEANUP_LABELS, cleanupMark, cleanupPlan } from '../.github/agents/cleanup-rules';
import { BOT, PROJECT_MANAGER } from '../.github/agents/engine';

// #789: the Reviewer judges a pull request only on lines it adds or changes; a
// problem already on main is a note and goes on one cleanup ticket.

const HEADER = ['| What | Where | Why | Source | Status |', '| --- | --- | --- | --- | --- |'];
const OLD_ROW = '| Old slider arrows | /blog/ | approved | #700 | Back to live: #727 (R1) |';
const NEW_ROW = '| New card shadow | /work/ | approved | #780 | Back to live: #760 (R1) |';
const OPEN_ROW = '| Grey footer | footer | colour | #31 | To change: #50 |';
const PR_BODY = 'Ticket: #85\n\nx\n\n## Follow-ups\n\nNone\n\n## Handoff\n\n**Landed:** x.';

const notFound = () => Object.assign(new Error('Not Found'), { status: 404 });

/** A read-only GitHub with the register at the head (`abc`) and on `main` apart. */
function fake(o: { head: string[]; main: string[] | null; mainFails?: boolean }): Client {
  const issues: Record<number, { number: number; state: string; labels: { name: string }[] }> = {
    85: { number: 85, state: 'open', labels: [{ name: 'role:developer' }] },
    727: { number: 727, state: 'closed', labels: [] },
    760: { number: 760, state: 'closed', labels: [] },
    50: { number: 50, state: 'open', labels: [] },
  };
  const register = (lines: string[]) => ({ encoding: 'base64', content: Buffer.from([...HEADER, ...lines].join('\n')).toString('base64') });
  return {
    async api<T>(path: string): Promise<T> {
      if (path === '/issues/85/parent') throw notFound();
      const issue = path.match(/^\/issues\/(\d+)$/);
      if (issue) {
        const i = issues[Number(issue[1])];
        if (!i) throw notFound();
        return i as T;
      }
      if (path === '/contents/docs/changes-from-live.md?ref=abc') return register(o.head) as T;
      if (path === '/contents/docs/changes-from-live.md?ref=main') {
        if (o.mainFails) throw Object.assign(new Error('boom'), { status: 500 });
        if (!o.main) throw notFound();
        return register(o.main) as T;
      }
      throw new Error(`unexpected GET ${path}`);
    },
    async all<T>(path: string): Promise<T[]> {
      throw new Error(`unexpected list ${path}`);
    },
    async post<T>(path: string): Promise<T> {
      throw new Error(`no write expected: ${path}`);
    },
  };
}

const review = (gh: Client) => reviewFollowUps(gh, { body: PR_BODY, sha: 'abc', ticket: 85, diff: '' });
const blockingPart = (section: string) => section.split('**Register rows already on `main`')[0];

test.describe('register rows: the pull request is judged only on its own (#789)', () => {
  test('a stale row already on main that the pull request leaves untouched is listed apart, not in the blocking list', async () => {
    const section = await review(fake({ head: [OLD_ROW, OPEN_ROW], main: [OLD_ROW, OPEN_ROW] }));
    expect(blockingPart(section)).toContain('No register row this pull request adds or changes names a ticket that is closed');
    expect(blockingPart(section)).not.toContain('#727');
    expect(section).toContain('**Register rows already on `main` naming a closed ticket**');
    expect(section).toContain('`cause: on-main`, never `blocking`');
    expect(section).toContain('Back to live: #727 (closed)');
  });

  test('a row the pull request adds that names a closed ticket is still in the blocking list', async () => {
    const section = await review(fake({ head: [OLD_ROW, NEW_ROW], main: [OLD_ROW] }));
    expect(blockingPart(section)).toContain('Back to live: #760 (closed)');
    expect(blockingPart(section)).not.toContain('#727');
    expect(section).toContain('Back to live: #727 (closed)');
  });

  test('a row the pull request changes counts as its own', async () => {
    const changed = OLD_ROW.replace('approved', 'approved again');
    const section = await review(fake({ head: [changed], main: [OLD_ROW] }));
    expect(blockingPart(section)).toContain('Back to live: #727 (closed)');
    expect(section).not.toContain('**Register rows already on `main`');
  });

  test("a row on main naming this pull request's own ticket is still its to settle", async () => {
    const own = '| Phone order | header | order | #30 | Back to live: #85 (R1) |';
    const section = await review(fake({ head: [own], main: [own] }));
    expect(blockingPart(section)).toContain("Back to live: #85 (this pull request's ticket, which closes when it merges)");
  });

  test("main's register unreadable: every row counts as the pull request's own, as before", async () => {
    const section = await review(fake({ head: [OLD_ROW], main: null, mainFails: true }));
    expect(blockingPart(section)).toContain('Back to live: #727 (closed)');
    expect(section).toContain("`main`'s register couldn't be read (boom)");
  });

  test('no register on main yet: every row is the pull request\'s own', async () => {
    const section = await review(fake({ head: [OLD_ROW], main: null }));
    expect(blockingPart(section)).toContain('Back to live: #727 (closed)');
  });
});

const schema = JSON.parse(readFileSync('.github/agents/review-verdict.schema.json', 'utf8')) as Schema;
const finding = (f: Partial<Finding>): Finding => ({ severity: 'note', file: 'docs/changes-from-live.md', line: 135, rule: '#230', problem: 'Row names closed #727.', fix: 'Remove the row.', cause: 'work', ...f });

test.describe('the verdict: an on-main finding never sends back (#789)', () => {
  test('the schema allows cause on-main', () => {
    const r = parseVerdict(JSON.stringify({ verdict: 'pass', summary: 'ok', findings: [finding({ cause: 'on-main' })] }), schema);
    expect(r.ok).toBe(true);
  });

  test('an on-main finding marked blocking is read as a note, and a send_back resting only on it passes', () => {
    const r = parseVerdict(JSON.stringify({ verdict: 'send_back', summary: 'old row', findings: [finding({ severity: 'blocking', cause: 'on-main' })] }), schema);
    if (!r.ok) throw new Error(r.problem);
    expect(r.outcome).toBe('pass');
    expect(r.verdict.findings[0].severity).toBe('note');
    expect(findingsList(r.verdict.findings)).toContain('[already on main: goes to the cleanup ticket, #789]');
  });

  test("a blocking finding on the pull request's own work still sends back", () => {
    const r = parseVerdict(JSON.stringify({ verdict: 'send_back', summary: 'x', findings: [finding({ severity: 'blocking', cause: 'on-main' }), finding({ severity: 'blocking', problem: 'New row names closed #760.' })] }), schema);
    if (!r.ok) throw new Error(r.problem);
    expect(r.outcome).toBe('send-back');
  });

  test('a send_back with no blocking finding at all still sends back, as before', () => {
    const r = parseVerdict(JSON.stringify({ verdict: 'send_back', summary: 'x', findings: [] }), schema);
    if (!r.ok) throw new Error(r.problem);
    expect(r.outcome).toBe('send-back');
  });

  test('an on-main finding goes to no Diary', () => {
    const routes = routeFindings({ findings: [finding({ cause: 'on-main' }), finding({ severity: 'blocking', problem: 'mine' })], workRole: 'developer', workTicket: 85, blockers: [] });
    expect(routes).toHaveLength(1);
    expect(routes[0].findings.map((f) => f.problem)).toEqual(['mine']);
  });
});

test.describe('the one cleanup ticket (#789)', () => {
  const onMain = finding({ cause: 'on-main' });
  const ticket = (n: number, extra: Partial<{ user: { login: string }; labels: { name: string }[]; pull_request: unknown }> = {}) => ({ number: n, user: { login: BOT }, labels: [{ name: 'cleanup' }, { name: 'needs-triage' }], ...extra });

  test('no on-main finding: nothing', () => {
    expect(cleanupPlan({ findings: [finding({})], pr: 790, open: [] }).kind).toBe('none');
  });

  test('none open: opens one, labelled cleanup and needs-triage only, @mentioning the Project Manager', () => {
    const plan = cleanupPlan({ findings: [onMain, onMain], pr: 790, open: [] });
    if (plan.kind !== 'open') throw new Error(plan.kind);
    expect(plan.labels).toEqual(CLEANUP_LABELS);
    expect(plan.labels).toEqual(['cleanup', 'needs-triage']);
    expect(plan.body).toContain(`@${PROJECT_MANAGER}`);
    expect(plan.body.split(cleanupMark(onMain)).length - 1).toBe(1);
    expect(plan.body).toContain('Found reviewing #790.');
  });

  test("one open: comments on the oldest of chesamel-bot's, never someone else's or a pull request", () => {
    const open = [ticket(40), ticket(12, { user: { login: 'someone' } }), ticket(11, { pull_request: {} }), ticket(30)];
    const plan = cleanupPlan({ findings: [onMain], pr: 791, open });
    if (plan.kind !== 'comment') throw new Error(plan.kind);
    expect(plan.number).toBe(30);
    expect(plan.body).toContain(cleanupMark(onMain));
  });

  test('a problem the ticket already lists adds nothing; a new one adds only itself', () => {
    const known = `body\n- [ ] ${cleanupMark(onMain)} old`;
    expect(cleanupPlan({ findings: [onMain], pr: 792, open: [ticket(30)], known }).kind).toBe('none');
    const other = finding({ cause: 'on-main', problem: 'Another old row.' });
    const plan = cleanupPlan({ findings: [onMain, other], pr: 792, open: [ticket(30)], known });
    if (plan.kind !== 'comment') throw new Error(plan.kind);
    expect(plan.body).toContain(cleanupMark(other));
    expect(plan.body).not.toContain(cleanupMark(onMain));
  });

  test('model text is quietened', () => {
    const plan = cleanupPlan({ findings: [finding({ cause: 'on-main', problem: 'ping @someone <!-- x -->' })], pr: 793, open: [] });
    if (plan.kind !== 'open') throw new Error(plan.kind);
    expect(plan.body).not.toContain('@someone');
    expect(plan.body).not.toContain('<!-- x');
  });

  test('verdict.ts runs it after the check and the review comment', () => {
    const s = readFileSync('.github/agents/verdict.ts', 'utf8');
    expect(s).toContain("from './cleanup-rules.ts'");
    expect(s.indexOf('if (j.verdict) await cleanup(j.verdict);')).toBeGreaterThan(s.indexOf("await post('/check-runs'"));
  });

  test("the Reviewer's run rules say an on-main problem is a note, never blocking", () => {
    const rules = readFileSync('.github/agents/run-reviewer.md', 'utf8');
    expect(rules).toContain('**Judge only the pull request\'s own work** (#789)');
    expect(rules).toContain('`on-main` for a problem already on `main`');
  });
});
