import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PROJECT_MANAGER, READY } from '../.github/agents/engine';
import { followUpMark, summaryMark, type Origin } from '../.github/agents/follow-ups';
import { openFollowUps, openItems, reviewFollowUps, type Client } from '../.github/agents/follow-ups-github';
import { readOnly } from '../.github/agents/read-only-client';

// #253: hardening from #230's overnight review. A failed sub-issue link, or a
// restarted Designer run, must never open a follow-up twice, and the
// Reviewer's context must never be able to write.

const src = (f: string) => readFileSync(f, 'utf8');
const line = (o: Record<string, string>) =>
  `- ${Object.entries(o)
    .map(([k, v]) => `${k}: ${v}`)
    .join(' | ')}`;
const copyLive = { role: 'developer', brief: 'no', kind: 'copy-live', what: 'Buttons at live size', where: '/what-we-do/', source: 'register row "Most buttons are 16px text"' };
const prBody = (followUps: string) => `Ticket: #85\n\nWhat changed.\n\n## Follow-ups\n\n${followUps}\n\n## Handoff\n\n**Landed:** x.\n`;
const parentBody = '## Parent\n\n#1.\n\n## Settled decisions\n\n- Copy wording word for word.\n';

interface FakeIssue {
  id: number;
  number: number;
  title: string;
  state: 'open' | 'closed';
  user: { login: string } | null;
  labels: { name: string }[];
  body: string | null;
}

/** An in-memory GitHub that can fail the next N sub-issue links, and lists open issues by label. */
function fakeGitHub(seed: { issues: Partial<FakeIssue>[]; parents?: Record<number, number> }) {
  const issues = new Map<number, FakeIssue>();
  for (const i of seed.issues) issues.set(i.number!, { id: 1000 + i.number!, title: `#${i.number}`, state: 'open', user: { login: PROJECT_MANAGER }, labels: [], body: '', ...i } as FakeIssue);
  const parents = new Map<number, number>(Object.entries(seed.parents ?? {}).map(([k, v]) => [Number(k), v]));
  const comments = new Map<number, string[]>();
  const blockedBy = new Map<number, number[]>();
  const calls: string[] = [];
  const fail = { links: 0 };
  let next = Math.max(...issues.keys()) + 1;
  const byId = (id: number) => [...issues.values()].find((i) => i.id === id)!;
  const notFound = () => Object.assign(new Error('404'), { status: 404 });

  const get = (path: string): unknown => {
    let m: RegExpMatchArray | null;
    if ((m = path.match(/^\/issues\?state=open&labels=([^&]+)/))) {
      const label = decodeURIComponent(m[1]);
      return [...issues.values()].filter((i) => i.state === 'open' && i.labels.some((l) => l.name === label));
    }
    if ((m = path.match(/^\/issues\/(\d+)$/))) return issues.get(Number(m[1])) ?? Promise.reject(notFound());
    if ((m = path.match(/^\/issues\/(\d+)\/parent$/))) {
      const p = parents.get(Number(m[1]));
      return p ? issues.get(p) : Promise.reject(notFound());
    }
    if ((m = path.match(/^\/issues\/(\d+)\/sub_issues/))) return [...parents.entries()].filter(([, p]) => p === Number(m![1])).map(([c]) => issues.get(c));
    if ((m = path.match(/^\/issues\/(\d+)\/comments/))) return (comments.get(Number(m[1])) ?? []).map((body) => ({ body }));
    if (path.startsWith('/contents/docs/changes-from-live.md')) return Promise.reject(notFound());
    throw new Error(`unexpected GET ${path}`);
  };
  const gh: Client = {
    api: async <T>(path: string) => (await get(path)) as T,
    all: async <T>(path: string) => (await get(path)) as T[],
    post: async <T>(path: string, body: any, method = 'POST') => {
      calls.push(`${method} ${path}`);
      let m: RegExpMatchArray | null;
      if (path === '/issues') {
        const n = next++;
        const issue: FakeIssue = { id: 1000 + n, number: n, title: body.title, body: body.body, state: 'open', user: { login: 'chesamel-bot[bot]' }, labels: body.labels.map((name: string) => ({ name })) };
        issues.set(n, issue);
        return issue as T;
      }
      if ((m = path.match(/^\/issues\/(\d+)\/sub_issues$/))) {
        if (fail.links > 0) {
          fail.links--;
          throw Object.assign(new Error('502 sub-issue link failed'), { status: 502 });
        }
        parents.set(byId(body.sub_issue_id).number, Number(m[1]));
      } else if ((m = path.match(/^\/issues\/(\d+)\/dependencies\/blocked_by$/))) blockedBy.set(Number(m[1]), [...(blockedBy.get(Number(m[1])) ?? []), byId(body.issue_id).number]);
      else if ((m = path.match(/^\/issues\/(\d+)\/comments$/))) comments.set(Number(m[1]), [...(comments.get(Number(m[1])) ?? []), body.body]);
      else if ((m = path.match(/^\/issues\/(\d+)\/labels$/))) {
        const i = issues.get(Number(m[1]))!;
        for (const name of body.labels) if (!i.labels.some((l) => l.name === name)) i.labels.push({ name });
      } else throw new Error(`unexpected ${method} ${path}`);
      return undefined as T;
    },
  };
  const opened = () => [...issues.values()].filter((i) => i.user?.login === 'chesamel-bot[bot]');
  return { gh, issues, parents, comments, blockedBy, calls, fail, opened };
}

const origin: Origin = { kind: 'pr', ticket: 85, pr: 208, url: 'https://github.com/o/r/pull/208' };

test.describe('#253 item 1: a failed sub-issue link opens no duplicate', () => {
  test('a link that fails after POST /issues, then a re-run, leaves one ticket, linked and started', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    g.fail.links = 1;
    await expect(openFollowUps(g.gh, origin, prBody(line(copyLive)), 2)).rejects.toThrow('sub-issue link failed');
    expect(g.opened()).toHaveLength(1);
    const [orphan] = g.opened();
    expect(g.parents.has(orphan.number)).toBe(false);

    const second = await openFollowUps(g.gh, origin, prBody(line(copyLive)), 2);
    expect(second).toEqual([orphan.number]);
    expect(g.opened()).toHaveLength(1);
    expect(g.parents.get(orphan.number)).toBe(65);
    expect(g.issues.get(orphan.number)!.labels.map((l) => l.name)).toEqual(['role:developer', READY]);
    expect(g.calls.filter((c) => c === 'POST /issues')).toHaveLength(1);
  });

  test('a brief: yes pair whose link fails is finished on the re-run: the blocker is linked once and the work ticket opens once', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    g.fail.links = 1;
    const body = prBody(line({ ...copyLive, brief: 'yes' }));
    await expect(openFollowUps(g.gh, origin, body, 2)).rejects.toThrow();
    const [designer, work] = (await openFollowUps(g.gh, origin, body, 2))!;
    expect(g.opened().map((i) => i.number)).toEqual([designer, work]);
    expect(g.blockedBy.get(work)).toEqual([designer]);
    expect(g.parents.get(designer)).toBe(65);
    expect(g.parents.get(work)).toBe(65);
  });

  test("a decide follow-up's question is posted once across the failed run and the re-run", async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    const body = prBody(line({ ...copyLive, kind: 'decide', what: 'A new hover colour' }));
    g.fail.links = 1;
    await expect(openFollowUps(g.gh, origin, body, 2)).rejects.toThrow();
    const [n] = (await openFollowUps(g.gh, origin, body, 2))!;
    await openFollowUps(g.gh, origin, body, 2);
    expect((g.comments.get(n) ?? []).filter((c) => c.includes('question -->'))).toHaveLength(1);
  });

  test('a listing that fails stops the run (#272): nothing is opened blind, and a re-run tries again', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    const all = g.gh.all;
    g.gh.all = async <T>(path: string, cap?: number) => (path.startsWith('/issues?') ? Promise.reject(new Error('500')) : all<T>(path, cap));
    await expect(openFollowUps(g.gh, origin, prBody(line(copyLive)), 2)).rejects.toThrow("Couldn't list the open");
    expect(g.opened()).toHaveLength(0);
  });

  test('an open issue with the same marker but another Role label, or a closed one, is not taken', async () => {
    const mark = followUpMark(origin, 0);
    const g = fakeGitHub({
      issues: [
        { number: 65, body: parentBody },
        { number: 85 },
        { number: 90, body: mark, labels: [{ name: 'role:designer' }] },
        { number: 91, body: mark, labels: [{ name: 'role:developer' }], state: 'closed' },
      ],
      parents: { 85: 65 },
    });
    const [n] = (await openFollowUps(g.gh, origin, prBody(line(copyLive)), 2))!;
    expect(n).toBe(92);
  });
});

test.describe('#253 item 2: a restarted Designer run opens no duplicate follow-up', () => {
  test("a Brief's markers name the ticket and item, never the run", () => {
    const a: Origin = { kind: 'brief', ticket: 84, runId: '111', url: 'https://github.com/o/r/actions/runs/111' };
    const b: Origin = { ...a, runId: '222', url: 'https://github.com/o/r/actions/runs/222' };
    expect(followUpMark(a, 0)).toBe(followUpMark(b, 0));
    expect(followUpMark(a, 0, true)).toBe(followUpMark(b, 0, true));
    expect(summaryMark(a)).toBe(summaryMark(b));
    expect(followUpMark(a, 0)).not.toContain('111');
    expect(followUpMark(a, 0)).toContain('#84');
    expect(followUpMark(a, 0)).not.toBe(followUpMark(a, 1));
    expect(followUpMark(a, 0)).not.toBe(followUpMark({ ...a, ticket: 83 }, 0));
  });

  test('an apply that opened follow-ups and then failed, restarted with a new run ID, opens nothing twice', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 84 }], parents: { 84: 65 } });
    const items = [
      { role: 'developer' as const, brief: false, kind: 'copy-live' as const, what: 'Buttons at live size', where: '/what-we-do/', source: 'Brief', existing: null },
      { role: 'content-writer' as const, brief: true, kind: 'copy-live' as const, what: 'Date line', where: '/news/', source: 'Brief', existing: null },
    ];
    const first = await openItems(g.gh, { kind: 'brief', ticket: 84, runId: '111', url: 'https://github.com/o/r/actions/runs/111' }, items);
    const second = await openItems(g.gh, { kind: 'brief', ticket: 84, runId: '222', url: 'https://github.com/o/r/actions/runs/222' }, items);
    expect(second).toEqual(first);
    expect(g.opened()).toHaveLength(3);
    expect(g.comments.get(84)).toHaveLength(1);
  });

  test("pull request follow-ups are still keyed on the pull request", () => {
    expect(followUpMark(origin, 0)).not.toBe(followUpMark({ ...origin, pr: 209 }, 0));
  });
});

test.describe("#253 item 3: the Reviewer's context can't write", () => {
  test('readOnly passes reads through and refuses every write', async () => {
    const g = fakeGitHub({ issues: [{ number: 85 }] });
    const ro = readOnly(g.gh);
    expect((await ro.api<{ number: number }>('/issues/85')).number).toBe(85);
    await expect(ro.post('/issues/85/comments', { body: 'x' })).rejects.toThrow('read-only client');
    await expect(ro.post('/issues/85', { state: 'closed' }, 'PATCH')).rejects.toThrow('PATCH /issues/85');
    expect(g.calls).toEqual([]);
  });

  test('reviewFollowUps works through the read-only client and writes nothing', async () => {
    const g = fakeGitHub({ issues: [{ number: 85 }, { number: 227, state: 'closed' }] });
    const section = await reviewFollowUps(readOnly(g.gh), { body: prBody(line({ ...copyLive, existing: '#227' })), sha: 'abc', ticket: 85, diff: '' });
    expect(section).toContain('#227');
    expect(g.calls).toEqual([]);
  });

  test('review-context.ts gives reviewFollowUps the read-only client and imports no post', () => {
    const s = src('.github/agents/review-context.ts');
    expect(s).toMatch(/reviewFollowUps\(readOnly\(\{ api, all \}\)/);
    expect(s).not.toMatch(/import \{[^}]*\bpost\b[^}]*\} from '\.\/github\.ts'/);
    expect(s).not.toMatch(/reviewFollowUps\(\{/);
    expect(s).toContain("import { readOnly } from './read-only-client.ts';");
  });
});
