import { test, expect } from '@playwright/test';
import { codeOwnerWait, knownSince, needsYou, nextBody, sinceKey, type StatusInput } from '../.github/agents/status-rules.ts';

// #642 decision 2: an open pull request GitHub reports as waiting on a
// code-owner review is listed under "Needs you", so a mismatch between
// CODEOWNERS and the `Policy check` is never silent again (#605, #609 and #619
// sat BLOCKED for hours with every check green).

test.describe('Status issue: code-owner waits (#642)', () => {
  test('review required is a code-owner wait', () => {
    expect(codeOwnerWait({ reviewDecision: 'REVIEW_REQUIRED', codeOwnerRequested: false, author: 'chesamel-bot[bot]', listed: false })).toBe(true);
  });

  test('a pending code-owner request is a wait unless approved', () => {
    expect(codeOwnerWait({ reviewDecision: null, codeOwnerRequested: true, author: 'chesamel-bot[bot]', listed: false })).toBe(true);
    expect(codeOwnerWait({ reviewDecision: 'APPROVED', codeOwnerRequested: true, author: 'chesamel-bot[bot]', listed: false })).toBe(false);
  });

  test('nothing required and nothing requested is no wait', () => {
    expect(codeOwnerWait({ reviewDecision: null, codeOwnerRequested: false, author: 'chesamel-bot[bot]', listed: false })).toBe(false);
    expect(codeOwnerWait({ reviewDecision: 'APPROVED', codeOwnerRequested: false, author: 'chesamel-bot[bot]', listed: false })).toBe(false);
  });

  test("the Project Manager's own pull request and one already listed for approval are left out", () => {
    expect(codeOwnerWait({ reviewDecision: 'REVIEW_REQUIRED', codeOwnerRequested: true, author: 'JagpalSinghKooner', listed: false })).toBe(false);
    expect(codeOwnerWait({ reviewDecision: 'REVIEW_REQUIRED', codeOwnerRequested: true, author: 'chesamel-bot[bot]', listed: true })).toBe(false);
  });

  test('Needs you names it as a code-owner review', () => {
    const text = needsYou([{ number: 605, title: 'Theme roles', why: 'code-owner', pr: true, since: '2026-12-06T09:30:00Z' }]);
    expect(text).toContain('Needs you (1)');
    expect(text).toContain('- #605 Theme roles: your code-owner review (GitHub), waiting since 6 Dec, 09:30 UTC');
  });

  test('its waiting-since survives the next run, so a re-run changes nothing', () => {
    const input: StatusInput = {
      now: '2026-12-06T12:00:00Z',
      waiting: [{ number: 605, title: 'Theme roles', why: 'code-owner', pr: true, since: '2026-12-06T09:30:00Z' }],
      inFlight: [],
      ready: [],
      merged: [],
      failedRuns: [],
      consolidation: null,
    };
    const first = nextBody(null, input)!;
    const known = knownSince(first, '2026-12-06T12:05:00Z');
    expect(known.get(sinceKey(605, 'code-owner'))).toBe('2026-12-06T09:30:00.000Z');
    expect(nextBody(first, { ...input, now: '2026-12-06T12:05:00Z' })).toBeNull();
  });
});
