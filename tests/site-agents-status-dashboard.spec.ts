import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { body, inFlight, knownSince, needsYou, parked, sections, sinceKey, type StatusInput } from '../.github/agents/status-rules.ts';

// #636 (ADR-0013, Q18): the status issue as the Project Manager's one
// dashboard. Needs you by priority, then oldest first; a Parked section; In
// flight split into the Site lane (3 slots) and the Harness lane (3 slots, #1250); a
// possible circle (#637) listed under Needs you.

const NOW = '2026-12-07T12:00:00Z';
const EMPTY: StatusInput = { now: NOW, waiting: [], inFlight: [], ready: [], merged: [], failedRuns: [], consolidation: null };

test.describe('status issue as the one dashboard (#636)', () => {
  test('Needs you: priority first (high, then medium or none, then low), then oldest first', () => {
    const text = needsYou([
      { number: 10, title: 'Low and old', why: 'needs-info', pr: false, since: '2026-12-01T09:00:00Z', labels: ['priority:low'] },
      { number: 11, title: 'No priority, old', why: 'needs-human', pr: false, since: '2026-12-02T09:00:00Z', labels: [] },
      { number: 12, title: 'High and new', why: 'needs-info', pr: false, since: '2026-12-06T09:00:00Z', labels: ['priority:high'] },
      { number: 13, title: 'Medium, older', why: 'needs-human', pr: false, since: '2026-12-01T08:00:00Z', labels: ['priority:medium'] },
      { number: 14, title: 'A pull request', why: 'approval', pr: true, since: '2026-12-05T09:00:00Z' },
      { number: 15, title: 'High and old', why: 'circle', pr: false, since: '2026-12-03T09:00:00Z', labels: ['priority:high'] },
    ]);
    expect(text).toBe(
      [
        '## Needs you (6)',
        '',
        '- #15 High and old (priority:high): `circle`, waiting since 3 Dec, 09:00 UTC',
        '- #12 High and new (priority:high): `needs-info`, waiting since 6 Dec, 09:00 UTC',
        '- #13 Medium, older (priority:medium): `needs-human`, waiting since 1 Dec, 08:00 UTC',
        '- #11 No priority, old: `needs-human`, waiting since 2 Dec, 09:00 UTC',
        '- #14 A pull request: your Approve in #web-pm (your list), waiting since 5 Dec, 09:00 UTC',
        '- #10 Low and old (priority:low): `needs-info`, waiting since 1 Dec, 09:00 UTC',
      ].join('\n'),
    );
  });

  test('"waiting since" still reads back from a line carrying its priority (#434)', () => {
    const old = body(needsYou([{ number: 12, title: 'High: one', why: 'needs-info', pr: false, since: '2026-12-06T09:00:00Z', labels: ['priority:high'] }]), NOW);
    expect(knownSince(old, NOW).get(sinceKey(12, 'needs-info'))).toBe('2026-12-06T09:00:00.000Z');
  });

  test('a possible circle (#637) shows under Needs you', () => {
    const text = needsYou([{ number: 503, title: 'Header from 1024px', why: 'circle', pr: false, since: '2026-12-06T10:00:00Z' }]);
    expect(text).toContain('- #503 Header from 1024px: `circle`, waiting since 6 Dec, 10:00 UTC');
  });

  test('Parked: open parked issues by priority, then number, each with its priority and title', () => {
    expect(
      parked([
        { number: 700, title: 'Low one', labels: ['parked', 'priority:low'] },
        { number: 690, title: 'Medium one', labels: ['parked', 'priority:medium'] },
        { number: 710, title: 'High later', labels: ['parked', 'priority:high'] },
        { number: 705, title: 'High sooner', labels: ['parked', 'priority:high'] },
        { number: 680, title: 'No priority from @someone', labels: ['parked'] },
      ]),
    ).toBe(
      [
        '## Parked (5)',
        '',
        '- #705 High sooner (priority:high)',
        '- #710 High later (priority:high)',
        '- #680 No priority from @​someone (no priority: counts as medium)',
        '- #690 Medium one (priority:medium)',
        '- #700 Low one (priority:low)',
      ].join('\n'),
    );
    expect(parked([])).toBe('## Parked (0)\n\n_Nothing is parked._');
  });

  test('In flight: one list per lane, each with its own slots', () => {
    expect(
      inFlight([
        { number: 562, title: 'Our Team intro', pr: null, labels: ['in-progress', 'role:developer'] },
        { number: 636, title: 'Status dashboard', pr: null, labels: ['in-progress', 'role:harness-developer'] },
        { number: 560, title: 'Join us disc', pr: null, labels: ['in-progress', 'role:designer'] },
      ]),
    ).toBe(
      [
        '## In flight (3 of 6)',
        '',
        '### Site lane (2 of 3)',
        '',
        '- #560 Join us disc: no pull request yet',
        '- #562 Our Team intro: no pull request yet',
        '',
        '### Harness lane (1 of 3)',
        '',
        '- #636 Status dashboard: no pull request yet',
      ].join('\n'),
    );
  });

  test('In flight: an empty lane says so; a ticket without exactly one role counts in the Site lane, as the dispatcher counts it', () => {
    const text = inFlight([{ number: 9, title: 'No role', pr: null, labels: ['in-progress'] }]);
    expect(text).toContain('### Site lane (1 of 3)\n\n- #9 No role: no pull request yet');
    expect(text).toContain('### Harness lane (0 of 3)\n\n_Nothing in flight._');
    expect(inFlight([])).toBe(['## In flight (0 of 6)', '', '### Site lane (0 of 3)', '', '_Nothing in flight._', '', '### Harness lane (0 of 3)', '', '_Nothing in flight._'].join('\n'));
  });

  test('the Parked section sits after Blocked and before Merged recently', () => {
    const text = sections({ ...EMPTY, parked: [{ number: 1, title: 'P', labels: ['parked'] }] });
    const at = ['## Needs you', '## In flight', '## Next up', '## Blocked', '## Parked', '## Merged recently', '## Harness'].map((h) => text.search(new RegExp(`^${h}`, 'm')));
    expect(at.every((n) => n >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  test('status.ts reads the parked issues, the labels Needs you sorts by and the lane labels', () => {
    const src = readFileSync('.github/agents/status.ts', 'utf8');
    expect(src).toMatch(/labels=\$\{PARKED\}/);
    expect(src).toMatch(/parked,/);
    expect(src).toMatch(/why: label, pr: !!i\.pull_request, labels: labels\(i\)/);
    expect(src).toMatch(/inFlight\.push\(\{ number: i\.number, title: i\.title, labels: labels\(i\)/);
  });
});
