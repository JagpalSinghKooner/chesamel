import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { MARKER, SPEED_PRS, body, nextBody, pushToMerge, sections, sectionsOf, speedLine, type StatusInput } from '../.github/agents/status-rules.ts';

// #794: the status issue shows the median push-to-merge time of the last 20
// merged agent pull requests, beside the API line above the compared
// sections, so a changed number alone never edits the issue (as #433's API line).

const NOW = '2026-12-07T12:00:00Z';
const input = (speed?: StatusInput['speed']): StatusInput => ({ now: NOW, waiting: [], inFlight: [], ready: [], merged: [], failedRuns: [], consolidation: null, ...(speed === undefined ? {} : { speed }) });
const pull = (number: number, pushedAt: string, mergedAt: string) => ({ number, pushedAt, mergedAt });

test.describe('push-to-merge median on the status issue (#794)', () => {
  test('the median of the newest 20 merged, by merge time, in whole minutes', () => {
    const prs = Array.from({ length: 25 }, (_, i) => {
      // Older ones (i >= 20) took 500 minutes and must not count.
      const merged = Date.parse('2026-12-07T10:00:00Z') - i * 3600_000;
      const minutes = i >= 20 ? 500 : i + 10; // 10..29
      return pull(i + 1, new Date(merged - minutes * 60_000).toISOString(), new Date(merged).toISOString());
    });
    expect(SPEED_PRS).toBe(20);
    // 10..29: the middle two are 19 and 20, so 19.5, rounded to 20.
    expect(pushToMerge([...prs].reverse())).toEqual({ minutes: 20, count: 20 });
  });

  test('an odd count takes the middle one; fewer than 20 count what there is', () => {
    expect(pushToMerge([pull(1, '2026-12-07T10:00:00Z', '2026-12-07T10:05:00Z'), pull(2, '2026-12-07T10:00:00Z', '2026-12-07T10:40:00Z'), pull(3, '2026-12-07T10:00:00Z', '2026-12-07T10:28:40Z')])).toEqual({
      minutes: 29,
      count: 3,
    });
  });

  test('none merged is no median; a push after the merge counts as 0', () => {
    expect(pushToMerge([])).toBeNull();
    expect(pushToMerge([pull(1, '2026-12-07T10:10:00Z', '2026-12-07T10:00:00Z')])).toEqual({ minutes: 0, count: 1 });
  });

  test('the line names the median and how many pull requests it covers', () => {
    expect(speedLine({ minutes: 29, count: 20 })).toBe('Push to merge: median 29 min over the last 20 merged agent pull requests.');
    expect(speedLine({ minutes: 4, count: 1 })).toBe('Push to merge: median 4 min over the last 1 merged agent pull request.');
    expect(speedLine(null)).toBe('Push to merge: no merged agent pull request read.');
  });

  test('the line sits above the compared sections, beside the API line', () => {
    const text = body(sections(input()), NOW, undefined, undefined, undefined, { minutes: 29, count: 20 });
    const at = text.indexOf(MARKER);
    expect(text.indexOf('Push to merge: median 29 min')).toBeGreaterThan(0);
    expect(text.indexOf('Push to merge: median 29 min')).toBeLessThan(at);
    expect(sectionsOf(text)).not.toContain('Push to merge');
    expect(body(sections(input()), NOW)).not.toContain('Push to merge');
  });

  test('a new median alone makes no edit; any other change writes the new one', () => {
    const old = body(sections(input()), NOW, undefined, undefined, undefined, { minutes: 29, count: 20 });
    expect(nextBody(old, input({ minutes: 17, count: 20 }))).toBeNull();
    const changed = { ...input({ minutes: 17, count: 20 }), merged: [{ number: 9, title: 'Nine', mergedAt: '2026-12-07T11:00:00Z' }] };
    expect(nextBody(old, changed)).toContain('Push to merge: median 17 min');
  });

  test('status.ts reads it in one GraphQL query of merged agent-pr pull requests', () => {
    const src = readFileSync('.github/agents/status.ts', 'utf8');
    expect(src).toMatch(/pullRequests\(first:\d+,states:MERGED,labels:\[\$label\]/);
    expect(src).toContain('pushToMerge(');
  });
});
