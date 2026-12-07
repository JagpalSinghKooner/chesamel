import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CIRCLE,
  CIRCLE_DAYS,
  CIRCLE_MIN,
  WATCH_MARK,
  circleClosedComment,
  circleKeptComment,
  circleSkip,
  keeperOfAll,
  parseWatch,
  promoteSkip,
  promotedComment,
  type Circle,
  type IssueFacts,
} from '../.github/agents/watch-rules';
import { body, knownSince, needsYou, sections, sinceKey, type StatusInput } from '../.github/agents/status-rules';

// #637 (ADR-0013 decisions 7 and 11, Q17 and Q21): the Coordinator's watch
// merges a circle (3 or more open tickets on one area within 7 days) into one
// ticket labelled `circle`, listed under Needs you, and promotes a parked
// `priority:high` issue to `needs-triage`.

const PM = 'JagpalSinghKooner';
const BOT = 'chesamel-bot[bot]';
const day = (d: number) => new Date(Date.UTC(2026, 11, d)).toISOString();

const facts = (n: number, over: Partial<IssueFacts> = {}): IssueFacts => ({
  number: n,
  open: true,
  pull: false,
  author: BOT,
  labels: ['role:developer', 'ready-for-agent'],
  createdAt: day(4),
  pmComments: 0,
  botComments: [],
  ...over,
});
const circle = (over: Partial<Circle> = {}): Circle => ({
  area: 'header from 1024px',
  keep: 503,
  merge: [
    { ticket: 590, adds: 'The logo gap at 1024px.' },
    { ticket: 604, adds: 'Nothing' },
  ],
  why: 'All three change the header from 1024px.',
  ...over,
});
const answer = (watch: object) => JSON.stringify({ action: 'watch', summary: 'Found.', tickets: [], watch: { duplicates: [], priorities: [], gates: [], ...watch } });

test.describe('circles (Q21)', () => {
  test('the rule: 3 or more tickets in 7 days', () => {
    expect(CIRCLE).toBe('circle');
    expect(CIRCLE_MIN).toBe(3);
    expect(CIRCLE_DAYS).toBe(7);
  });

  test('a circle validates; an answer without circles still does (none found)', () => {
    expect(parseWatch(answer({ circles: [circle()] }))).toMatchObject({ ok: true });
    expect(parseWatch(answer({ circles: [] }))).toMatchObject({ ok: true });
    const parsed = parseWatch(answer({}));
    expect(parsed).toMatchObject({ ok: true });
    expect(parsed.ok && parsed.output.watch.circles).toEqual([]);
  });

  test('refused: fewer than 3 tickets, a ticket twice, kept and merged, in two circles or also a duplicate, bad fields', () => {
    const bad = (w: object) => expect(parseWatch(answer(w))).toMatchObject({ ok: false });
    bad({ circles: [circle({ merge: [{ ticket: 590, adds: 'x' }] })] });
    bad({ circles: [circle({ merge: [{ ticket: 590, adds: 'x' }, { ticket: 590, adds: 'y' }] })] });
    bad({ circles: [circle({ merge: [{ ticket: 503, adds: 'x' }, { ticket: 590, adds: 'y' }] })] });
    bad({ circles: [circle(), circle({ keep: 700, merge: [{ ticket: 701, adds: 'x' }, { ticket: 604, adds: 'y' }] })] });
    bad({ circles: [circle()], duplicates: [{ close: 604, keep: 9, adds: 'x' }] });
    bad({ circles: [circle({ area: '' })] });
    bad({ circles: [circle({ merge: [{ ticket: 590, adds: '' }, { ticket: 604, adds: 'x' }] })] });
    bad({ circles: [{ ...circle(), label: 'circle' }] });
    bad({ circles: 'none' });
  });

  test('the kept ticket holds the Project Manager\'s answers, else it is the oldest', () => {
    expect(keeperOfAll([facts(604), facts(503), facts(590)])).toBe(503);
    expect(keeperOfAll([facts(604, { pmComments: 1 }), facts(503), facts(590)])).toBe(604);
    expect(keeperOfAll([facts(604, { pmComments: 1 }), facts(503), facts(590, { pmComments: 2 })])).toBe(590);
  });

  const all = (over: Record<number, Partial<IssueFacts>> = {}) => {
    const m = new Map<number, IssueFacts>();
    for (const [n, d] of [[503, 4], [590, 5], [604, 6]]) m.set(n, facts(n, { createdAt: day(d), ...over[n] }));
    return (n: number) => m.get(n);
  };

  test('three open tickets on one area within 7 days are merged', () => {
    expect(circleSkip(circle(), all())).toBeNull();
    // 7 days apart exactly still counts.
    expect(circleSkip(circle(), all({ 604: { createdAt: day(11) } }))).toBeNull();
  });

  test('skipped: opened over 7 days apart, a ticket closed, missing, a pull request or someone else\'s', () => {
    expect(circleSkip(circle(), all({ 604: { createdAt: new Date(Date.UTC(2026, 11, 11, 0, 1)).toISOString() } }))).toMatch(/more than 7 days/);
    expect(circleSkip(circle(), all({ 590: { open: false } }))).toMatch(/#590 is closed/);
    expect(circleSkip(circle({ merge: [{ ticket: 590, adds: 'x' }, { ticket: 999, adds: 'y' }] }), all())).toMatch(/#999 wasn't found/);
    expect(circleSkip(circle(), all({ 604: { pull: true } }))).toMatch(/#604 is a pull request/);
    expect(circleSkip(circle(), all({ 590: { author: 'someone' } }))).toMatch(/written by someone/);
  });

  test('skipped: a ticket to close is in progress or a request, or the wrong one is kept', () => {
    expect(circleSkip(circle(), all({ 590: { labels: ['in-progress'] } }))).toMatch(/#590 is in progress/);
    expect(circleSkip(circle(), all({ 604: { labels: ['change-request'] } }))).toMatch(/#604 is a change request/);
    // The kept one may be in progress: it is never closed.
    expect(circleSkip(circle(), all({ 503: { labels: ['in-progress'] } }))).toBeNull();
    expect(circleSkip(circle(), all({ 604: { pmComments: 1 } }))).toMatch(/#604 is the one to keep/);
  });

  test("the comments: the kept one names each merged ticket and what it adds; the model's words ping no one", () => {
    const kept = circleKeptComment(circle({ merge: [{ ticket: 590, adds: 'Ping @someone <!-- x -->' }, { ticket: 604, adds: 'Nothing' }] }));
    expect(kept.startsWith(WATCH_MARK.circle)).toBe(true);
    expect(kept).toContain('#590');
    expect(kept).toContain('#604');
    expect(kept).toContain('`circle`');
    expect(kept).toContain('Needs you');
    expect(kept).not.toMatch(/(^|[^`])@someone/);
    expect(kept.match(/<!--/g)).toHaveLength(1);
    expect(kept).not.toContain(`@${PM}`);
    const closed = circleClosedComment(503, 'header @someone');
    expect(closed.startsWith(WATCH_MARK.circleClosed)).toBe(true);
    expect(closed).toContain('#503');
    expect(closed).not.toMatch(/(^|[^`])@someone/);
  });

  test('a circle shows under Needs you on the status issue, and its waiting time is kept', () => {
    const waiting: StatusInput['waiting'] = [{ number: 503, title: 'Header from 1024px', why: 'circle', pr: false, since: '2026-12-06T10:00:00.000Z' }];
    expect(needsYou(waiting)).toContain('- #503 Header from 1024px: `circle`, waiting since 6 Dec, 10:00 UTC');
    const now = '2026-12-07T00:00:00Z';
    const input: StatusInput = { now, waiting, inFlight: [], ready: [], merged: [], failedRuns: [], consolidation: null };
    expect(knownSince(body(sections(input), now), now).get(sinceKey(503, 'circle'))).toBe('2026-12-06T10:00:00.000Z');
    // status.ts lists open `circle` tickets beside the stop labels.
    expect(readFileSync('.github/agents/status.ts', 'utf8')).toMatch(/\[NEEDS_INFO, NEEDS_HUMAN, CIRCLE\]/);
  });
});

test.describe('promotion (Q17)', () => {
  const parked = (over: Partial<IssueFacts> = {}) => facts(700, { labels: ['parked', 'priority:high', 'role:harness-developer'], ...over });

  test('a parked priority:high issue is promoted', () => {
    expect(promoteSkip(parked())).toBeNull();
  });

  test('medium and low stay parked; a pull request, someone else\'s issue or an unparked one is left', () => {
    expect(promoteSkip(parked({ labels: ['parked', 'priority:medium'] }))).toMatch(/isn't priority:high/);
    expect(promoteSkip(parked({ labels: ['parked', 'priority:low'] }))).toMatch(/isn't priority:high/);
    expect(promoteSkip(parked({ labels: ['priority:high'] }))).toMatch(/isn't parked/);
    expect(promoteSkip(parked({ pull: true }))).toMatch(/pull request/);
    expect(promoteSkip(parked({ author: 'someone' }))).toMatch(/written by someone/);
    expect(promoteSkip(parked({ open: false }))).toMatch(/closed/);
  });

  test('the comment says it waits for a Decider', () => {
    const c = promotedComment();
    expect(c.startsWith(WATCH_MARK.promoted)).toBe(true);
    expect(c).toContain('`needs-triage`');
    expect(c).toContain('`parked`');
    expect(c).toMatch(/Decider/);
  });
});

test.describe('the apply job, on a fake GitHub', () => {
  // #503, #590 and #604 are open header tickets from 4 to 6 Dec; #700 is parked and high, #701 parked and medium.
  const FAKE_GH = `
import { appendFileSync } from 'node:fs';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const issue = (number, d, labels, user = 'chesamel-bot[bot]') => ({ number, title: 'Header ' + number, state: 'open', created_at: new Date(Date.UTC(2026, 11, d)).toISOString(), user: { login: user }, body: 'x', labels: labels.map((name) => ({ name })) });
const issues = {
  503: issue(503, 4, ['role:developer', 'ready-for-agent']),
  590: issue(590, 5, ['role:developer', 'ready-for-agent']),
  604: issue(604, 6, ['role:developer', 'ready-for-agent']),
  700: issue(700, 6, ['parked', 'priority:high', 'role:harness-developer']),
  701: issue(701, 6, ['parked', 'priority:medium', 'role:harness-developer']),
  702: issue(702, 6, ['parked', 'priority:high'], 'someone'),
};
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = init.method ?? 'GET';
  const path = url.pathname.replace(/^\\/repos\\/owner\\/repo/, '') + url.search;
  appendFileSync(process.env.FAKE_LOG, JSON.stringify({ method, path, body: init.body ?? null }) + '\\n');
  if (method !== 'GET') return json({});
  if (/^\\/actions\\/workflows\\//.test(path)) return json({ workflow_runs: [] });
  if (path.startsWith('/issues?state=open&labels=parked,priority:high')) return json([issues[700], issues[702]]);
  if (path.startsWith('/issues?state=open&labels=')) return json([]);
  if (path.startsWith('/issues?state=open')) return json(Object.values(issues));
  if (path.startsWith('/pulls?state=closed')) return json([]);
  const one = path.match(/^\\/issues\\/(\\d+)$/);
  if (one && issues[one[1]]) return json(issues[one[1]]);
  if (/^\\/issues\\/\\d+\\/(events|comments|sub_issues)/.test(path)) return json([]);
  return json({ message: 'not in the fake: ' + method + ' ' + path }, 404);
};
`;
  const runApply = (watch: object, env: Record<string, string> = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'watch-circles-'));
    try {
      const fake = join(dir, 'fake.mjs');
      const log = join(dir, 'calls.jsonl');
      const out = join(dir, 'answer.json');
      writeFileSync(fake, FAKE_GH);
      writeFileSync(log, '');
      writeFileSync(out, answer(watch));
      execFileSync(process.execPath, ['--import', pathToFileURL(fake).href, '.github/agents/watch-apply.ts'], {
        encoding: 'utf8',
        env: { ...process.env, GITHUB_TOKEN: 'fake', JOB_TOKEN: 'fake', GITHUB_REPOSITORY: 'owner/repo', GITHUB_STEP_SUMMARY: '', FAKE_LOG: log, RESULT: 'success', OUTPUT_FILE: out, RUN_URL: 'run', ...env },
      });
      return readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as { method: string; path: string; body: string | null })
        .filter((c) => c.method !== 'GET');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  test('a parked priority:high issue becomes needs-triage; medium and a stranger\'s stay parked', () => {
    const writes = runApply({});
    expect(writes.map((w) => `${w.method} ${w.path}`)).toEqual(['POST /issues/700/labels', 'DELETE /issues/700/labels/parked', 'POST /issues/700/comments']);
    expect(JSON.parse(writes[0].body!)).toEqual({ labels: ['needs-triage'] });
  });

  test('promotion still runs when the model failed', () => {
    const writes = runApply({}, { RESULT: 'failure' });
    expect(writes.slice(0, 3).map((w) => `${w.method} ${w.path}`)).toEqual(['POST /issues/700/labels', 'DELETE /issues/700/labels/parked', 'POST /issues/700/comments']);
  });

  test('three open tickets on one area within 7 days are merged into one, labelled circle', () => {
    const writes = runApply({ circles: [circle()] }).filter((w) => !w.path.startsWith('/issues/700'));
    expect(writes.map((w) => `${w.method} ${w.path}`)).toEqual([
      'POST /issues/503/labels',
      'POST /issues/503/comments',
      'POST /issues/590/comments',
      'PATCH /issues/590',
      'POST /issues/604/comments',
      'PATCH /issues/604',
    ]);
    expect(JSON.parse(writes[0].body!)).toEqual({ labels: [CIRCLE] });
    expect(JSON.parse(writes[3].body!)).toEqual({ state: 'closed', state_reason: 'duplicate' });
    expect(JSON.parse(writes[1].body!).body).toContain('The logo gap at 1024px.');
  });

  test('a circle naming the wrong ticket to keep changes nothing', () => {
    const writes = runApply({ circles: [circle({ keep: 604, merge: [{ ticket: 503, adds: 'x' }, { ticket: 590, adds: 'y' }] })] });
    expect(writes.filter((w) => !w.path.startsWith('/issues/700'))).toEqual([]);
  });
});
