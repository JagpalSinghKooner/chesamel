// #962 (ADR-0016 decision 30, Q21): nothing outside the chain. A Slack
// request's ticket starts, and its pull request merges, only once the request
// was grilled and confirmed with That's everything, start; anything else goes
// to the Project Manager with `needs-human`. Pre-settled (Q38): a Slack
// ticket's follow-ups were never grilled, so they open `needs-human` too.

import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CHAIN_MARK, chainComment, chainProblem, isSlackParent } from '../.github/policy/slack-chain';
import { planInChain } from '../.github/agents/slack-chain-start';
import type { Ticket } from '../.github/agents/engine';
import { openItems, type Client } from '../.github/agents/follow-ups-github';
import { planFollowUps, type FollowUp, type Origin, type ParentInfo } from '../.github/agents/follow-ups';
import { evaluate, report, type PolicyInput } from '../.github/policy/policy';
import { stateSection, withState, type IntakeState } from '../.github/agents/slack-summary';

const BOT = 'chesamel-bot[bot]';
/** #1247: who opens a slack-request issue. */
const RECORDS = 'chesamel-records[bot]';
const ITEM = { page: 'About', change: 'New hero text.', same: 'Everything else.' };
const request = (s: IntakeState | null, over: { author?: string; labels?: string[] } = {}) => ({
  labels: over.labels ?? ['slack-request'],
  author: over.author ?? RECORDS,
  body: s ? withState('<!-- slack-request: {"user":"U1"} -->\nThe words.', s) : '<!-- slack-request: {"user":"U1"} -->\nThe words.',
});

test.describe('which parents are Slack requests (#962)', () => {
  test('the slack-request label makes it one, whoever wrote it', () => {
    expect(isSlackParent(['slack-request'])).toBe(true);
    expect(isSlackParent(['change-request'])).toBe(false);
    expect(isSlackParent([])).toBe(false);
  });
});

test.describe("the chain's record: a grilled request confirmed with That's everything, start (#962)", () => {
  test('a confirmed Request Summary is inside the chain', () => {
    expect(chainProblem(request({ stage: 'confirmed', n: 2, items: [ITEM], by: 'Priya', rounds: 1, settled: ['Yes, the About page.'] }))).toBeNull();
  });

  test('a late change under way keeps the summary confirmed before it', () => {
    expect(chainProblem(request({ stage: 'summary', n: 3, items: [ITEM], late: true, prior: { n: 2, items: [ITEM], by: 'Priya' } }))).toBeNull();
    expect(chainProblem(request({ stage: 'question', n: 2, items: [ITEM], late: true, prior: { n: 2, items: [ITEM] } }))).toBeNull();
  });

  test('no record at all goes to the Project Manager', () => {
    expect(chainProblem(request(null))).toMatch(/no Request Summary record/);
  });

  test("a summary still waiting for That's everything, start, or questions still out, are outside it", () => {
    expect(chainProblem(request({ stage: 'summary', n: 1, items: [ITEM] }))).toMatch(/That's everything, start/);
    expect(chainProblem(request({ stage: 'change', n: 1, items: [ITEM] }))).toMatch(/That's everything, start/);
    expect(chainProblem(request({ stage: 'question', n: 0, items: [] }))).toMatch(/That's everything, start/);
    expect(chainProblem(request({ stage: 'pm-question', n: 0, items: [] }))).toMatch(/That's everything, start/);
  });

  test('a cancelled or expired request is outside it, even one confirmed before', () => {
    expect(chainProblem(request({ stage: 'cancelled', n: 1, items: [ITEM], prior: { n: 1, items: [ITEM] } }))).toMatch(/cancelled/);
    expect(chainProblem(request({ stage: 'expired', n: 1, items: [ITEM] }))).toMatch(/closed after 5 days/);
  });

  test('a confirmed stage with no summary posted is no record', () => {
    expect(chainProblem(request({ stage: 'confirmed', n: 0, items: [] }))).toMatch(/That's everything, start/);
  });

  test('only a request chesamel-records opened counts (#1247), never chesamel-bot', () => {
    expect(chainProblem(request({ stage: 'confirmed', n: 1, items: [ITEM] }, { author: 'someone' }))).toMatch(/not opened by chesamel-records/);
    expect(chainProblem(request({ stage: 'confirmed', n: 1, items: [ITEM] }, { author: BOT }))).toMatch(/not opened by chesamel-records/);
  });

  test('a broken record is no record', () => {
    expect(chainProblem({ labels: ['slack-request'], author: RECORDS, body: '<!-- slack-intake-state: {"stage":"confirmed", -->' })).toMatch(/no Request Summary record/);
  });

  test("reads the same marker slack-summary.ts writes (the two files can't import each other)", () => {
    const section = stateSection({ stage: 'confirmed', n: 1, items: [ITEM] });
    expect(chainProblem({ labels: ['slack-request'], author: RECORDS, body: `Words\n\n${section}` })).toBeNull();
  });
});

test.describe('the Policy check holds a pull request outside the chain (#962)', () => {
  const SHA = 'a'.repeat(40);
  const input = (over: Partial<PolicyInput> = {}): PolicyInput => ({
    author: BOT,
    headSha: SHA,
    body: 'Ticket: #12\n\nRequester: Priya\n\n> Change the hero.',
    commitMessages: ['Change the hero (#12)'],
    files: [{ filename: 'src/content/pages/about.md', status: 'modified' }],
    reviews: [],
    isChangeRequest: true,
    slack: { request: 40, approvedBy: 'Priya' },
    ...over,
  });

  test('a request inside the chain passes as before', () => {
    expect(evaluate(input({ slackChain: { request: 40, problem: null } })).conclusion).toBe('success');
    expect(evaluate(input()).conclusion).toBe('success');
  });

  test('outside it, the check fails, waiting for the Project Manager, never a fix round', () => {
    const result = evaluate(input({ slackChain: { request: 40, problem: 'it has no Request Summary record' } }));
    expect(result.conclusion).toBe('failure');
    expect(result.failures.map((f) => f.rule)).toEqual(['slack-chain']);
    expect(result.approvalOnly).toBe(true);
    const out = report(result);
    expect(out.title).toMatch(/outside the Slack chain/);
    expect(out.summary).toContain('not a fix round');
    expect(out.summary).toContain('#40');
    expect(out.summary).not.toContain('awaits-slack');
  });

  test("neither the Project Manager's GitHub approval nor a green Agent review clears it", () => {
    const result = evaluate(
      input({
        slackChain: { request: 40, problem: "its Request Summary was never confirmed with That's everything, start" },
        reviews: [{ user: 'JagpalSinghKooner', state: 'APPROVED', commit_id: SHA, submitted_at: '2026-12-08T10:00:00Z' }],
        agentReviewGreen: true,
      }),
    );
    expect(result.failures.map((f) => f.rule)).toEqual(['slack-chain']);
  });

  test("the Project Manager's own pull request is theirs to make", () => {
    expect(evaluate(input({ author: 'JagpalSinghKooner', slackChain: { request: 40, problem: 'it was cancelled' } })).conclusion).toBe('success');
  });
});

test.describe('the dispatcher starts no Slack ticket outside the chain (#962)', () => {
  const ticket = (number: number): Ticket => ({ number, open: true, author: BOT, labels: ['ready-for-agent', 'role:developer'], openBlockers: [] });
  const workflows = new Set(['role-developer.yml']);
  const none = async () => [];

  test('a ticket outside the chain is held for the Project Manager and its slot goes to the next', async () => {
    const tickets = [ticket(1), ticket(2), ticket(3), ticket(4)];
    const outside = async (n: number) => (n === 2 ? { request: 40, problem: 'it has no Request Summary record' } : null);
    const out = await planInChain({ tickets, workflows, preferred: null, blockersOf: none, outsideChain: outside });
    expect(out.plan.start.map((s) => s.ticket)).toEqual([1, 3, 4]);
    expect(out.outside).toEqual([{ ticket: 2, request: 40, problem: 'it has no Request Summary record' }]);
  });

  test('every ticket inside the chain (or no Slack ticket at all) starts as before', async () => {
    const asked: number[] = [];
    const out = await planInChain({ tickets: [ticket(1), ticket(2)], workflows, preferred: null, blockersOf: none, outsideChain: async (n) => (asked.push(n), null) });
    expect(out.plan.start.map((s) => s.ticket)).toEqual([1, 2]);
    expect(out.outside).toEqual([]);
    expect(asked).toEqual([1, 2]);
  });

  test("each ticket's chain is read once, and only for a ticket about to start", async () => {
    const tickets = [ticket(1), ticket(2), ticket(3), ticket(4), ticket(5), ticket(6)];
    const asked: number[] = [];
    const outside = async (n: number) => (asked.push(n), n <= 2 ? { request: 40, problem: 'it was cancelled' } : null);
    const out = await planInChain({ tickets, workflows, preferred: null, blockersOf: none, outsideChain: outside });
    expect(out.plan.start.map((s) => s.ticket)).toEqual([3, 4, 5]);
    expect(asked.sort()).toEqual([1, 2, 3, 4, 5]);
  });

  test('a ticket outside the chain is no frontier ticket once held', async () => {
    const tickets = [ticket(1)];
    await planInChain({ tickets, workflows, preferred: null, blockersOf: none, outsideChain: async () => ({ request: 40, problem: 'it was cancelled' }) });
    expect(tickets[0].labels).toContain('needs-human');
  });

  test('the comment names the request and why, for the Project Manager', () => {
    const body = chainComment({ request: 40, problem: 'it was cancelled', pm: 'JagpalSinghKooner', where: 'start' });
    expect(body.startsWith(CHAIN_MARK)).toBe(true);
    expect(body).toContain('@JagpalSinghKooner');
    expect(body).toContain('Slack request #40, and it was cancelled');
    expect(body).toContain('`needs-human`');
  });
});

test.describe("a Slack ticket's follow-ups go to the Project Manager (#962, Q38)", () => {
  const origin: Origin = { kind: 'pr', ticket: 85, pr: 208, url: 'https://github.com/o/r/pull/208' };
  const item = (over: Partial<FollowUp> = {}): FollowUp => ({ role: 'developer', brief: false, kind: 'copy-live', what: 'Fix the footer link', where: 'src/components/Footer.astro', source: 'review', existing: null, ...over });
  const parent = (over: Partial<ParentInfo> = {}): ParentInfo => ({
    number: 40,
    body: '<!-- slack-request: {} -->\nPriya in #web-content',
    author: BOT,
    changeRequest: false,
    isTicket: false,
    requester: { name: 'Priya', words: 'Change the hero.' },
    slack: true,
    ...over,
  });

  test('every ticket opens needs-human, never started by itself, copy-live or decide, with a Brief or not', () => {
    const plan = planFollowUps([item(), item({ kind: 'decide', what: 'Pick a colour' }), item({ kind: 'decide', brief: true, what: 'New card' })], origin, parent());
    expect(plan.tickets).toHaveLength(4);
    for (const t of plan.tickets) {
      expect(t.labels).toContain('needs-human');
      expect(t.labels).not.toContain('needs-info');
      const body = t.body({ 'item-3-brief': 99 });
      expect(body).toContain('never grilled');
      expect(body).not.toContain('so it started by itself');
    }
  });

  test('any other parent opens its follow-ups as before', () => {
    const plan = planFollowUps([item(), item({ kind: 'decide', what: 'Pick a colour' })], origin, parent({ slack: false, requester: null, author: 'JagpalSinghKooner' }));
    expect(plan.tickets[0].labels).toEqual(['role:developer']);
    expect(plan.tickets[1].labels).toEqual(['role:developer', 'needs-info']);
    expect(plan.tickets[0].body({})).toContain('so it started by itself');
  });
});

test("openItems opens a Slack request's follow-up with needs-human, under the request (#962)", async () => {
  type Fake = { id: number; number: number; title: string; state: 'open'; user: { login: string }; labels: { name: string }[]; body: string; comments: string[]; parent: number | null };
  const issues = new Map<number, Fake>();
  const add = (f: Partial<Fake> & { number: number }) => issues.set(f.number, { id: f.number * 10, title: '', state: 'open', user: { login: BOT }, labels: [], body: '', comments: [], parent: null, ...f });
  add({ number: 40, labels: [{ name: 'slack-request' }], body: withState('<!-- slack-request: {"user":"U1"} -->\nThe words.', { stage: 'confirmed', n: 1, items: [ITEM] }) });
  add({ number: 87, labels: [{ name: 'role:developer' }], body: 'A ticket.', parent: 40 });
  let next = 500;
  const notFound = () => {
    throw Object.assign(new Error('404'), { status: 404 });
  };
  const get = (n: number) => issues.get(n) ?? notFound();
  const gh: Client = {
    api: async <T>(path: string) => {
      const m = path.match(/^\/issues\/(\d+)(\/parent)?$/)!;
      const i = get(Number(m[1]));
      return (m[2] ? (i.parent ? get(i.parent) : notFound()) : i) as T;
    },
    all: async <T>(path: string) => {
      const m = path.match(/^\/issues\/(\d+)\/sub_issues$/);
      if (m) return [...issues.values()].filter((i) => i.parent === Number(m[1])) as T[];
      if (/^\/issues\/(\d+)\/(comments|dependencies\/blocked_by)$/.test(path)) return [] as T[];
      if (path.startsWith('/issues?')) return [...issues.values()] as T[];
      throw new Error(`unexpected list ${path}`);
    },
    post: async <T>(path: string, body: any) => {
      if (path === '/issues') {
        const n = next++;
        add({ number: n, title: body.title, labels: body.labels.map((name: string) => ({ name })), body: body.body });
        return get(n) as T;
      }
      let m = path.match(/^\/issues\/(\d+)\/sub_issues$/);
      if (m) [...issues.values()].find((i) => i.id === body.sub_issue_id)!.parent = Number(m[1]);
      m = path.match(/^\/issues\/(\d+)\/labels$/);
      if (m) get(Number(m[1])).labels.push(...body.labels.map((name: string) => ({ name })));
      return {} as T;
    },
  };
  const log = console.log;
  console.log = () => {};
  try {
    await openItems(gh, { kind: 'pr', ticket: 87, pr: 275, url: 'https://github.com/o/r/pull/275' }, [
      { role: 'developer', brief: false, kind: 'copy-live', what: 'Footer link at live size', where: 'Footer', source: 'review', existing: null },
    ]);
  } finally {
    console.log = log;
  }
  const opened = get(500);
  expect(opened.parent).toBe(40);
  expect(opened.labels.map((l) => l.name)).toEqual(expect.arrayContaining(['role:developer', 'needs-human']));
});

test("the dispatcher's fill holds a Slack ticket outside the chain and starts the next (#962)", () => {
  const dir = mkdtempSync(join(tmpdir(), 'slack-chain-'));
  try {
    const summary = join(dir, 'summary.md');
    const event = join(dir, 'event.json');
    writeFileSync(summary, '');
    writeFileSync(event, JSON.stringify({ client_payload: { kind: 'merged', ticket: null, actor: BOT, message: '1' }, sender: { login: 'github-actions[bot]' } }));
    const issue = (number: number, labels: string[], body = '') => ({ number, title: `T${number}`, state: 'open', user: { login: BOT }, body, labels: labels.map((name) => ({ name })) });
    const unconfirmed = withState('<!-- slack-request: {"user":"U1"} -->\nThe words.', { stage: 'summary', n: 1, items: [ITEM] });
    const routes = [
      { match: '/actions/workflows?', body: { workflows: [{ path: '.github/workflows/role-developer.yml', state: 'active' }] } },
      { match: '/issues?state=open&per_page=100&page=1', body: [issue(10, ['role:developer', 'in-progress']), issue(11, ['role:developer', 'in-progress']), issue(110, ['role:developer', 'ready-for-agent']), issue(111, ['role:developer', 'ready-for-agent'])] },
      { match: '/issues/110/parent', body: { ...issue(40, ['slack-request'], unconfirmed), user: { login: RECORDS } } },
      { match: '/issues/111/parent', body: issue(41, ['change-request']) },
    ];
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const path = url.pathname.replace('/repos/owner/repo', '') + url.search;
  const r = routes.find((r) => path.startsWith(r.match)) ?? { body: (init.method ?? 'GET') === 'GET' ? [] : {} };
  return new Response(JSON.stringify(r.body), { status: 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve('.github/agents/dispatch.ts')], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', GITHUB_EVENT_PATH: event, GITHUB_STEP_SUMMARY: summary, STEP: 'fill', DRY_RUN: '1' },
      encoding: 'utf8',
    });
    const out = `${res.stdout}${res.stderr}`;
    expect(res.status, out).toBe(0);
    expect(out).toContain("#110 is outside the Slack chain (#40: its Request Summary was never confirmed with That's everything, start)");
    expect(out).toContain('would start role-developer.yml {"ticket":"111","mode":"build"}');
    expect(out).not.toContain('"ticket":"110"');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
