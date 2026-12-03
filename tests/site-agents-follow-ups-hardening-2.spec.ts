import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BOT, NEEDS_HUMAN, NEEDS_INFO, PROJECT_MANAGER, READY } from '../.github/agents/engine';
import { summaryMark, type Origin } from '../.github/agents/follow-ups';
import { flagBriefFollowUps, openFollowUps, type Client } from '../.github/agents/follow-ups-github';
import { briefMark, briefTicketMark, hasBrief } from '../.github/agents/designer-rules';

// #272: follow-ups hardening, round 2 (from #253's pull request #270). A
// re-run repairs a blocker an earlier run failed to add, a Brief's flagged list
// opens one needs-human issue across a failed link and its re-run, a failed
// orphan listing stops the run instead of opening blind, and a restarted
// Designer apply posts its Brief once.

const src = (f: string) => readFileSync(f, 'utf8');
const line = (o: Record<string, string>) =>
  `- ${Object.entries(o)
    .map(([k, v]) => `${k}: ${v}`)
    .join(' | ')}`;
const copyLive = { role: 'developer', brief: 'no', kind: 'copy-live', what: 'Buttons at live size', where: '/what-we-do/', source: 'register row "Most buttons are 16px text"' };
const prBody = (followUps: string) => `Ticket: #85\n\nWhat changed.\n\n## Follow-ups\n\n${followUps}\n\n## Handoff\n\n**Landed:** x.\n`;
const parentBody = '## Parent\n\n#1.\n\n## Settled decisions\n\n- Copy wording word for word.\n';
const origin: Origin = { kind: 'pr', ticket: 85, pr: 208, url: 'https://github.com/o/r/pull/208' };

interface FakeIssue {
  id: number;
  number: number;
  title: string;
  state: 'open' | 'closed';
  user: { login: string } | null;
  labels: { name: string }[];
  body: string | null;
}

/** An in-memory GitHub that lists open issues by label and an issue's blockers, and can fail the next N calls of a kind. */
function fakeGitHub(seed: { issues: Partial<FakeIssue>[]; parents?: Record<number, number> }) {
  const issues = new Map<number, FakeIssue>();
  for (const i of seed.issues) issues.set(i.number!, { id: 1000 + i.number!, title: `#${i.number}`, state: 'open', user: { login: PROJECT_MANAGER }, labels: [], body: '', ...i } as FakeIssue);
  const parents = new Map<number, number>(Object.entries(seed.parents ?? {}).map(([k, v]) => [Number(k), v]));
  const comments = new Map<number, string[]>();
  const blockedBy = new Map<number, number[]>();
  const calls: string[] = [];
  const fail = { links: 0, blockers: 0, comments: 0, listBlockers: 0, listOpen: 0 };
  let next = Math.max(...issues.keys()) + 1;
  const byId = (id: number) => [...issues.values()].find((i) => i.id === id)!;
  const notFound = () => Object.assign(new Error('404'), { status: 404 });
  const once = (k: keyof typeof fail, what: string) => {
    if (fail[k] <= 0) return;
    fail[k]--;
    throw Object.assign(new Error(`502 ${what} failed`), { status: 502 });
  };

  const get = (path: string): unknown => {
    let m: RegExpMatchArray | null;
    if ((m = path.match(/^\/issues\?state=open&labels=([^&]+)/))) {
      once('listOpen', 'open-issues listing');
      const label = decodeURIComponent(m[1]);
      return [...issues.values()].filter((i) => i.state === 'open' && i.labels.some((l) => l.name === label));
    }
    if ((m = path.match(/^\/issues\/(\d+)\/dependencies\/blocked_by/))) {
      once('listBlockers', 'blocker listing');
      return (blockedBy.get(Number(m[1])) ?? []).map((n) => issues.get(n));
    }
    if ((m = path.match(/^\/issues\/(\d+)$/))) return issues.get(Number(m[1])) ?? Promise.reject(notFound());
    if ((m = path.match(/^\/issues\/(\d+)\/parent$/))) {
      const p = parents.get(Number(m[1]));
      return p ? issues.get(p) : Promise.reject(notFound());
    }
    if ((m = path.match(/^\/issues\/(\d+)\/sub_issues/))) return [...parents.entries()].filter(([, p]) => p === Number(m![1])).map(([c]) => issues.get(c));
    if ((m = path.match(/^\/issues\/(\d+)\/comments/))) return (comments.get(Number(m[1])) ?? []).map((body) => ({ body, user: { login: BOT } }));
    throw new Error(`unexpected GET ${path}`);
  };
  const gh: Client = {
    api: async <T>(path: string) => (await get(path)) as T,
    all: async <T>(path: string) => (await get(path)) as T[],
    post: async <T>(path: string, body: any, method = 'POST') => {
      calls.push(`${method} ${path}${body?.labels ? ` ${body.labels.join(',')}` : ''}`);
      let m: RegExpMatchArray | null;
      if (path === '/issues') {
        const n = next++;
        const issue: FakeIssue = { id: 1000 + n, number: n, title: body.title, body: body.body, state: 'open', user: { login: BOT }, labels: body.labels.map((name: string) => ({ name })) };
        issues.set(n, issue);
        return issue as T;
      }
      if ((m = path.match(/^\/issues\/(\d+)\/sub_issues$/))) {
        once('links', 'sub-issue link');
        parents.set(byId(body.sub_issue_id).number, Number(m[1]));
      } else if ((m = path.match(/^\/issues\/(\d+)\/dependencies\/blocked_by$/))) {
        once('blockers', 'blocker link');
        const n = Number(m[1]);
        const b = byId(body.issue_id).number;
        // GitHub refuses a dependency that is already there.
        if ((blockedBy.get(n) ?? []).includes(b)) throw Object.assign(new Error('422 already blocked'), { status: 422 });
        blockedBy.set(n, [...(blockedBy.get(n) ?? []), b]);
      } else if ((m = path.match(/^\/issues\/(\d+)\/comments$/))) {
        once('comments', 'comment');
        comments.set(Number(m[1]), [...(comments.get(Number(m[1])) ?? []), body.body]);
      } else if ((m = path.match(/^\/issues\/(\d+)\/labels$/))) {
        const i = issues.get(Number(m[1]))!;
        for (const name of body.labels) if (!i.labels.some((l) => l.name === name)) i.labels.push({ name });
      } else throw new Error(`unexpected ${method} ${path}`);
      return undefined as T;
    },
  };
  const opened = () => [...issues.values()].filter((i) => i.user?.login === BOT);
  const labelsOf = (n: number) => issues.get(n)!.labels.map((l) => l.name);
  return { gh, issues, parents, comments, blockedBy, calls, fail, opened, labelsOf };
}

test.describe('#272 item 1: a re-run repairs a missing blocker', () => {
  test('a blocker link that fails after the sub-issue link is added on the re-run, before ready-for-agent', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    const body = prBody(line({ ...copyLive, brief: 'yes' }));
    g.fail.blockers = 1;
    await expect(openFollowUps(g.gh, origin, body, 2)).rejects.toThrow('blocker link failed');
    const [designer, work] = g.opened().map((i) => i.number);
    // Both linked, no blocker, nothing started yet.
    expect(g.parents.get(work)).toBe(65);
    expect(g.blockedBy.get(work)).toBeUndefined();
    expect(g.labelsOf(work)).not.toContain(READY);

    expect(await openFollowUps(g.gh, origin, body, 2)).toEqual([designer, work]);
    expect(g.opened()).toHaveLength(2);
    expect(g.blockedBy.get(work)).toEqual([designer]);
    const blocker = g.calls.lastIndexOf(`POST /issues/${work}/dependencies/blocked_by`);
    expect(blocker).toBeGreaterThan(0);
    expect(blocker).toBeLessThan(g.calls.indexOf(`POST /issues/${work}/labels ${READY}`));
  });

  test('a blocker already there is not added twice on a re-run', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    const body = prBody(line({ ...copyLive, brief: 'yes' }));
    const first = await openFollowUps(g.gh, origin, body, 2);
    // A later run (the summary comment fails, so the job is re-run) finds the blocker and leaves it.
    expect(await openFollowUps(g.gh, origin, body, 2)).toEqual(first);
    expect(g.blockedBy.get(first![1])).toEqual([first![0]]);
    expect(g.calls.filter((c) => c.endsWith('/dependencies/blocked_by'))).toHaveLength(1);
  });

  test("a decide question that failed after the link is posted on the re-run, once", async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    const body = prBody(line({ ...copyLive, kind: 'decide', what: 'A new hover colour' }));
    g.fail.comments = 1;
    await expect(openFollowUps(g.gh, origin, body, 2)).rejects.toThrow('comment failed');
    const [n] = g.opened().map((i) => i.number);
    expect(g.parents.get(n)).toBe(65);
    expect(g.comments.get(n)).toBeUndefined();

    expect(await openFollowUps(g.gh, origin, body, 2)).toEqual([n]);
    await openFollowUps(g.gh, origin, body, 2);
    const questions = (g.comments.get(n) ?? []).filter((c) => c.includes('question -->'));
    expect(questions).toHaveLength(1);
    expect(questions[0]).toContain(`@${PROJECT_MANAGER}, a follow-up from #85`);
    expect(g.labelsOf(n)).toEqual(['role:developer', NEEDS_INFO, READY]);
  });

  test("when listing a found ticket's blockers fails, each is added anyway, and one GitHub refuses fails the run", async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    const body = prBody(line({ ...copyLive, brief: 'yes' }));
    g.fail.blockers = 1;
    await expect(openFollowUps(g.gh, origin, body, 2)).rejects.toThrow();
    const [designer, work] = g.opened().map((i) => i.number);
    g.fail.listBlockers = 1;
    await openFollowUps(g.gh, origin, body, 2);
    expect(g.blockedBy.get(work)).toEqual([designer]);

    // The blocker is there now: a blind add is refused and the run stops before anything else changes.
    g.fail.listBlockers = 1;
    const before = g.calls.length;
    await expect(openFollowUps(g.gh, origin, body, 2)).rejects.toThrow('422');
    expect(g.calls.slice(before).filter((c) => c.includes('/labels'))).toEqual([]);
  });

  test('follow-ups-github.ts checks blockers and the question for every ticket, found or opened', () => {
    const s = src('.github/agents/follow-ups-github.ts');
    const loop = s.slice(s.indexOf('for (const t of plan.tickets) {'), s.indexOf('for (const e of plan.existing)'));
    const elseBranch = loop.indexOf('was already opened for');
    expect(elseBranch).toBeGreaterThan(0);
    expect(loop.indexOf('await addBlockers(')).toBeGreaterThan(elseBranch);
    expect(loop.indexOf('await commentOnce(')).toBeGreaterThan(elseBranch);
  });
});

test.describe('#272 item 2: a flagged Brief list opens one needs-human issue across a failed link', () => {
  const brief: Origin = { kind: 'brief', ticket: 84, runId: '1', url: 'https://github.com/o/r/actions/runs/1' };

  test('a sub-issue link that fails, then a re-run, leaves one flagged issue, linked under the parent', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 84 }], parents: { 84: 65 } });
    g.fail.links = 1;
    await expect(flagBriefFollowUps(g.gh, brief, 'invalid', ["- line 1 isn't a bullet"])).rejects.toThrow('sub-issue link failed');
    expect(g.opened()).toHaveLength(1);
    const [flag] = g.opened();
    expect(g.parents.has(flag.number)).toBe(false);

    expect(await flagBriefFollowUps(g.gh, { ...brief, runId: '2' }, 'invalid', ['- again'])).toBe(flag.number);
    expect(g.opened()).toHaveLength(1);
    expect(g.parents.get(flag.number)).toBe(65);
    expect(g.labelsOf(flag.number)).toEqual([NEEDS_HUMAN]);
    expect(g.calls.filter((c) => c.startsWith('POST /issues ') || c === 'POST /issues')).toHaveLength(1);
  });

  test("another ticket's flagged issue is not taken", async () => {
    const other = summaryMark({ ...brief, ticket: 83 }).replace('-->', 'flagged -->');
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 84 }, { number: 90, body: other, labels: [{ name: NEEDS_HUMAN }] }], parents: { 84: 65 } });
    expect(await flagBriefFollowUps(g.gh, brief, 'cap', ['- six'])).toBe(91);
  });
});

test.describe('#272 item 3: a failed orphan listing stops the run instead of opening blind', () => {
  test('a follow-up: the run stops naming the listing, opens nothing, and the re-run opens it once', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    const body = prBody(line(copyLive));
    g.fail.listOpen = 1;
    await expect(openFollowUps(g.gh, origin, body, 2)).rejects.toThrow(/Couldn't list the open role:developer issues.*re-run/);
    expect(g.opened()).toHaveLength(0);
    expect(g.calls).toHaveLength(0);

    const [n] = (await openFollowUps(g.gh, origin, body, 2))!;
    expect(g.opened().map((i) => i.number)).toEqual([n]);
    expect(g.parents.get(n)).toBe(65);
  });

  test("a flagged Brief list: the run stops before opening the needs-human issue, and the re-run opens one", async () => {
    const brief: Origin = { kind: 'brief', ticket: 84, runId: '1', url: 'https://github.com/o/r/actions/runs/1' };
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 84 }], parents: { 84: 65 } });
    g.fail.listOpen = 1;
    await expect(flagBriefFollowUps(g.gh, brief, 'cap', ['- six'])).rejects.toThrow(`Couldn't list the open ${NEEDS_HUMAN} issues`);
    expect(g.opened()).toHaveLength(0);

    const n = await flagBriefFollowUps(g.gh, { ...brief, runId: '2' }, 'cap', ['- six']);
    expect(g.opened().map((i) => i.number)).toEqual([n]);
    expect(g.parents.get(n)).toBe(65);
  });

  test('follow-ups-github.ts no longer carries on when the listing fails', () => {
    const fn = src('.github/agents/follow-ups-github.ts').split('async function findOrphan')[1].split('\n}\n')[0];
    expect(fn).toContain('throw new Error');
    expect(fn).not.toContain('return [];');
  });
});

test.describe('#272 item 4: the Design Brief marker is keyed on the ticket', () => {
  test('the marker names the ticket and no run', () => {
    expect(briefTicketMark(220)).toBe('<!-- design-brief: #220 -->');
    expect(briefTicketMark(220)).not.toContain('run');
  });

  test('hasBrief finds the bot\'s Brief by either marker, and nothing else', () => {
    const c = (body: string, login = BOT) => ({ body, user: { login } });
    expect(hasBrief([c(`${briefTicketMark(220)}\n## Handoff from #220`)], 220, BOT)).toBe(true);
    // A Brief posted before #272, by any earlier run.
    expect(hasBrief([c(`${briefMark(220, '123')}\n## Handoff from #220`)], 220, BOT)).toBe(true);
    expect(hasBrief([c(`${briefMark(220, '123')}\n## Handoff`)], 22, BOT)).toBe(false);
    expect(hasBrief([c(`${briefTicketMark(2200)}\n## Handoff`)], 220, BOT)).toBe(false);
    // Someone else's comment, or a marker quoted inside a comment, never counts.
    expect(hasBrief([c(`${briefTicketMark(220)}\nx`, 'someone')], 220, BOT)).toBe(false);
    expect(hasBrief([c(`## Handoff from #84\n\n${briefTicketMark(220)}`)], 220, BOT)).toBe(false);
    expect(hasBrief([], 220, BOT)).toBe(false);
  });

  test('designer-apply.ts posts with the ticket-keyed marker, through hasBrief', () => {
    const s = src('.github/agents/designer-apply.ts');
    expect(s).toContain('hasBrief(comments, ticket, BOT)');
    expect(s).toContain('${briefTicketMark(ticket)}\\n${body}');
    expect(s).not.toMatch(/briefMark\(ticket, runId\)/);
  });
});

// Runs designer-apply.ts with fetch replaced, as tests/site-agents-required-steps.spec.ts does.
test.describe('#272 item 4: a restarted Designer apply posts its Brief once', () => {
  let dir = '';
  test.beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'site-agents-272-'));
  });
  test.afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  const FAKE_FETCH = `data:text/javascript,${encodeURIComponent(`
const routes = JSON.parse(process.env.MOCK_ROUTES || '{}');
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = init.method || 'GET';
  const key = method + ' ' + u.pathname.replace(/^\\/repos\\/o\\/r/, '');
  console.log('CALL ' + JSON.stringify({ key, body: init.body ? JSON.parse(init.body) : null }));
  const body = key in routes ? routes[key] : method === 'GET' ? [] : {};
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
};
`)}`;

  type Call = { key: string; body: { body?: string } | null };
  function apply(runId: string, ticketComments: { body: string; user: { login: string } }[]): Call[] {
    const shot = 'a_1440_0.png';
    writeFileSync(join(dir, shot), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]));
    const out = join(dir, 'designer.json');
    const brief = '### Live measurements\n\nx\n\n### Tokens\n\nx\n\n### Components\n\nx\n\n### Interactions\n\nNone\n\n### Follow-ups\n\nNone';
    writeFileSync(out, JSON.stringify({ action: 'brief', summary: 'The hero.', brief, screenshots: [{ file: shot, caption: 'A, top, 1440' }] }));
    const routes = {
      'GET /git/ref/heads/screenshots': { object: { sha: 'h' } },
      'GET /git/commits/h': { tree: { sha: 't' } },
      'GET /issues/81': { number: 81, title: 'Hero design', state: 'closed', labels: [] },
      'GET /issues/81/comments': ticketComments,
    };
    const r = spawnSync(process.execPath, ['--import', FAKE_FETCH, '.github/agents/designer-apply.ts'], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't', DISPATCH_TOKEN: 't', RUN_URL: `https://run/${runId}`, MOCK_ROUTES: JSON.stringify(routes), TICKET: '81', RUN_ID: runId, RESULT: 'success', OUTPUT_FILE: out, SHOTS_DIR: dir },
      encoding: 'utf8',
    });
    expect(r.status, r.stderr).toBe(0);
    return r.stdout
      .split('\n')
      .filter((l) => l.startsWith('CALL '))
      .map((l) => JSON.parse(l.slice(5)));
  }
  const posted = (calls: Call[]) => calls.filter((c) => c.key === 'POST /issues/81/comments').map((c) => c.body!.body!);

  test('a first apply posts the Brief with the ticket-keyed marker', () => {
    const [brief] = posted(apply('111', []));
    expect(brief.split('\n')[0]).toBe('<!-- design-brief: #81 -->');
    expect(brief).toContain('## Design Brief');
  });

  test('a restarted apply (a new run ID) finds the Brief by its ticket-keyed marker and posts nothing', () => {
    expect(posted(apply('222', [{ body: `${briefTicketMark(81)}\n## Handoff from #81: Hero design`, user: { login: BOT } }]))).toEqual([]);
  });

  test('a Brief posted before #272 with the run-keyed marker is not posted again', () => {
    expect(posted(apply('222', [{ body: `${briefMark(81, '111')}\n## Handoff from #81: Hero design`, user: { login: BOT } }]))).toEqual([]);
  });

  test("someone else's comment carrying the marker doesn't stop the Brief", () => {
    expect(posted(apply('222', [{ body: `${briefTicketMark(81)}\nnot a Brief`, user: { login: 'someone' } }]))).toHaveLength(1);
  });
});
