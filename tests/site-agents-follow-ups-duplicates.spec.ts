import { test, expect } from '@playwright/test';
import { openItems, type Client } from '../.github/agents/follow-ups-github';
import { baseTitle, duplicateOf, type FollowUp, type Origin } from '../.github/agents/follow-ups';

// #354: #86's Design Brief opened #271 and #87's pull request #275 opened #317,
// both "Header logo at live's size (160×46, 120×35 on phones)" under #66, and
// both ran. Before opening a follow-up, openItems (the after-merge job and the
// Designer's apply job) now skips one whose title, without its "(follow-up
// from #<n>)" suffix, matches a sub-issue of the same parent that is open or
// closed as completed, and comments the second source on that ticket.

const LOGO = "Header logo at live's size (160×46, 120×35 on phones)";

test.describe('duplicateOf', () => {
  const sib = (number: number, title: string, state: 'open' | 'closed', state_reason: string | null = null) => ({ number, title, state, state_reason });

  test('the suffix, spaces and case are set aside', () => {
    expect(baseTitle(`${LOGO} (follow-up from #86)`)).toBe(baseTitle(`  ${LOGO.toUpperCase()}   (follow-up from #87)`));
  });

  test('an open one or one closed as completed is a duplicate', () => {
    expect(duplicateOf(`${LOGO} (follow-up from #87)`, [sib(271, `${LOGO} (follow-up from #86)`, 'open')])?.number).toBe(271);
    expect(duplicateOf(`${LOGO} (follow-up from #87)`, [sib(271, `${LOGO} (follow-up from #86)`, 'closed', 'completed')])?.number).toBe(271);
  });

  test('one closed as not planned or as a duplicate is not; nor is a different title', () => {
    expect(duplicateOf(`${LOGO} (follow-up from #87)`, [sib(271, `${LOGO} (follow-up from #86)`, 'closed', 'not_planned')])).toBeNull();
    expect(duplicateOf(`${LOGO} (follow-up from #87)`, [sib(317, `${LOGO} (follow-up from #87)`, 'closed', 'duplicate')])).toBeNull();
    expect(duplicateOf('Header logo hover (follow-up from #87)', [sib(271, `${LOGO} (follow-up from #86)`, 'open')])).toBeNull();
  });

  test('a Design Brief ticket only matches another Design Brief ticket', () => {
    expect(duplicateOf(`Design Brief: ${LOGO} (follow-up from #87)`, [sib(271, `${LOGO} (follow-up from #86)`, 'open')])).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// openItems against an in-memory GitHub

interface Fake {
  id: number;
  number: number;
  title: string;
  state: 'open' | 'closed';
  state_reason: string | null;
  user: { login: string };
  labels: { name: string }[];
  body: string;
  comments: string[];
  parent: number | null;
}

function github(seed: Partial<Fake>[]) {
  const issues = new Map<number, Fake>();
  let next = 500;
  for (const s of seed) issues.set(s.number!, { id: s.number! * 10, title: '', state: 'open', state_reason: null, user: { login: 'chesamel-bot[bot]' }, labels: [], body: '', comments: [], parent: null, ...s } as Fake);
  const get = (n: number) => issues.get(n) ?? (() => { throw Object.assign(new Error(`GET /issues/${n}: 404`), { status: 404 }); })();
  const gh: Client = {
    api: async <T>(path: string) => {
      const m = path.match(/^\/issues\/(\d+)(\/parent)?$/)!;
      const i = get(Number(m[1]));
      if (m[2]) return (i.parent ? get(i.parent) : (() => { throw Object.assign(new Error('404'), { status: 404 }); })()) as T;
      return i as T;
    },
    all: async <T>(path: string) => {
      let m = path.match(/^\/issues\/(\d+)\/sub_issues$/);
      if (m) return [...issues.values()].filter((i) => i.parent === Number(m![1])) as T[];
      m = path.match(/^\/issues\/(\d+)\/comments$/);
      if (m) return get(Number(m[1])).comments.map((body) => ({ body })) as T[];
      if (path.startsWith('/issues?')) return [...issues.values()].filter((i) => i.state === 'open') as T[];
      if (/\/dependencies\/blocked_by$/.test(path)) return [] as T[];
      throw new Error(`unexpected list ${path}`);
    },
    post: async <T>(path: string, body: any) => {
      if (path === '/issues') {
        const n = next++;
        issues.set(n, { id: n * 10, number: n, title: body.title, state: 'open', state_reason: null, user: { login: 'chesamel-bot[bot]' }, labels: body.labels.map((name: string) => ({ name })), body: body.body, comments: [], parent: null });
        return issues.get(n) as T;
      }
      let m = path.match(/^\/issues\/(\d+)\/sub_issues$/);
      if (m) {
        [...issues.values()].find((i) => i.id === body.sub_issue_id)!.parent = Number(m[1]);
        return {} as T;
      }
      m = path.match(/^\/issues\/(\d+)\/comments$/);
      if (m) {
        get(Number(m[1])).comments.push(body.body);
        return {} as T;
      }
      m = path.match(/^\/issues\/(\d+)\/labels$/);
      if (m) {
        get(Number(m[1])).labels.push(...body.labels.map((name: string) => ({ name })));
        return {} as T;
      }
      return {} as T;
    },
  };
  return { gh, issues };
}

const item = (what: string, extra: Partial<FollowUp> = {}): FollowUp => ({ role: 'developer', brief: false, kind: 'copy-live', what, where: 'Header (Header.astro)', source: "#86's Design Brief, measure.mjs printed 160x46", existing: null, ...extra });
const origin: Origin = { kind: 'pr', ticket: 87, pr: 275, url: 'https://github.com/o/r/pull/275' };

async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const log = console.log;
  console.log = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
  }
}

test.describe('openItems skips a follow-up already open under the same parent (#354)', () => {
  test("#317's case: the same work from a second source is not opened; the existing ticket gets the source, and no ready-for-agent", async () => {
    const { gh, issues } = github([
      { number: 66, title: 'Header parity' },
      { number: 87, title: 'Header', parent: 66 },
      { number: 271, title: `${LOGO} (follow-up from #86)`, parent: 66, labels: [{ name: 'role:developer' }, { name: 'ready-for-agent' }] },
    ]);
    const before = issues.size;
    await quiet(() => openItems(gh, origin, [item(LOGO)]));
    expect(issues.size).toBe(before);
    const existing = issues.get(271)!;
    expect(existing.comments.join('\n')).toContain('#87 (pull request #275, https://github.com/o/r/pull/275) listed the same follow-up');
    expect(existing.comments.join('\n')).toContain("> Source: #86's Design Brief");
    expect(existing.labels.filter((l) => l.name === 'ready-for-agent')).toHaveLength(1);
    expect(issues.get(87)!.comments.join('\n')).toContain('#271 already holds this work');
  });

  test('a re-run comments on the existing ticket only once', async () => {
    const { gh, issues } = github([
      { number: 66, title: 'Header parity' },
      { number: 87, title: 'Header', parent: 66 },
      { number: 271, title: `${LOGO} (follow-up from #86)`, parent: 66 },
    ]);
    await quiet(() => openItems(gh, origin, [item(LOGO)]));
    await quiet(() => openItems(gh, origin, [item(LOGO)]));
    expect(issues.get(271)!.comments).toHaveLength(1);
  });

  test('one closed as not planned does not block it: a new ticket opens', async () => {
    const { gh, issues } = github([
      { number: 66, title: 'Header parity' },
      { number: 87, title: 'Header', parent: 66 },
      { number: 271, title: `${LOGO} (follow-up from #86)`, parent: 66, state: 'closed', state_reason: 'not_planned' },
    ]);
    await quiet(() => openItems(gh, origin, [item(LOGO)]));
    const opened = [...issues.values()].filter((i) => i.title === `${LOGO} (follow-up from #87)`);
    expect(opened).toHaveLength(1);
    expect(opened[0].parent).toBe(66);
    expect(opened[0].labels.map((l) => l.name)).toContain('ready-for-agent');
  });

  test('the same title under a different parent is not a duplicate', async () => {
    const { gh, issues } = github([
      { number: 66, title: 'Header parity' },
      { number: 70, title: 'Other parent' },
      { number: 87, title: 'Header', parent: 66 },
      { number: 271, title: `${LOGO} (follow-up from #86)`, parent: 70 },
    ]);
    await quiet(() => openItems(gh, origin, [item(LOGO)]));
    expect([...issues.values()].filter((i) => i.title === `${LOGO} (follow-up from #87)` && i.parent === 66)).toHaveLength(1);
  });

  test('other items in the same list still open', async () => {
    const { gh, issues } = github([
      { number: 66, title: 'Header parity' },
      { number: 87, title: 'Header', parent: 66 },
      { number: 271, title: `${LOGO} (follow-up from #86)`, parent: 66 },
    ]);
    await quiet(() => openItems(gh, origin, [item(LOGO), item('Header search icon at live size')]));
    expect([...issues.values()].filter((i) => i.title === 'Header search icon at live size (follow-up from #87)')).toHaveLength(1);
    expect([...issues.values()].filter((i) => baseTitle(i.title) === baseTitle(LOGO))).toHaveLength(1);
  });
});
