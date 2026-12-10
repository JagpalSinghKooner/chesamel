import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { alsoTicketsOf, ticketOf } from '../.github/agents/engine';
import { closeAlsoTickets } from '../.github/agents/also-close';
import type { Client } from '../.github/agents/parent-close';

// #1029: #1003 named #964 on its `Ticket:` line and #965 on an `Also:` line.
// The after-merge closed #964 but left #965 open: nothing read an `Also:` line
// (after-merge.ts closed `ticketOf()`'s one ticket only). Now every ticket an
// `Also:` line beside the `Ticket:` line names closes with it, with the same
// handoff, and its split parent by closeSplitParent().

const src = (f: string) => readFileSync(f, 'utf8');

// The shape of #1003's body as the ticket describes it: #964 on the Ticket:
// line, #965 on an Also: line. Unverified: the run can't read #1003 itself
// (its context file is the only source), so the line's exact wording is a guess;
// the tests below cover each wording a body has used for such a line.
const BODY_1003 = `## For the Project Manager

Two Slack request changes in one pull request.

Ticket: #964
Also: #965

What changed and why.

## Follow-ups

None

## Handoff

**Landed:** both.
**Settled during work:** none.
**Gotchas:** none.
**For the next ticket:** none.
`;

test.describe('alsoTicketsOf', () => {
  test("#1003's body: #964 is the ticket, #965 is also named", () => {
    expect(ticketOf(BODY_1003, '964-slack-overlaps')).toBe(964);
    expect(alsoTicketsOf(BODY_1003)).toEqual([965]);
  });

  test('every wording of the line: several tickets, bold, a label, a title after the number', () => {
    const at = (line: string) => alsoTicketsOf(`Ticket: #10\n${line}\n\n## Handoff\n\nx`);
    expect(at('Also: #11, #12 and #13')).toEqual([11, 12, 13]);
    expect(at('**Also:** #11')).toEqual([11]);
    expect(at('Also: #11 (urgent breakages)')).toEqual([11]);
    expect(at('Also tickets: #11 #12')).toEqual([11, 12]);
    expect(at('also: #11')).toEqual([11]);
    expect(at('Also: #11\nAlso: #12')).toEqual([11, 12]);
  });

  test('the Ticket: line itself, a repeat and a number twice count once, never the ticket', () => {
    expect(alsoTicketsOf('Ticket: #10\nAlso: #10, #11, #11')).toEqual([11]);
  });

  test("an Also: under another heading (the handoff's prose, a follow-up) is never read", () => {
    const body = `Ticket: #10\n\nWhat changed.\n\n## Follow-ups\n\nAlso: #20 is left\n\n## Handoff\n\nAlso: #21 needs it\n`;
    expect(alsoTicketsOf(body)).toEqual([]);
  });

  test('a line that only starts with the word, or no Ticket: line, names nothing', () => {
    expect(alsoTicketsOf('Ticket: #10\nAlso see #11 for the history')).toEqual([]);
    expect(alsoTicketsOf('Also: #11\n\n## Handoff\n\nx')).toEqual([]);
    expect(alsoTicketsOf(null)).toEqual([]);
  });
});

// ---------------------------------------------------------------- closing

type Call = { method: string; path: string; body: unknown };
function memory(routes: Record<string, unknown>): { gh: Client; calls: Call[] } {
  const calls: Call[] = [];
  const get = async (path: string) => {
    calls.push({ method: 'GET', path, body: null });
    if (!(path in routes)) throw Object.assign(new Error(`404 ${path}`), { status: 404 });
    return routes[path];
  };
  const gh: Client = {
    api: async <T>(path: string) => (await get(path)) as T,
    all: async <T>(path: string) => (await get(path)) as T[],
    post: async <T>(path: string, body: unknown, method = 'POST') => {
      calls.push({ method, path, body });
      return {} as T;
    },
  };
  return { gh, calls };
}
const quiet = () => {};
const writes = (calls: Call[]) => calls.filter((c) => c.method !== 'GET');
// #1174: an Also: number closes only when it is an open Role ticket under the
// merged ticket's (#964's) parent, so the stand-in GitHub gives both a parent.
const opts = { ticket: 964, pr: 1003, prUrl: 'https://github.com/o/r/pull/1003', handoff: 'The handoff.' };
const parents = { '/issues/964/parent': { number: 900 }, '/issues/965/parent': { number: 900 } };

test.describe('closeAlsoTickets', () => {
  test('#965 gets the handoff, loses in-progress and closes; the ones it unblocks get the handoff', async () => {
    const { gh, calls } = memory({
      ...parents,
      '/issues/965': { number: 965, title: 'Urgent breakages', state: 'open', labels: [{ name: 'in-progress' }, { name: 'role:developer' }] },
      '/issues/965/comments': [],
      '/issues/965/dependencies/blocking': [{ number: 970, state: 'open' }, { number: 971, state: 'closed' }],
      '/issues/970/comments': [],
    });
    expect(await closeAlsoTickets(gh, [965], opts, quiet)).toEqual([965]);
    const w = writes(calls);
    const comments = w.filter((c) => c.method === 'POST' && c.path.endsWith('/comments'));
    expect(comments.map((c) => c.path)).toEqual(['/issues/965/comments', '/issues/970/comments']);
    for (const c of comments) {
      const body = (c.body as { body: string }).body;
      expect(body).toContain('<!-- handoff: #965 via pull request #1003 -->');
      expect(body).toContain('## Handoff from #965: Urgent breakages');
      expect(body).toContain('The handoff.');
    }
    expect(w).toContainEqual({ method: 'DELETE', path: '/issues/965/labels/in-progress', body: undefined });
    expect(w.at(-1)).toEqual({ method: 'PATCH', path: '/issues/965', body: { state: 'closed', state_reason: 'completed' } });
  });

  test('a re-run posts no second handoff, and an already closed ticket is refused, not counted as closed (#1174)', async () => {
    const refused: number[] = [];
    const closedRoutes = {
      ...parents,
      '/issues/965': { number: 965, title: 'Urgent breakages', state: 'closed', labels: [{ name: 'role:developer' }] },
      '/issues/965/comments': [{ body: '<!-- handoff: #965 via pull request #1003 -->\nold' }],
      '/issues/965/dependencies/blocking': [],
    };
    const closed = memory(closedRoutes);
    expect(await closeAlsoTickets(closed.gh, [965], { ...opts, refuse: (n) => refused.push(n) }, quiet)).toEqual([]);
    expect(refused).toEqual([965]);
    expect(writes(closed.calls)).toEqual([]);

    // Still open on the re-run: its handoff is already there, so only the close is written.
    const open = memory({ ...closedRoutes, '/issues/965': { ...closedRoutes['/issues/965'], state: 'open' } });
    expect(await closeAlsoTickets(open.gh, [965], opts, quiet)).toEqual([965]);
    expect(writes(open.calls)).toEqual([{ method: 'PATCH', path: '/issues/965', body: { state: 'closed', state_reason: 'completed' } }]);
  });

  test('a pull request or a missing issue named on the line is left alone', async () => {
    const { gh, calls } = memory({ '/issues/966': { number: 966, title: 'A pull request', state: 'open', pull_request: {} } });
    expect(await closeAlsoTickets(gh, [966, 967], opts, quiet)).toEqual([]);
    expect(writes(calls)).toEqual([]);
  });
});

test.describe('after-merge.ts', () => {
  test("closes every Also: ticket after the Ticket: one, then each one's split parent, firing request-done once per parent", () => {
    const s = src('.github/agents/after-merge.ts');
    expect(s).toMatch(/alsoTicketsOf\(pr\.body\)/);
    expect(s).toMatch(/closeAlsoTickets\(/);
    // The parent checks run after every named ticket is closed, so siblings close their parent once.
    expect(s.indexOf('closeAlsoTickets(')).toBeLessThan(s.indexOf('closeParentOf(n)'));
    expect(s).toMatch(/for \(const n of \[ticket, \.\.\.also\]\) await closeParentOf\(n\)/);
    expect(s).toMatch(/closeSplitParent\(\{ api, post, all \}, ticket\);\s*if \(parent\) await dispatch\(requestDone\(parent, ticket\)\)/);
  });

  test('the follow-ups or a missing handoff that keep the ticket open keep the Also: tickets open too', () => {
    const s = src('.github/agents/after-merge.ts');
    expect(s.indexOf('if (!followUps) return')).toBeLessThan(s.indexOf('closeAlsoTickets('));
    expect(s.indexOf('if (!handoff)')).toBeLessThan(s.indexOf('closeAlsoTickets('));
  });
});
