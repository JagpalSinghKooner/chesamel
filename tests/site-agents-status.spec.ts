import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  MARKER,
  awaitsApproval,
  blocked,
  body,
  checkState,
  harness,
  inFlight,
  isAgentWorkflow,
  merged,
  needsYou,
  nextBody,
  nextUp,
  pickIssue,
  sections,
  sectionsOf,
  when,
  type CheckRun,
  type ReadyTicket,
  type StatusInput,
} from '../.github/agents/status-rules.ts';
import { APPROVAL_ONLY_MARKER } from '../.github/agents/review-rules.ts';

// The status issue's body (#77). Fixture data covers each section, empty and full.

const NOW = '2026-12-02T15:00:00Z';
const run = (id: number, name: string, conclusion: string | null, summary = ''): CheckRun => ({
  id,
  name,
  status: conclusion === null ? 'in_progress' : 'completed',
  conclusion,
  output: { summary },
});
const ready = (number: number, labels: string[], openBlockers: number[] = [], author = 'chesamel-bot[bot]'): ReadyTicket => ({
  number,
  title: `Ticket ${number}`,
  open: true,
  author,
  labels: ['ready-for-agent', ...labels],
  openBlockers,
});

const EMPTY: StatusInput = { now: NOW, waiting: [], inFlight: [], ready: [], merged: [], failedRuns: [], consolidation: null };

const FULL: StatusInput = {
  now: NOW,
  waiting: [
    { number: 85, title: 'Theme parity: build', why: 'needs-info', pr: false, since: '2026-12-02T14:09:00Z' },
    { number: 190, title: 'Hiccups from @someone', why: 'approval', pr: true, since: '2026-12-02T14:15:00Z' },
    { number: 48, title: 'HubSpot forms', why: 'needs-human', pr: false, since: '2026-11-29T06:08:00Z' },
  ],
  inFlight: [
    {
      number: 92,
      title: "Our Team parity: the Founders' bios",
      pr: {
        number: 189,
        rounds: 1,
        checks: [
          run(1, 'Build and test', 'success'),
          run(2, 'URL parity on Preview', null),
          run(3, 'Cloudflare Pages', 'success'),
          run(4, 'Policy check', 'failure', `${APPROVAL_ONLY_MARKER}\nwaits`),
          run(5, 'Agent review', 'failure'),
          run(6, 'Agent review', 'success'),
        ],
      },
    },
    { number: 91, title: 'SEO parity: alt text', pr: null },
  ],
  ready: [
    ready(120, ['role:content-writer']),
    ready(90, ['role:seo-specialist']),
    ready(95, ['role:developer']),
    ready(96, ['role:developer']),
    ready(97, ['role:designer']),
    ready(98, ['role:developer']),
    ready(99, ['role:developer']),
    ready(100, ['role:coordinator']),
    ready(101, ['role:developer', 'needs-info']),
    ready(102, ['role:developer'], [], 'someone-else'),
    ready(69, ['role:developer'], [158, 65]),
    ready(14, [], [65]),
  ],
  merged: Array.from({ length: 12 }, (_, i) => ({ number: 170 + i, title: `Merged ${170 + i}`, mergedAt: `2026-12-02T${String(i).padStart(2, '0')}:30:00Z` })),
  failedRuns: [
    { name: 'Developer: build #91', url: 'https://github.com/o/r/actions/runs/2', at: '2026-12-02T10:00:00Z' },
    { name: 'Agent review', url: 'https://github.com/o/r/actions/runs/1', at: '2026-12-01T10:00:00Z' },
    { name: 'Diary', url: 'https://github.com/o/r/actions/runs/3', at: '2026-12-02T12:00:00Z' },
  ],
  consolidation: { name: 'Consolidation', url: 'https://github.com/o/r/actions/runs/9', at: '2026-12-02T13:52:00Z' },
};

test.describe('status issue body (#77)', () => {
  test('times are absolute, in UTC', () => {
    expect(when('2026-12-02T04:05:00Z')).toBe('2 Dec, 04:05 UTC');
  });

  test('every section says so when it is empty', () => {
    const text = sections(EMPTY);
    expect(text).toContain('## Needs you (0)\n\n_Nothing is waiting on you._');
    // #636: one list per lane.
    expect(text).toContain('## In flight (0 of 6)\n\n### Site lane (0 of 3)\n\n_Nothing in flight._\n\n### Harness lane (0 of 3)\n\n_Nothing in flight._');
    expect(text).toContain('## Next up\n\n_No ticket can start now._');
    expect(text).toContain('## Blocked (0)\n\n_Nothing is blocked._');
    expect(text).toContain('## Merged recently\n\n_Nothing merged yet._');
    expect(text).toContain('- No Site Agent run failed in the past 24 hours.');
    expect(text).toContain('- Consolidation has never run.');
  });

  test('sections come in the order answered in Q1', () => {
    const text = sections(FULL);
    // At a line's start, so `### Harness lane` (#636) isn't read as `## Harness`.
    const at = ['## Needs you', '## In flight', '## Next up', '## Blocked', '## Merged recently', '## Harness'].map((h) => text.search(new RegExp(`^${h}`, 'm')));
    expect(at.every((n) => n >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  test('Needs you: oldest first, each with what it waits for and since when', () => {
    expect(needsYou(FULL.waiting)).toBe(
      [
        '## Needs you (3)',
        '',
        '- #48 HubSpot forms: `needs-human`, waiting since 29 Nov, 06:08 UTC',
        '- #85 Theme parity: build: `needs-info`, waiting since 2 Dec, 14:09 UTC',
        '- #190 Hiccups from @​someone: your Approve in #web-pm (your list), waiting since 2 Dec, 14:15 UTC',
      ].join('\n'),
    );
  });

  test('In flight: the five checks, the fix round, and a ticket with no pull request yet', () => {
    expect(inFlight(FULL.inFlight)).toBe(
      [
        '## In flight (2 of 6)',
        '',
        '### Site lane (2 of 3)',
        '',
        '- #91 SEO parity: alt text: no pull request yet',
        "- #92 Our Team parity: the Founders' bios: pull request #189 · Build ✅ · URL parity ⏳ · Cloudflare ✅ · Policy ⏸ approval · Review ✅ · fix round 1 of 2",
        '',
        '### Harness lane (0 of 3)',
        '',
        '_Nothing in flight._',
      ].join('\n'),
    );
  });

  test('a check: newest run wins; missing, running, failed, neutral', () => {
    expect(checkState([], 'Build and test')).toBe('·');
    expect(checkState([run(1, 'Build and test', null)], 'Build and test')).toBe('⏳');
    expect(checkState([run(1, 'Build and test', 'success'), run(2, 'Build and test', 'failure')], 'Build and test')).toBe('❌');
    expect(checkState([run(1, 'Cloudflare Pages', 'neutral')], 'Cloudflare Pages')).toBe('➖');
    expect(checkState([run(1, 'Policy check', 'failure', 'AI attribution')], 'Policy check')).toBe('❌');
    expect(awaitsApproval([run(1, 'Policy check', 'failure', APPROVAL_ONLY_MARKER)])).toBe(true);
    expect(awaitsApproval([run(1, 'Policy check', 'success')])).toBe(false);
  });

  test("Next up: the next 5 frontier tickets in the dispatcher's order, never the Coordinator's", () => {
    const text = nextUp(FULL.ready);
    expect(text).toBe(
      [
        '## Next up',
        '',
        '1. #90 Ticket 90 (SEO Specialist)',
        '2. #95 Ticket 95 (Developer)',
        '3. #96 Ticket 96 (Developer)',
        '4. #97 Ticket 97 (Designer)',
        '5. #98 Ticket 98 (Developer)',
      ].join('\n'),
    );
    expect(text).not.toContain('#100');
    expect(text).not.toContain('#101'); // needs-info
    expect(text).not.toContain('#102'); // written by someone else
  });

  test('Blocked: each open ready-for-agent ticket with what blocks it', () => {
    expect(blocked(FULL.ready)).toBe(['## Blocked (2)', '', '- #14 Ticket 14: blocked by #65', '- #69 Ticket 69: blocked by #65, #158'].join('\n'));
  });

  test('Merged recently: the last 10, newest first', () => {
    const text = merged(FULL.merged);
    expect(text.split('\n').filter((l) => l.startsWith('- '))).toHaveLength(10);
    expect(text).toContain('## Merged recently\n\n- #181 Merged 181, merged 2 Dec, 11:30 UTC');
    expect(text).not.toContain('#170 ');
  });

  test('Harness: the newest failure in the past 24 hours, and Consolidation', () => {
    expect(harness(FULL)).toBe(
      [
        '## Harness',
        '',
        '- Last failed run in the past 24 hours: [Diary](https://github.com/o/r/actions/runs/3), 2 Dec, 12:00 UTC',
        '- Consolidation last ran [2 Dec, 13:52 UTC](https://github.com/o/r/actions/runs/9).',
      ].join('\n'),
    );
    const old = harness({ now: NOW, failedRuns: [FULL.failedRuns[1]], consolidation: { ...FULL.consolidation!, at: '2026-11-20T06:00:00Z' } });
    expect(old).toContain('No Site Agent run failed in the past 24 hours.');
    expect(old).toContain('⚠️ More than 8 days ago');
  });

  test('Harness counts Site Agent workflows only (Q117)', () => {
    for (const f of ['forwarder', 'dispatcher', 'role-developer', 'role-coordinator', 'review', 'diary', 'diary-relay', 'consolidation', 'status']) {
      expect(isAgentWorkflow(`.github/workflows/${f}.yml`)).toBe(true);
    }
    for (const f of ['ci', 'policy']) expect(isAgentWorkflow(`.github/workflows/${f}.yml`)).toBe(false);
  });

  test('"Last updated" sits at the top, above the marker', () => {
    const text = body(sections(FULL), NOW);
    expect(text.startsWith('_Last updated 2 Dec, 15:00 UTC.')).toBe(true);
    expect(text.indexOf(MARKER)).toBeGreaterThan(0);
    expect(sectionsOf(text)).toBe(sections(FULL));
  });

  test('a re-run with nothing changed makes no edit, even later (Q116)', () => {
    const first = nextBody(null, FULL)!;
    expect(first).toContain('## Needs you (3)');
    expect(nextBody(first, { ...FULL, now: '2026-12-02T15:20:00Z' })).toBeNull();
    const changed = nextBody(first, { ...FULL, now: '2026-12-02T15:20:00Z', waiting: [] })!;
    expect(changed).toContain('_Last updated 2 Dec, 15:20 UTC.');
    expect(nextBody('A body someone else wrote', FULL)).not.toBeNull();
  });

  test("the status issue is chesamel-bot's oldest open one, by either login form", () => {
    expect(pickIssue([{ number: 199, author: 'chesamel-bot' }, { number: 196, author: 'chesamel-bot' }])?.number).toBe(196);
    expect(pickIssue([{ number: 5, author: 'someone' }, { number: 9, author: 'chesamel-bot[bot]' }])?.number).toBe(9);
    expect(pickIssue([{ number: 5, author: 'someone' }])).toBeNull();
  });

  test('the body mentions no one and carries no other HTML comment (decision 10)', () => {
    const text = body(sections(FULL), NOW);
    expect(text).not.toMatch(/@\w/);
    expect(text.split('<!--')).toHaveLength(2);
  });
});

test.describe('status.yml (#77)', () => {
  const yml = readFileSync('.github/workflows/status.yml', 'utf8');
  const script = readFileSync('.github/agents/status.ts', 'utf8');

  test('runs on each queue event and by hand', () => {
    for (const on of ['issues:', 'pull_request_target:', 'workflow_run:', 'check_run:', 'workflow_dispatch:']) expect(yml).toContain(on);
    for (const w of ['CI', 'Policy', 'Agent review', 'Site Agents dispatcher', 'Developer', 'Content Writer', 'SEO Specialist', 'Designer', 'Coordinator']) {
      expect(yml).toMatch(new RegExp(`workflows: \\[[^\\]]*\\b${w}\\b`));
    }
  });

  test('concurrency is on the job, so a skipped event never replaces a pending run', () => {
    expect(yml).not.toMatch(/^concurrency:/m);
    expect(yml).toMatch(/^    concurrency:\n      group: status-issue\n      cancel-in-progress: false/m);
  });

  test('posts as chesamel-bot from main only, with Issues write and nothing else', () => {
    expect(yml).toContain('environment: agents');
    expect(yml).toContain('ref: main');
    expect(yml).toContain('permission-issues: write');
    // #308: only the auto-merge-off job, after it, asks for Contents and Pull requests write.
    expect(yml.split(/^  auto-merge-off:/m)[0]).not.toMatch(/permission-(contents|pull-requests|actions|checks):/);
    expect(yml).not.toMatch(/github\.event\.pull_request\.head/);
  });

  test('an event on the status issue itself never runs it', () => {
    expect(yml).toContain("(github.event_name != 'issues' || !contains(github.event.issue.labels.*.name, 'status'))");
  });

  test('finds the issue through GraphQL, never the lagging REST list', () => {
    expect(script).not.toMatch(/\/issues\?state=open&labels=\$\{LABEL\}/);
    expect(script).toContain('issues(first:20,states:OPEN,labels:[$label]');
  });

  test('edits the body only: never comments', () => {
    expect(script).not.toMatch(/\/comments/);
    expect(script).toContain("'PATCH'");
  });
});
