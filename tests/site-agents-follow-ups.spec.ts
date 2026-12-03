import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { NEEDS_HUMAN, NEEDS_INFO, PROJECT_MANAGER, READY, parentDone } from '../.github/agents/engine';
import { TOP_LINE } from '../.github/agents/audience';
import {
  MAX_NEW_TICKETS,
  addedLines,
  followUpsSection,
  newTicketCount,
  nextTicketField,
  parseFollowUps,
  planFollowUps,
  registerRefs,
  reviewSection,
  settledDecisions,
  type Origin,
} from '../.github/agents/follow-ups';
import { checkFollowUps, flagBriefFollowUps, openFollowUps, reviewFollowUps, type Client } from '../.github/agents/follow-ups-github';

// #230: work an agent finds but doesn't do becomes a sub-ticket an agent can
// pick up, never a note that gets lost. #85's pull request #208 left a
// "Status unclear" row, four rows still naming #65 as #65 closed, and a "For
// the next ticket" line; they were found only because the Project Manager
// asked in a chat.

const src = (f: string) => readFileSync(f, 'utf8');
const line = (o: Record<string, string>) =>
  `- ${Object.entries(o)
    .map(([k, v]) => `${k}: ${v}`)
    .join(' | ')}`;
const copyLive = { role: 'developer', brief: 'no', kind: 'copy-live', what: 'Buttons at live size', where: '/what-we-do/', source: 'register row "Most buttons are 16px text"' };
const prBody = (followUps: string, handoff = '**Landed:** x.\n\n**Settled during work:** None.\n\n**Gotchas:** None.\n\n**For the next ticket:** None.') =>
  `Ticket: #85\n\nWhat changed.\n\n## Register\n\nNone.\n\n## Follow-ups\n\n${followUps}\n\n## Handoff\n\n${handoff}\n`;

test.describe('the Follow-ups section', () => {
  test('"None" is an empty list; a missing or empty section is a problem', () => {
    expect(parseFollowUps(prBody('None'))).toEqual({ ok: true, items: [] });
    expect(parseFollowUps(prBody('None.'))).toEqual({ ok: true, items: [] });
    expect(parseFollowUps(prBody('**None**'))).toEqual({ ok: true, items: [] });
    expect(parseFollowUps('Ticket: #85\n\n## Handoff\n\nx')).toEqual({ ok: false, problems: ['no `## Follow-ups` section'] });
    expect(parseFollowUps(prBody(''))).toMatchObject({ ok: false, problems: [expect.stringContaining('is empty')] });
  });

  test('each bullet reads as role, brief, kind, what, where, source and an optional existing ticket', () => {
    const r = parseFollowUps(prBody([line(copyLive), line({ ...copyLive, role: 'content-writer', brief: 'yes', kind: 'decide', existing: '#227' })].join('\n')));
    expect(r).toEqual({
      ok: true,
      items: [
        { role: 'developer', brief: false, kind: 'copy-live', what: 'Buttons at live size', where: '/what-we-do/', source: 'register row "Most buttons are 16px text"', existing: null },
        { role: 'content-writer', brief: true, kind: 'decide', what: 'Buttons at live size', where: '/what-we-do/', source: 'register row "Most buttons are 16px text"', existing: 227 },
      ],
    });
  });

  test('a line that does not read is named, never guessed', () => {
    const problems = (s: string) => {
      const r = parseFollowUps(prBody(s));
      return r.ok ? [] : r.problems;
    };
    expect(problems('Buttons are smaller than live; someone should ticket it.')).toEqual([expect.stringContaining("isn't a bullet")]);
    expect(problems(line({ ...copyLive, role: 'coordinator' }))).toEqual([expect.stringContaining('role "coordinator"')]);
    expect(problems(line({ ...copyLive, kind: 'maybe' }))).toEqual([expect.stringContaining('kind "maybe"')]);
    expect(problems(line({ ...copyLive, brief: 'perhaps' }))).toEqual([expect.stringContaining('brief "perhaps"')]);
    expect(problems(line({ role: 'developer', brief: 'no', kind: 'copy-live', what: 'x', where: 'y' }))).toEqual([expect.stringContaining('missing source')]);
    expect(problems(line({ ...copyLive, existing: '227' }))).toEqual([expect.stringContaining('existing "227"')]);
    expect(problems(line({ ...copyLive, role: 'designer', brief: 'yes' }))).toEqual([expect.stringContaining('brief must be no')]);
    expect(problems(line({ ...copyLive, colour: 'red' }))).toEqual([expect.stringContaining('unknown field "colour"')]);
  });

  test('the section ends at the next heading, and a Brief uses ### headings', () => {
    expect(followUpsSection(prBody('None'))?.trim()).toBe('None');
    const brief = `### Interactions\n\nNone\n\n### Follow-ups\n\n${line(copyLive)}\n\n### Something else\n\nx`;
    expect(parseFollowUps(brief, 3)).toMatchObject({ ok: true, items: [{ what: 'Buttons at live size' }] });
    expect(parseFollowUps(brief, 2)).toMatchObject({ ok: false });
  });

  test('the cap: at most 5 new tickets, a brief: yes item counts two, an existing one none', () => {
    expect(MAX_NEW_TICKETS).toBe(5);
    const items = (n: number, extra: Record<string, string> = {}) => Array.from({ length: n }, (_, i) => line({ ...copyLive, what: `Item ${i}`, ...extra })).join('\n');
    expect(checkFollowUps(prBody(items(5)), 2)).toMatchObject({ ok: true });
    expect(checkFollowUps(prBody(items(6)), 2)).toMatchObject({ ok: false, why: 'cap' });
    expect(checkFollowUps(prBody(items(3, { brief: 'yes' })), 2)).toMatchObject({ ok: false, why: 'cap' });
    expect(checkFollowUps(prBody(items(9, { existing: '#227' })), 2)).toMatchObject({ ok: true });
    const parsed = parseFollowUps(prBody(`${items(2, { brief: 'yes' })}\n${items(1, { existing: '#227' })}`));
    expect(parsed.ok && newTicketCount(parsed.items)).toBe(4);
  });
});

test.describe('every Role is asked for it', () => {
  test('the Developer, Content Writer and SEO Specialist put `## Follow-ups` before `## Handoff`', () => {
    for (const f of ['run-developer.md', 'run-content-writer.md', 'run-seo-specialist.md']) {
      const text = src(`.github/agents/${f}`);
      expect(text, f).toContain('**Follow-ups become tickets** (#230).');
      expect(text, f).toContain('`- role: <developer|content-writer|seo-specialist|designer> | brief: yes|no | kind: copy-live|decide | what:');
      const bullet = text.indexOf('   - `## Follow-ups`:');
      expect(bullet, f).toBeGreaterThan(0);
      expect(bullet, f).toBeLessThan(text.indexOf('   - `## Handoff` **last**'));
    }
  });

  test('the Designer puts `### Follow-ups` in its Brief; the Coordinator counts follow-ups', () => {
    const designer = src('.github/agents/run-designer.md');
    expect(designer).toContain('must have these five sections');
    expect(designer).toContain('`### Follow-ups` (#230)');
    expect(src('.github/agents/run-coordinator.md')).toContain('**Follow-ups count** (#230).');
  });

  test('the Reviewer sends back unticketed found work, from a flagged section review-context writes', () => {
    const reviewer = src('.github/agents/run-reviewer.md');
    expect(reviewer).toContain('**follow-ups become tickets** (#230)');
    expect(reviewer).toContain('is a `blocking` finding (rule `#230`) unless the list carries a matching item');
    const context = src('.github/agents/review-context.ts');
    expect(context).toContain("import { reviewFollowUps } from './follow-ups-github.ts';");
    expect(context).toMatch(/agentPr \? \[await reviewFollowUps\(/);
  });

  test('handoff.md, AGENTS.md and GLOSSARY.md carry the rule, local windows included', () => {
    expect(src('docs/agents/handoff.md')).toContain('**Local windows and Deciding chats follow the same rule by hand:**');
    expect(src('AGENTS.md')).toContain('**Follow-ups** (#230)');
    expect(src('GLOSSARY.md')).toContain('**Follow-up**:');
  });
});

// ---------------------------------------------------------------------------
// An in-memory GitHub, enough for follow-ups-github.ts.

interface FakeIssue {
  id: number;
  number: number;
  title: string;
  state: 'open' | 'closed';
  user: { login: string } | null;
  labels: { name: string }[];
  body: string | null;
}

function fakeGitHub(seed: { issues: Partial<FakeIssue>[]; parents?: Record<number, number>; register?: string }) {
  const issues = new Map<number, FakeIssue>();
  for (const i of seed.issues) issues.set(i.number!, { id: 1000 + i.number!, title: `#${i.number}`, state: 'open', user: { login: PROJECT_MANAGER }, labels: [], body: '', ...i } as FakeIssue);
  const parents = new Map<number, number>(Object.entries(seed.parents ?? {}).map(([k, v]) => [Number(k), v]));
  const comments = new Map<number, string[]>();
  const blockedBy = new Map<number, number[]>();
  const calls: string[] = [];
  let next = Math.max(...issues.keys()) + 1;
  const byId = (id: number) => [...issues.values()].find((i) => i.id === id)!;
  const notFound = () => Object.assign(new Error('404'), { status: 404 });

  const get = (path: string): unknown => {
    let m: RegExpMatchArray | null;
    // #272: the open-issues listing by label that findOrphan reads, pull requests left out as GitHub can't here.
    if ((m = path.match(/^\/issues\?state=open&labels=([^&]+)/))) {
      const label = decodeURIComponent(m[1]);
      return [...issues.values()].filter((i) => i.state === 'open' && i.labels.some((l) => l.name === label));
    }
    if ((m = path.match(/^\/issues\/(\d+)\/dependencies\/blocked_by/))) return (blockedBy.get(Number(m[1])) ?? []).map((n) => issues.get(n));
    if ((m = path.match(/^\/issues\/(\d+)$/))) return issues.get(Number(m[1])) ?? Promise.reject(notFound());
    if ((m = path.match(/^\/issues\/(\d+)\/parent$/))) {
      const p = parents.get(Number(m[1]));
      return p ? issues.get(p) : Promise.reject(notFound());
    }
    if ((m = path.match(/^\/issues\/(\d+)\/sub_issues/))) return [...parents.entries()].filter(([, p]) => p === Number(m![1])).map(([c]) => issues.get(c));
    if ((m = path.match(/^\/issues\/(\d+)\/comments/))) return (comments.get(Number(m[1])) ?? []).map((body) => ({ body, user: { login: 'chesamel-bot[bot]' } }));
    if (path.startsWith('/contents/docs/changes-from-live.md')) return seed.register == null ? Promise.reject(notFound()) : { encoding: 'base64', content: Buffer.from(seed.register).toString('base64') };
    throw new Error(`unexpected GET ${path}`);
  };
  const gh: Client = {
    api: async <T>(path: string) => (await get(path)) as T,
    all: async <T>(path: string) => (await get(path.startsWith('/issues?') ? path : path.replace(/\?.*$/, ''))) as T[],
    post: async <T>(path: string, body: any, method = 'POST') => {
      calls.push(`${method} ${path}${body?.labels ? ` ${body.labels.join(',')}` : ''}`);
      let m: RegExpMatchArray | null;
      if (path === '/issues') {
        const n = next++;
        const issue: FakeIssue = { id: 1000 + n, number: n, title: body.title, body: body.body, state: 'open', user: { login: 'chesamel-bot[bot]' }, labels: body.labels.map((name: string) => ({ name })) };
        issues.set(n, issue);
        return issue as T;
      }
      if ((m = path.match(/^\/issues\/(\d+)\/sub_issues$/))) parents.set(byId(body.sub_issue_id).number, Number(m[1]));
      else if ((m = path.match(/^\/issues\/(\d+)\/dependencies\/blocked_by$/))) blockedBy.set(Number(m[1]), [...(blockedBy.get(Number(m[1])) ?? []), byId(body.issue_id).number]);
      else if ((m = path.match(/^\/issues\/(\d+)\/comments$/))) comments.set(Number(m[1]), [...(comments.get(Number(m[1])) ?? []), body.body]);
      else if ((m = path.match(/^\/issues\/(\d+)\/labels$/))) {
        const i = issues.get(Number(m[1]))!;
        for (const name of body.labels) if (!i.labels.some((l) => l.name === name)) i.labels.push({ name });
      } else throw new Error(`unexpected ${method} ${path}`);
      return undefined as T;
    },
  };
  const labelsOf = (n: number) => issues.get(n)!.labels.map((l) => l.name);
  const childrenOf = (n: number) => [...parents.entries()].filter(([, p]) => p === n).map(([c]) => issues.get(c)!);
  return { gh, issues, parents, comments, blockedBy, calls, labelsOf, childrenOf };
}

const parentBody = '## Parent\n\n#1.\n\n## What to build\n\nThemes.\n\n## Settled decisions\n\n- **R1 to R5 (ADR-0008)** as on #65.\n- Copy wording word for word.\n\n## Live measurements\n\nNone needed.\n';
const origin: Origin = { kind: 'pr', ticket: 85, pr: 208, url: 'https://github.com/o/r/pull/208' };

test.describe('after merge, follow-ups become sub-issues', () => {
  test('a copy-live follow-up opens under the same parent with its role, the Settled decisions and its source, and starts by itself', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    const opened = await openFollowUps(g.gh, origin, prBody(line(copyLive)), 2);
    expect(opened).toHaveLength(1);
    const n = opened![0];
    const issue = g.issues.get(n)!;
    expect(issue.title).toBe('Buttons at live size (follow-up from #85)');
    expect(g.parents.get(n)).toBe(65);
    expect(g.labelsOf(n)).toEqual(['role:developer', READY]);
    expect(issue.body).toContain('## Settled decisions');
    expect(issue.body).toContain('- **R1 to R5 (ADR-0008)** as on #65.');
    expect(issue.body).toContain('> Source: register row "Most buttons are 16px text"');
    for (const h of ['## Parent', '## What to build', '## Live measurements', '## Approved deviations from live', '## Acceptance criteria', '## Out of scope']) expect(issue.body).toContain(h);
    // `ready-for-agent` is added last, after the sub-issue link.
    expect(g.calls.indexOf(`POST /issues/${n}/labels ${READY}`)).toBeGreaterThan(g.calls.indexOf('POST /issues/65/sub_issues'));
    expect(g.comments.get(85)!.at(-1)).toContain(`#${n} \`role:developer\``);
  });

  test('a decide follow-up asks the Project Manager, so their answer alone starts it', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    const [n] = (await openFollowUps(g.gh, origin, prBody(line({ ...copyLive, kind: 'decide', what: 'A new hover colour' })), 2))!;
    expect(g.labelsOf(n)).toEqual(['role:developer', NEEDS_INFO, READY]);
    const question = g.comments.get(n)![0];
    expect(question.split('\n')[0]).toBe(TOP_LINE['project-manager']);
    expect(question).toContain(`@${PROJECT_MANAGER}, a follow-up from #85`);
    expect(g.issues.get(n)!.body).toContain('**Kind: decide** (#230)');
  });

  test('brief: yes puts a Designer ticket in front that blocks it', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    const [designer, work] = (await openFollowUps(g.gh, origin, prBody(line({ ...copyLive, brief: 'yes' })), 2))!;
    expect(g.labelsOf(designer)).toEqual(['role:designer', READY]);
    expect(g.labelsOf(work)).toEqual(['role:developer', READY]);
    expect(g.parents.get(designer)).toBe(65);
    expect(g.blockedBy.get(work)).toEqual([designer]);
    expect(g.issues.get(work)!.body).toContain(`#${designer} measures live first and blocks this ticket`);
    expect(g.issues.get(designer)!.title).toBe('Design Brief: Buttons at live size (follow-up from #85)');
  });

  test('existing: #n comments on that ticket instead of opening one', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }, { number: 227 }], parents: { 85: 65 } });
    expect(await openFollowUps(g.gh, origin, prBody(line({ ...copyLive, existing: '#227' })), 2)).toEqual([]);
    expect(g.issues.size).toBe(3);
    expect(g.comments.get(227)![0]).toContain('A follow-up from #85 (pull request #208');
  });

  test('a ticket with no parent takes its follow-ups as its own sub-issues; a Change Request parent is quoted with its Requester', async () => {
    const lone = fakeGitHub({ issues: [{ number: 85, body: parentBody }] });
    const [n] = (await openFollowUps(lone.gh, origin, prBody(line(copyLive)), 2))!;
    expect(lone.parents.get(n)).toBe(85);
    expect(lone.issues.get(n)!.body).toContain('#85, which has no parent of its own.');

    const cr = fakeGitHub({ issues: [{ number: 300, body: 'Make the buttons bigger please.', labels: [{ name: 'change-request' }] }, { number: 301 }], parents: { 301: 300 } });
    const [m] = (await openFollowUps(cr.gh, { ...origin, ticket: 301 }, prBody(line(copyLive)), 2))!;
    expect(cr.issues.get(m)!.body).toContain(`Requester: ${PROJECT_MANAGER}`);
    expect(cr.issues.get(m)!.body).toContain('> Make the buttons bigger please.');
  });

  test('a re-run of the after-merge job opens nothing twice', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    const body = prBody([line(copyLive), line({ ...copyLive, what: 'Date line', brief: 'yes' })].join('\n'));
    const first = await openFollowUps(g.gh, origin, body, 2);
    const second = await openFollowUps(g.gh, origin, body, 2);
    expect(second).toEqual(first);
    expect(g.issues.size).toBe(2 + 3);
    expect(g.comments.get(85)).toHaveLength(1);
  });

  test('more than 5 new tickets opens none and adds needs-human to the ticket with the list', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    const six = Array.from({ length: 6 }, (_, i) => line({ ...copyLive, what: `Item ${i}` })).join('\n');
    expect(await openFollowUps(g.gh, origin, prBody(six), 2)).toBeNull();
    expect(g.issues.size).toBe(2);
    expect(g.labelsOf(85)).toContain(NEEDS_HUMAN);
    expect(g.comments.get(85)![0]).toContain('would open more than 5 tickets, so none were opened');
    expect(g.comments.get(85)![0]).toContain('Item 5');
  });

  test('a missing section counts as none: the merge finishes normally (PM, 3 Dec 2026)', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    expect(await openFollowUps(g.gh, origin, 'Ticket: #85\n\n## Handoff\n\nx', 2)).toEqual([]);
    expect(g.labelsOf(85)).not.toContain(NEEDS_HUMAN);
    expect(g.issues.size).toBe(2);
  });

  test('a section that is there but broken opens none and stops the ticket loudly', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    expect(await openFollowUps(g.gh, origin, prBody('not a bullet'), 2)).toBeNull();
    expect(g.labelsOf(85)).toContain(NEEDS_HUMAN);
    expect(g.comments.get(85)![0]).toContain("couldn't be read");
  });

  test("a Brief's broken or over-cap list goes on a needs-human sub-issue of the parent, and the Brief isn't held up (PM, 3 Dec 2026)", async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 84 }], parents: { 84: 65 } });
    const brief: Origin = { kind: 'brief', ticket: 84, runId: '1', url: 'https://github.com/o/r/actions/runs/1' };
    const flagged = await flagBriefFollowUps(g.gh, brief, 'invalid', ['- line 1 isn\'t a bullet']);
    expect(g.labelsOf(flagged)).toContain(NEEDS_HUMAN);
    expect(g.childrenOf(65).map((c) => c.number)).toContain(flagged);
    expect(g.labelsOf(84)).not.toContain(NEEDS_HUMAN);
    // A re-run finds it and opens nothing twice.
    expect(await flagBriefFollowUps(g.gh, brief, 'invalid', ['- again'])).toBe(flagged);
    expect(g.childrenOf(65).filter((c) => c.number === flagged)).toHaveLength(1);
  });

  test('a parent with an open follow-up does not close', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    await openFollowUps(g.gh, origin, prBody(line(copyLive)), 2);
    g.issues.get(85)!.state = 'closed'; // after-merge closes the ticket next
    expect(parentDone(g.childrenOf(65).map((c) => ({ open: c.state === 'open' })))).toBe(false);
    // Without the follow-up, the same merge would close the parent.
    const none = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    await openFollowUps(none.gh, origin, prBody('None'), 2);
    none.issues.get(85)!.state = 'closed';
    expect(parentDone(none.childrenOf(65).map((c) => ({ open: c.state === 'open' })))).toBe(true);
  });

  test('after-merge.ts opens follow-ups before the handoff and the parent-close check, and keeps the ticket open when they fail', () => {
    const s = src('.github/agents/after-merge.ts');
    const open = s.indexOf('await openFollowUps(');
    expect(open).toBeGreaterThan(0);
    expect(open).toBeLessThan(s.indexOf('extractHandoff(pr.body)'));
    expect(open).toBeLessThan(s.indexOf("state: 'closed'"));
    expect(s.indexOf('if (!followUps) return')).toBeLessThan(s.indexOf("state: 'closed'"));
  });

  test("designer-apply.ts checks the Brief's list with the answer and opens it before posting the Brief", () => {
    const s = src('.github/agents/designer-apply.ts');
    const check = s.indexOf('checkFollowUps(brief, 3)');
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(s.indexOf('await pushShots(files)'));
    expect(s).toContain('flagBriefFollowUps(');
    expect(s.indexOf('flagBriefFollowUps(', s.indexOf('await pushShots(files)'))).toBeLessThan(s.indexOf('briefComment({'));
    const open = s.indexOf('await openItems(');
    expect(open).toBeGreaterThan(s.indexOf('await pushShots(files)'));
    expect(open).toBeLessThan(s.indexOf('briefComment({'));
    expect(open).toBeLessThan(s.indexOf('await closeParent()'));
  });
});

test.describe('the Reviewer sees unticketed found work (fixture: #85 pull request #208)', () => {
  const register = [
    '| What | Where | Why | Source | Status |',
    '| --- | --- | --- | --- | --- |',
    '| Most buttons are 16px text | everywhere | sizes | #85 | Status unclear: for the Project Manager to ticket |',
    '| A black logo placeholder | /a-post/ | placeholder | #22 | Back to live: #65 (R1) |',
    '| Phone order | header | order | #30 | Back to live: #70 (R1) |',
    '| A grey | footer | colour | #31 | To change: #50 |',
    '- **Back to live: #n:** a difference ticket #n removes.',
  ].join('\n');
  const diff = [
    'diff --git a/docs/changes-from-live.md b/docs/changes-from-live.md',
    '--- a/docs/changes-from-live.md',
    '+++ b/docs/changes-from-live.md',
    '@@ -1,1 +1,2 @@',
    '+| Most buttons are 16px text | everywhere | sizes | #85 | Status unclear: for the Project Manager to ticket |',
    'diff --git a/src/a.ts b/src/a.ts',
    '+const unclear = "Status unclear";',
  ].join('\n');
  const body = prBody('None', '**Landed:** x.\n\n**Gotchas:** None.\n\n**For the next ticket:** #66 should check the header contrast (`measure.mjs /`).');

  test('registerRefs, addedLines and nextTicketField find the pieces', () => {
    expect(registerRefs(register).map((r) => [r.status, r.ticket])).toEqual([
      ['Back to live', 65],
      ['Back to live', 70],
      ['To change', 50],
    ]);
    expect(addedLines(diff, 'docs/changes-from-live.md')).toHaveLength(1);
    expect(nextTicketField(body)).toBe('#66 should check the header contrast (`measure.mjs /`).');
    expect(nextTicketField(prBody('None'))).toBeNull();
    expect(settledDecisions(parentBody)).toBe('- **R1 to R5 (ADR-0008)** as on #65.\n- Copy wording word for word.');
  });

  test("the section lists rows naming a closed ticket or the parent this merge closes, the added unclear row and the next-ticket item", async () => {
    const g = fakeGitHub({
      issues: [{ number: 65 }, { number: 85 }, { number: 70, state: 'closed' }, { number: 50 }],
      parents: { 85: 65 },
      register,
    });
    const section = await reviewFollowUps(g.gh, { body, sha: 'abc', ticket: 85, diff });
    expect(section).toContain('### Follow-ups and found work (#230)');
    expect(section).toContain('The `## Follow-ups` section says "None".');
    expect(section).toContain("Back to live: #65 (the ticket's parent, which closes with this merge)");
    expect(section).toContain('Back to live: #70 (closed)');
    expect(section).not.toContain('To change: #50');
    expect(section).toContain('**Register rows this pull request adds or changes with "Status unclear":**');
    expect(section).toContain('#66 should check the header contrast');
  });

  test('a missing list, an over-cap list and a closed existing ticket are flagged', async () => {
    expect(reviewSection({ body: 'Ticket: #85\n\n## Handoff\n\nx', staleRows: [], unclearRows: [], badExisting: [] })).toContain("doesn't parse");
    const seven = Array.from({ length: 6 }, (_, i) => line({ ...copyLive, what: `Item ${i}` })).join('\n');
    expect(reviewSection({ body: prBody(seven), staleRows: [], unclearRows: [], badExisting: [] })).toContain('**Over the cap:**');
    const g = fakeGitHub({ issues: [{ number: 85 }, { number: 9, state: 'closed' }], register: '' });
    expect(await reviewFollowUps(g.gh, { body: prBody(line({ ...copyLive, existing: '#9' })), sha: 'abc', ticket: 85, diff: '' })).toContain('- #9: closed');
  });

  test('a lookup that fails is named in the section, never a crash', async () => {
    const g = fakeGitHub({ issues: [{ number: 85 }], register: '' });
    g.gh.api = async () => {
      throw Object.assign(new Error('boom'), { status: 500 });
    };
    expect(await reviewFollowUps(g.gh, { body: prBody('None'), sha: 'abc', ticket: 85, diff: '' })).toContain("couldn't be read at the head: boom");
  });
});

test('planFollowUps opens Designer tickets before the tickets they block', () => {
  const parsed = parseFollowUps(prBody([line({ ...copyLive, brief: 'yes', kind: 'decide' }), line(copyLive)].join('\n')));
  if (!parsed.ok) throw new Error('fixture');
  const plan = planFollowUps(parsed.items, origin, { number: 65, body: parentBody, author: PROJECT_MANAGER, changeRequest: false, isTicket: false });
  expect(plan.tickets.map((t) => [t.key, t.labels, t.blockedBy])).toEqual([
    ['item-1-brief', ['role:designer', NEEDS_INFO], []],
    // A decide item with a Brief asks once, on the Designer ticket (PM, 3 Dec 2026).
    ['item-1', ['role:developer'], ['item-1-brief']],
    ['item-2', ['role:developer'], []],
  ]);
  expect(plan.tickets[0].question).toContain('this ticket is the Design Brief for');
  expect(plan.tickets[1].question).toBeNull();
  expect(plan.tickets[1].body({ 'item-1-brief': 300 })).toContain('answers once, on the Design Brief ticket #300');
});

test.describe('#272: the fake GitHub lists open issues, so the orphan search runs here too', () => {
  test('a follow-up an earlier run opened but never linked is found by its marker and linked, not opened again', async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 85 }], parents: { 85: 65 } });
    const body = prBody(line(copyLive));
    const [n] = (await openFollowUps(g.gh, origin, body, 2))!;
    g.parents.delete(n); // as if its sub-issue link had failed
    expect(await openFollowUps(g.gh, origin, body, 2)).toEqual([n]);
    expect(g.issues.size).toBe(3);
    expect(g.parents.get(n)).toBe(65);
    expect(g.calls.filter((c) => c.startsWith('POST /issues ') || c === 'POST /issues')).toHaveLength(1);
  });

  test("a Brief's flagged issue whose link failed is found among the open needs-human issues", async () => {
    const g = fakeGitHub({ issues: [{ number: 65, body: parentBody }, { number: 84 }], parents: { 84: 65 } });
    const brief: Origin = { kind: 'brief', ticket: 84, runId: '1', url: 'https://github.com/o/r/actions/runs/1' };
    const flagged = await flagBriefFollowUps(g.gh, brief, 'invalid', ['- x']);
    g.parents.delete(flagged);
    expect(await flagBriefFollowUps(g.gh, { ...brief, runId: '2' }, 'invalid', ['- x'])).toBe(flagged);
    expect(g.issues.size).toBe(3);
    expect(g.parents.get(flagged)).toBe(65);
  });
});
