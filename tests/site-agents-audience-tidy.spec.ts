import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { decideAudience, hasRequester } from '../.github/agents/audience';

// #249: tidy-ups from #176. The Coordinator's `ask` on the Change Request
// itself may go to its Requester (the Project Manager's answer of 3 Dec 2026),
// the run rules say "a ticket whose parent issue is a Change Request", and
// AGENTS.md names the audience files.

const src = (f: string) => readFileSync(f, 'utf8');
const plain = 'Which picture should lead the page: the team photo or the office photo?';

test('the Change Request itself has a Requester: its own change-request label counts as well as its parent', () => {
  expect(hasRequester(null, ['change-request'])).toBe(true);
  expect(hasRequester(null, ['kind: request', 'change-request'])).toBe(true);
  expect(hasRequester(['change-request'], [])).toBe(true);
  expect(hasRequester(['change-request'])).toBe(true);
  expect(hasRequester(null, ['kind: request'])).toBe(false);
  expect(hasRequester(['role:developer'], ['role:coordinator'])).toBe(false);
  expect(hasRequester(null)).toBe(false);
  // So a plain Requester question on the request goes to the Requester, and a
  // technical one still goes to the Project Manager.
  expect(decideAudience('requester', plain, hasRequester(null, ['change-request']))).toEqual({ audience: 'requester', why: null });
  expect(decideAudience('requester', 'Use public/images/team.jpg?', hasRequester(null, ['change-request'])).audience).toBe('project-manager');
  expect(decideAudience('requester', plain, hasRequester(null, []))).toMatchObject({ audience: 'project-manager', why: expect.stringContaining('Change Request') });
});

test('ticketHasRequester: the ticket\'s own label, then REST /issues/{n}/parent, with 404 as no parent', async () => {
  process.env.GITHUB_REPOSITORY ??= 'o/r';
  process.env.GITHUB_TOKEN ??= 't';
  const issues: Record<string, { labels: string[] } | 404> = {
    '/issues/148': { labels: ['change-request'] },
    '/issues/150': { labels: ['role:developer'] },
    '/issues/150/parent': { labels: ['change-request'] },
    '/issues/85': { labels: ['ready-for-agent'] },
    '/issues/85/parent': { labels: ['ready-for-agent'] },
    '/issues/39': { labels: [] },
    '/issues/39/parent': 404,
  };
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    const path = String(url).replace(/^.*\/repos\/[^/]+\/[^/]+/, '');
    asked.push(path);
    const hit = issues[path];
    if (!hit || hit === 404) return new Response('{"message":"No parent issue found"}', { status: 404, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ number: 1, labels: hit.labels.map((name) => ({ name })) }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    const { ticketHasRequester } = await import('../.github/agents/audience-github');
    expect(await ticketHasRequester(148)).toBe(true);
    expect(asked, 'the request itself needs no parent lookup').toEqual(['/issues/148']);
    expect(await ticketHasRequester(150)).toBe(true);
    expect(await ticketHasRequester(85)).toBe(false);
    expect(await ticketHasRequester(39)).toBe(false);
  } finally {
    globalThis.fetch = real;
  }
});

test('the three PR Roles\' run rules use the Change Request wording, not "its ## Parent names a Requester:"', () => {
  for (const f of ['run-developer.md', 'run-content-writer.md', 'run-seo-specialist.md']) {
    const text = src(`.github/agents/${f}`);
    expect(text, f).toContain('only on a ticket whose parent issue is a Change Request');
    expect(text, f).not.toContain('(its `## Parent` names a `Requester:`)');
  }
});

test('the Coordinator\'s run rules let an ask on the Change Request itself go to the Requester', () => {
  const text = src('.github/agents/run-coordinator.md');
  expect(text).toContain('only on a ticket whose parent issue is a Change Request, or the Change Request itself');
  expect(text).not.toContain('for now every `ask` you make goes to the Project Manager');
});

test('AGENTS.md names audience.ts, audience-github.ts and the audience field', () => {
  const text = src('AGENTS.md');
  expect(text).toContain('`.github/agents/audience.ts`');
  expect(text).toContain('`.github/agents/audience-github.ts`');
  expect(text).toMatch(/`ask` names its `audience`/);
  expect(text).toMatch(/Its `ask` also names an `audience`/);
});
