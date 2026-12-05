import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { WAIT_SECONDS, body, knownSince, needsYou, nextBody, sections, sinceKey, waitsBeforeReading, when, type StatusInput } from '../.github/agents/status-rules.ts';

// #434 (part of #432): the status issue reads less. It waits 2 minutes before
// reading so a burst of events is one run, keeps "waiting since" from its own
// body instead of paging each ticket's events, and skips the pin query when
// the issue is already pinned.

const NOW = '2026-12-05T22:30:00Z';

test.describe('which events wait before reading (#434 decisions 1 and 2)', () => {
  test('the wait is 2 minutes', () => {
    expect(WAIT_SECONDS).toBe(120);
  });

  test('queue events wait', () => {
    for (const name of ['pull_request_target', 'workflow_run', 'check_run']) expect(waitsBeforeReading({ name, event: {} })).toBe(true);
    expect(waitsBeforeReading({ name: 'issues', event: { label: { name: 'needs-info' }, issue: { labels: [{ name: 'needs-info' }] } } })).toBe(true);
    expect(waitsBeforeReading({ name: 'issues', event: { issue: { labels: [] } } })).toBe(true);
  });

  test('a manual run updates at once', () => {
    expect(waitsBeforeReading({ name: 'workflow_dispatch', event: {} })).toBe(false);
  });

  test('a production-red event updates at once: the label added or removed, or the issue opened, closed or reopened', () => {
    expect(waitsBeforeReading({ name: 'issues', event: { label: { name: 'production-red' }, issue: { labels: [] } } })).toBe(false);
    expect(waitsBeforeReading({ name: 'issues', event: { issue: { labels: [{ name: 'needs-human' }, { name: 'production-red' }] } } })).toBe(false);
  });

  test('a local run with no event never waits', () => {
    expect(waitsBeforeReading({ name: undefined })).toBe(false);
  });
});

const input = (waiting: StatusInput['waiting']): StatusInput => ({ now: NOW, waiting, inFlight: [], ready: [], merged: [], failedRuns: [], consolidation: null });

test.describe('"waiting since" from the old body (#434 decision 3)', () => {
  const waiting: StatusInput['waiting'] = [
    { number: 85, title: 'Theme parity: build `x`', why: 'needs-info', pr: false, since: '2026-12-02T14:09:00.000Z' },
    { number: 190, title: 'Hiccups', why: 'approval', pr: true, since: '2026-12-02T14:15:00.000Z' },
    { number: 48, title: 'HubSpot forms', why: 'needs-human', pr: false, since: '2026-11-29T06:08:00.000Z' },
  ];

  test('reads back each line by number and reason', () => {
    const known = knownSince(body(sections(input(waiting)), NOW), NOW);
    expect(known.get(sinceKey(85, 'needs-info'))).toBe('2026-12-02T14:09:00.000Z');
    expect(known.get(sinceKey(48, 'needs-human'))).toBe('2026-11-29T06:08:00.000Z');
    expect(known.get(sinceKey(190, 'approval'))).toBe('2026-12-02T14:15:00.000Z');
    expect(known.get(sinceKey(85, 'needs-human'))).toBeUndefined();
  });

  test('a time read back renders the same, so a re-run with nothing new makes no edit (Q116)', () => {
    const old = body(sections(input(waiting)), NOW);
    const known = knownSince(old, NOW);
    const again = waiting.map((w) => ({ ...w, since: known.get(sinceKey(w.number, w.why))! }));
    expect(nextBody(old, input(again))).toBeNull();
  });

  test('a date after now belongs to last year', () => {
    const jan = '2027-01-02T09:00:00Z';
    const old = needsYou([{ number: 7, title: 'Old', why: 'needs-human', pr: false, since: '2026-12-30T08:00:00Z' }]);
    expect(when('2026-12-30T08:00:00Z')).toBe('30 Dec, 08:00 UTC');
    const known = knownSince(body(old, jan), jan);
    expect(known.get(sinceKey(7, 'needs-human'))).toBe('2026-12-30T08:00:00.000Z');
  });

  test('no old body, or one status.ts didn\'t write, gives nothing', () => {
    expect(knownSince(undefined, NOW).size).toBe(0);
    expect(knownSince('a body someone typed', NOW).size).toBe(0);
  });
});

test.describe('status.ts reads less (#434 decision 3)', () => {
  const src = readFileSync('.github/agents/status.ts', 'utf8');

  test('never pages a waiting ticket\'s issue events', () => {
    expect(src).not.toMatch(/\/events`/);
    expect(src).toMatch(/knownSince\(/);
  });

  test('pins only an issue findIssue saw unpinned, with no query of its own', () => {
    expect(src).toMatch(/isPinned/);
    expect(src).toMatch(/if \(!issue\.pinned\) await pin\(/);
    expect(src).not.toMatch(/issue\(number:\$n\)/);
  });

  test('waits before its first read', () => {
    const main = src.slice(src.indexOf('async function main()'));
    expect(main.indexOf('waitsBeforeReading(')).toBeGreaterThan(-1);
    expect(main.indexOf('waitsBeforeReading(')).toBeLessThan(main.indexOf('findIssue('));
  });

  test("status.yml's job has time for the wait and a full read", () => {
    const yml = readFileSync('.github/workflows/status.yml', 'utf8');
    const job = yml.slice(yml.indexOf('  status:'), yml.indexOf('  auto-merge-off:'));
    expect(Number(job.match(/timeout-minutes: (\d+)/)![1]) * 60).toBeGreaterThanOrEqual(WAIT_SECONDS + 5 * 60);
    expect(job).toMatch(/group: status-issue\s+cancel-in-progress: false/);
  });
});
