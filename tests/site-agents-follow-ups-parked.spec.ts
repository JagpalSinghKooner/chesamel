import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { NEEDS_HUMAN, NEEDS_INFO, PARKED, READY, notFrontier } from '../.github/agents/engine';
import { PARK_DEPTH, followUpFrom, itemLine, parkReason, parseFollowUps, reviewSection, type Origin } from '../.github/agents/follow-ups';
import { checkFollowUps, followUpDepth, openFollowUps, type Client } from '../.github/agents/follow-ups-github';

// #634 (ADR-0013 decisions 7, 8 and 9): fewer follow-ups. A Harness Developer
// pull request's follow-ups open `parked` with the priority its line carries;
// any follow-up three or more deep (through the `<!-- follow-up: #n … -->`
// chain) opens `parked` too, whatever its Role; and a size that takes the
// standard Tailwind step nearest live's is at parity (ADR-0015), so nothing opens for it.

const src = (f: string) => readFileSync(f, 'utf8');
const line = (o: Record<string, string>) =>
  `- ${Object.entries(o)
    .map(([k, v]) => `${k}: ${v}`)
    .join(' | ')}`;
const engineWork = { role: 'harness-developer', brief: 'no', kind: 'decide', what: 'Watch reads the parked label', where: '.github/agents/watch-rules.ts', source: '#634 handoff' };
const copyLive = { role: 'developer', brief: 'no', kind: 'copy-live', what: 'Footer gap at live size', where: '/ (Footer.astro)', source: 'measure.mjs / printed 48px, ours 56px' };
const prBody = (followUps: string) => `Ticket: #87\n\nWhat changed.\n\n## Follow-ups\n\n${followUps}\n\n## Handoff\n\n**Landed:** x.\n`;
const parentBody = '## Parent\n\nNone.\n\n## Settled decisions\n\n- Settled on #66.\n';
const mark = (from: number) => `<!-- follow-up: #${from} via #${from + 100} item 1 -->`;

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
  const notFound = (what: string) => Object.assign(new Error(`${what}: 404`), { status: 404 });
  const get = (n: number) => {
    const i = issues.get(n);
    if (!i) throw notFound(`GET /issues/${n}`);
    return i;
  };
  const gh: Client = {
    api: async <T>(path: string) => {
      const m = path.match(/^\/issues\/(\d+)(\/parent)?$/);
      if (!m) throw notFound(path);
      const i = get(Number(m[1]));
      if (m[2]) {
        if (!i.parent) throw notFound(path);
        return get(i.parent) as T;
      }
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
  const labelsOf = (n: number) => get(n).labels.map((l) => l.name);
  return { gh, issues, labelsOf };
}

const origin: Origin = { kind: 'pr', ticket: 87, pr: 275, url: 'https://github.com/o/r/pull/275' };
const harnessTicket = { number: 87, title: 'Engine work', parent: 66, labels: [{ name: 'role:harness-developer' }] };

async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const log = console.log;
  console.log = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
  }
}

test.describe('a follow-up line carries a priority', () => {
  test('priority reads as high, medium or low; anything else is named', () => {
    const r = parseFollowUps(prBody(line({ ...engineWork, priority: 'high' })));
    expect(r).toMatchObject({ ok: true, items: [{ role: 'harness-developer', priority: 'high' }] });
    const bad = parseFollowUps(prBody(line({ ...engineWork, priority: 'urgent' })));
    expect(bad).toMatchObject({ ok: false, problems: [expect.stringContaining('priority "urgent"')] });
  });

  test('a line without one reads as before, with no priority key', () => {
    const r = parseFollowUps(prBody(line(copyLive)));
    expect(r.ok && r.items[0]).not.toHaveProperty('priority');
  });

  test('a Harness Developer list must give each new ticket a priority; an existing item needs none', () => {
    expect(checkFollowUps(prBody(line(engineWork)), 2, true)).toMatchObject({ ok: false, why: 'invalid', detail: [expect.stringContaining('must carry `priority: high|medium|low`')] });
    expect(checkFollowUps(prBody(line({ ...engineWork, existing: '#631' })), 2, true)).toMatchObject({ ok: true });
    expect(checkFollowUps(prBody(line({ ...engineWork, priority: 'low' })), 2, true)).toMatchObject({ ok: true });
    // Any other Role's list may leave it out.
    expect(checkFollowUps(prBody(line(copyLive)), 2)).toMatchObject({ ok: true });
  });

  test('itemLine keeps the space after the colon, with and without a priority', () => {
    const withPriority = parseFollowUps(prBody(line({ ...engineWork, priority: 'high' })));
    const without = parseFollowUps(prBody(line(copyLive)));
    if (!withPriority.ok || !without.ok) throw new Error('fixtures should parse');
    expect(itemLine(withPriority.items[0])).toBe(
      '- `role:harness-developer`, brief: no, decide, priority: high: Watch reads the parked label (where: .github/agents/watch-rules.ts; source: #634 handoff)',
    );
    expect(itemLine(without.items[0])).toBe('- `role:developer`, brief: no, copy-live: Footer gap at live size (where: / (Footer.astro); source: measure.mjs / printed 48px, ours 56px)');
  });
});

test.describe('a Harness Developer follow-up opens parked with its priority (#634)', () => {
  test('parked and priority:high, never ready-for-agent, never asking its decide question yet', async () => {
    const g = github([{ number: 66, title: 'Parent', body: parentBody }, harnessTicket]);
    const [n] = (await quiet(() => openFollowUps(g.gh, origin, prBody(line({ ...engineWork, priority: 'high' })), 2)))!;
    expect(g.labelsOf(n)).toEqual(['role:harness-developer', PARKED, 'priority:high']);
    expect(g.labelsOf(n)).not.toContain(READY);
    expect(g.labelsOf(n)).not.toContain(NEEDS_INFO);
    expect(g.issues.get(n)!.comments).toEqual([]);
    expect(g.issues.get(n)!.body).toContain('**Parked** (#634): it came from a Harness Developer pull request');
    expect(g.issues.get(87)!.comments.at(-1)).toContain(`#${n} \`role:harness-developer\`, \`${PARKED}\` \`priority:high\``);
  });

  test('a copy-live item from a Harness Developer pull request parks too', async () => {
    const g = github([{ number: 66, title: 'Parent', body: parentBody }, harnessTicket]);
    const [n] = (await quiet(() => openFollowUps(g.gh, origin, prBody(line({ ...copyLive, priority: 'medium' })), 2)))!;
    expect(g.labelsOf(n)).toEqual(['role:developer', PARKED, 'priority:medium']);
  });

  test('one with no priority opens nothing and stops the ticket with needs-human', async () => {
    const g = github([{ number: 66, title: 'Parent', body: parentBody }, harnessTicket]);
    const before = g.issues.size;
    expect(await quiet(() => openFollowUps(g.gh, origin, prBody(line(engineWork)), 2))).toBeNull();
    expect(g.issues.size).toBe(before);
    expect(g.labelsOf(87)).toContain(NEEDS_HUMAN);
  });

  test('a Developer pull request with the same line opens it as before', async () => {
    const g = github([{ number: 66, title: 'Parent', body: parentBody }, { ...harnessTicket, labels: [{ name: 'role:developer' }] }]);
    const [n] = (await quiet(() => openFollowUps(g.gh, origin, prBody(line(copyLive)), 2)))!;
    expect(g.labelsOf(n)).toEqual(['role:developer', READY]);
  });
});

test.describe('the depth cap: a follow-up three or more deep opens parked (#634)', () => {
  // #85 is the original ticket; #86 a follow-up of it; #87 a follow-up of #86.
  const chain = () =>
    github([
      { number: 66, title: 'Parent', body: parentBody },
      { number: 85, parent: 66, body: '## Parent\n\n#66.' },
      { number: 86, parent: 66, body: `${mark(85)}\n## Parent` },
      { number: 87, parent: 66, labels: [{ name: 'role:developer' }], body: `${mark(86)}\n## Parent` },
    ]);

  test('followUpFrom reads the marker, and followUpDepth counts the chain', async () => {
    expect(followUpFrom(`${mark(86)}\n## Parent`)).toBe(86);
    expect(followUpFrom('<!-- follow-up: #84 via its Design Brief item 2 brief -->')).toBe(84);
    expect(followUpFrom('## Parent\n\n#66.')).toBeNull();
    const g = chain();
    expect(await followUpDepth(g.gh, g.issues.get(85) as never)).toBe(1);
    expect(await followUpDepth(g.gh, g.issues.get(86) as never)).toBe(2);
    expect(await followUpDepth(g.gh, g.issues.get(87) as never)).toBe(3);
    expect(PARK_DEPTH).toBe(3);
  });

  test('a depth-3 copy-live follow-up opens parked, with no priority when its line gives none', async () => {
    const g = chain();
    const [n] = (await quiet(() => openFollowUps(g.gh, origin, prBody(line(copyLive)), 2)))!;
    expect(g.labelsOf(n)).toEqual(['role:developer', PARKED]);
    expect(g.issues.get(n)!.body).toContain('it is 3 follow-ups deep');
    // A follow-up of the parked one is a fourth level and parks again.
    expect(await followUpDepth(g.gh, g.issues.get(n) as never)).toBe(4);
  });

  test('a depth-2 copy-live follow-up still opens and starts by itself', async () => {
    const g = chain();
    const [n] = (await quiet(() => openFollowUps(g.gh, { ...origin, ticket: 86 }, prBody(line(copyLive)), 2)))!;
    expect(g.labelsOf(n)).toEqual(['role:developer', READY]);
  });

  test('a loop or a missing ticket in the chain ends the count', async () => {
    const loop = github([
      { number: 90, body: mark(91) },
      { number: 91, body: mark(90) },
    ]);
    expect(await followUpDepth(loop.gh, loop.issues.get(90) as never)).toBe(2);
    const gone = github([{ number: 92, body: mark(9) }]);
    expect(await followUpDepth(gone.gh, gone.issues.get(92) as never)).toBe(2);
  });

  test('parkReason: a harness origin or depth 3 parks; depth 2 elsewhere does not', () => {
    expect(parkReason(true, 1)).toContain('Harness Developer');
    expect(parkReason(false, 3)).toContain('3 follow-ups deep');
    expect(parkReason(false, 2)).toBeNull();
  });
});

test('a parked ticket is never in the frontier, even with ready-for-agent', () => {
  const t = { number: 700, open: true, labels: [READY, 'role:developer', PARKED], author: 'chesamel-bot[bot]', openBlockers: [] };
  expect(notFrontier(t)).toContain(PARKED);
  expect(notFrontier({ ...t, labels: [READY, 'role:developer'] })).toBeNull();
});

test("the Reviewer's section names a Harness Developer item with no priority", () => {
  const body = prBody(line(engineWork));
  const facts = { body, staleRows: [], unclearRows: [], badExisting: [] };
  expect(reviewSection({ ...facts, harness: true })).toContain('**Missing priorities:**');
  expect(reviewSection({ ...facts, body: prBody(line({ ...engineWork, priority: 'low' })), harness: true })).toContain('every item opens `parked` with its priority');
  expect(reviewSection(facts)).not.toContain('priorit');
});

test.describe('the rules say so', () => {
  test("the Harness Developer's run rules give the priority field and the parked rule", () => {
    const text = src('.github/agents/run-harness-developer.md');
    expect(text).toContain('| priority: high|medium|low');
    expect(text).toContain('opens `parked`');
  });

  test('Company Knowledge gives every Role the ADR-0015 parity rule: sizes on the standard scale, content exact', () => {
    const text = src('site-agents/company-knowledge.md');
    expect(text).toContain('## At parity (ADR-0015, 7 Dec 2026)');
    expect(text).toContain('**Exact, no tolerance:** content');
    expect(text).toMatch(/standard\*\* step nearest live's measured value/);
    expect(text).toMatch(/size difference from live is no follow-up, no send-back/);
  });

  test('the Reviewer sends nothing back for a size on the nearest standard step', () => {
    expect(src('.github/agents/run-reviewer.md')).toContain("**At parity** (ADR-0015, replacing ADR-0013 decision 9 for sizes): a size using Tailwind's standard step nearest live's value is a match");
  });
});
