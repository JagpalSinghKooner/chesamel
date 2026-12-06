import { test, expect } from '@playwright/test';
import { openItems, type Client } from '../.github/agents/follow-ups-github';
import { briefWorkKey, duplicateComment, duplicateMark, followUpMark, type FollowUp, type Origin } from '../.github/agents/follow-ups';

// #475: a `brief: yes` follow-up makes a Designer ticket and the work ticket
// it blocks. When the work ticket already has a twin under the same parent
// (#354), the work isn't opened again, so a new Designer ticket would block
// nothing. openItems now opens no Designer ticket then, and the duplicate
// comment on the twin says a Design Brief was suggested, with the source
// (the Project Manager, 6 Dec 2026, "Ask on the existing ticket").
// noteDuplicate builds its marker with duplicateMark (one marker builder).

const WORK = "Header logo at live's size (160×46, 120×35 on phones)";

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
  const notFound = (what: string) => {
    throw Object.assign(new Error(`${what}: 404`), { status: 404 });
  };
  const get = (n: number) => issues.get(n) ?? notFound(`GET /issues/${n}`);
  const blockers = new Map<number, number[]>();
  const gh: Client = {
    api: async <T>(path: string) => {
      const m = path.match(/^\/issues\/(\d+)(\/parent)?$/)!;
      const i = get(Number(m[1]));
      if (m[2]) return (i.parent ? get(i.parent) : notFound('parent')) as T;
      return i as T;
    },
    all: async <T>(path: string) => {
      let m = path.match(/^\/issues\/(\d+)\/sub_issues$/);
      if (m) return [...issues.values()].filter((i) => i.parent === Number(m![1])) as T[];
      m = path.match(/^\/issues\/(\d+)\/comments$/);
      if (m) return get(Number(m[1])).comments.map((body) => ({ body })) as T[];
      if (path.startsWith('/issues?')) return [...issues.values()].filter((i) => i.state === 'open') as T[];
      m = path.match(/^\/issues\/(\d+)\/dependencies\/blocked_by$/);
      if (m) return (blockers.get(Number(m[1])) ?? []).map((n) => get(n)) as T[];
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
      m = path.match(/^\/issues\/(\d+)\/dependencies\/blocked_by$/);
      if (m) {
        const by = [...issues.values()].find((i) => i.id === body.issue_id)!.number;
        blockers.set(Number(m[1]), [...(blockers.get(Number(m[1])) ?? []), by]);
        return {} as T;
      }
      return {} as T;
    },
  };
  return { gh, issues, blockers };
}

const item = (what: string, extra: Partial<FollowUp> = {}): FollowUp => ({ role: 'developer', brief: true, kind: 'copy-live', what, where: 'Header (Header.astro)', source: "#86's Design Brief, measure.mjs printed 160x46", existing: null, ...extra });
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

const seed = (extra: Partial<Fake>[] = []) => [
  { number: 66, title: 'Header parity' },
  { number: 87, title: 'Header', parent: 66 },
  ...extra,
];
const designerTickets = (issues: Map<number, Fake>) => [...issues.values()].filter((i) => i.labels.some((l) => l.name === 'role:designer'));

test.describe('a brief: yes follow-up whose work already has a twin (#475)', () => {
  test('opens no orphan Designer ticket, and no work ticket', async () => {
    const { gh, issues } = github(seed([{ number: 271, title: `${WORK} (follow-up from #86)`, parent: 66, labels: [{ name: 'role:developer' }] }]));
    const before = issues.size;
    const opened = await quiet(() => openItems(gh, origin, [item(WORK)]));
    expect(issues.size).toBe(before);
    expect(designerTickets(issues)).toHaveLength(0);
    expect(opened).toEqual([271]);
  });

  test('comments on the twin, once, that a Design Brief was suggested, with the source', async () => {
    const { gh, issues } = github(seed([{ number: 271, title: `${WORK} (follow-up from #86)`, parent: 66 }]));
    await quiet(() => openItems(gh, origin, [item(WORK)]));
    await quiet(() => openItems(gh, origin, [item(WORK)]));
    const twin = issues.get(271)!;
    expect(twin.comments).toHaveLength(1);
    expect(twin.comments[0]).toContain('#87 (pull request #275, https://github.com/o/r/pull/275) listed the same follow-up');
    expect(twin.comments[0]).toContain('suggested a Design Brief first');
    expect(twin.comments[0]).toContain("> Source: #86's Design Brief");
    expect(twin.comments[0].startsWith(duplicateMark(origin, 0))).toBe(true);
    expect(twin.labels.map((l) => l.name)).not.toContain('ready-for-agent');
  });

  test("the source ticket's summary says the Brief wasn't opened", async () => {
    const { gh, issues } = github(seed([{ number: 271, title: `${WORK} (follow-up from #86)`, parent: 66 }]));
    await quiet(() => openItems(gh, origin, [item(WORK)]));
    const summary = issues.get(87)!.comments.join('\n');
    expect(summary).toContain('Design Brief for #271');
    expect(summary).toContain('#271 already holds this work');
  });

  test('a twin closed as completed counts too; one closed as not planned does not', async () => {
    const done = github(seed([{ number: 271, title: `${WORK} (follow-up from #86)`, parent: 66, state: 'closed', state_reason: 'completed' }]));
    await quiet(() => openItems(done.gh, origin, [item(WORK)]));
    expect(designerTickets(done.issues)).toHaveLength(0);

    const dropped = github(seed([{ number: 271, title: `${WORK} (follow-up from #86)`, parent: 66, state: 'closed', state_reason: 'not_planned' }]));
    await quiet(() => openItems(dropped.gh, origin, [item(WORK)]));
    const brief = designerTickets(dropped.issues);
    expect(brief).toHaveLength(1);
    const work = [...dropped.issues.values()].find((i) => i.title === `${WORK} (follow-up from #87)`)!;
    expect(dropped.blockers.get(work.number)).toEqual([brief[0].number]);
  });

  test('with no twin, the Designer ticket still opens and blocks the work', async () => {
    const { gh, issues, blockers } = github(seed());
    await quiet(() => openItems(gh, origin, [item(WORK)]));
    const brief = designerTickets(issues);
    expect(brief).toHaveLength(1);
    expect(brief[0].title).toBe(`Design Brief: ${WORK} (follow-up from #87)`);
    const work = [...issues.values()].find((i) => i.title === `${WORK} (follow-up from #87)`)!;
    expect(blockers.get(work.number)).toEqual([brief[0].number]);
    expect(work.labels.map((l) => l.name)).toContain('ready-for-agent');
  });

  test('a Designer ticket twin with no work twin keeps #354: the work opens, blocked by that twin, and the twin gets no Brief note', async () => {
    const { gh, issues, blockers } = github(seed([{ number: 270, title: `Design Brief: ${WORK} (follow-up from #86)`, parent: 66, labels: [{ name: 'role:designer' }] }]));
    await quiet(() => openItems(gh, origin, [item(WORK)]));
    expect(designerTickets(issues)).toHaveLength(1);
    const work = [...issues.values()].find((i) => i.title === `${WORK} (follow-up from #87)`)!;
    expect(blockers.get(work.number)).toEqual([270]);
    const note = issues.get(270)!.comments.join('\n');
    expect(note).toContain('listed the same follow-up');
    expect(note).not.toContain('suggested a Design Brief first');
    expect(note.startsWith(duplicateMark(origin, 0, true))).toBe(true);
  });

  test('a brief: no item with a twin gets no Brief note', async () => {
    const { gh, issues } = github(seed([{ number: 271, title: `${WORK} (follow-up from #86)`, parent: 66 }]));
    await quiet(() => openItems(gh, origin, [item(WORK, { brief: false })]));
    expect(issues.get(271)!.comments.join('\n')).not.toContain('suggested a Design Brief first');
  });
});

test.describe('one marker builder (#475)', () => {
  test('duplicateMark is the follow-up marker with "duplicate", for a work or a Designer ticket', () => {
    expect(duplicateMark(origin, 2)).toBe(followUpMark(origin, 2).replace('-->', 'duplicate -->'));
    expect(duplicateMark(origin, 2, true)).toBe(followUpMark(origin, 2, true).replace('-->', 'duplicate -->'));
  });

  test('duplicateComment adds the Brief note only when asked', () => {
    const f = item(WORK);
    expect(duplicateComment(f, origin, 'm')).not.toContain('Design Brief first');
    expect(duplicateComment(f, origin, 'm', true)).toContain('Design Brief first');
  });

  test('briefWorkKey names the work ticket a Designer ticket blocks', () => {
    expect(briefWorkKey('item-3-brief')).toBe('item-3');
    expect(briefWorkKey('item-3')).toBeNull();
  });
});
