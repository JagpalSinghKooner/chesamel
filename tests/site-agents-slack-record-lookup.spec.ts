// #929 (follow-up of #920, #432: API budget): the `slack` job finds a Slack
// message's record without listing every `slack-request` issue of any state.
// It lists the open ones, and only when none is the one, searches the closed
// ones for the message's Slack `ts`, one call. The query is the pure
// closedRecordQuery() in slack-intake.ts; slack-receive.ts by its source.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { closedRecordQuery } from '../.github/agents/slack-intake.ts';
import { SLACK_REQUEST } from '../.github/agents/engine.ts';

const src = readFileSync('.github/agents/slack-receive.ts', 'utf8');
const fn = (name: string) => {
  const start = src.indexOf(`async function ${name}(`);
  expect(start).toBeGreaterThan(-1);
  const next = src.indexOf('\n}\n', start);
  return src.slice(start, next);
};

test.describe('#929: a narrower lookup for a Slack request record', () => {
  test('the closed-record query names the repository, closed issues, the label and the ts as a phrase', () => {
    expect(closedRecordQuery('owner/repo', '1765190000.123456')).toBe(`repo:owner/repo is:issue is:closed label:${SLACK_REQUEST} "1765190000.123456"`);
  });

  test("a ts that isn't Slack's shape builds no query, so nothing else reaches the search", () => {
    for (const bad of ['', '123', '1765190000', '1765190000.1" label:other', 'abc.def', '1765190000.123456 OR x']) expect(closedRecordQuery('owner/repo', bad)).toBeNull();
  });

  test('slack-receive.ts never lists every slack-request issue of any state', () => {
    expect(src).not.toMatch(/state=all&labels=\$\{SLACK_REQUEST\}/);
    expect(fn('openRecords')).toContain('`/issues?state=open&labels=${SLACK_REQUEST}`');
  });

  test('closed records come from one search, kept only when chesamel-records opened them (#1247) and they are closed', () => {
    const closed = fn('closedRecordsAt');
    expect(closed).toContain('closedRecordQuery(repo, ts)');
    expect(closed).toContain('/search/issues?q=${encodeURIComponent(q)}&per_page=100');
    expect(closed).toMatch(/ours\(i\) && i\.state === 'closed'/);
    expect(src).toMatch(/const ours = \(i: Issue\) => !i\.pull_request && i\.user\?\.login === SLACK_REQUEST_AUTHOR;/);
  });

  test("the last closed records are read first, one page, so one the search hasn't indexed yet is still found", () => {
    expect(fn('recentlyClosedRecords')).toContain('`/issues?state=closed&labels=${SLACK_REQUEST}&sort=updated&direction=desc&per_page=100`');
  });

  test('one lookup: open first, then recently closed, then the search, each matched against its marker', () => {
    const find = fn('findRecord');
    const order = ['openRecords()', 'recentlyClosedRecords()', 'closedRecordsAt(ts)'].map((c) => find.indexOf(c));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(find).toContain('.filter(closedMatch)');
    expect(find).toContain('(await openRecords()).find(open)');
  });

  test('a new message and a thread reply both use it, each with its own marker match', () => {
    const intake = fn('intake');
    expect(intake).toContain('sameMessage(parseRequest(i.body), p.slack.channel, p.slack.thread)');
    expect(intake).toMatch(/findRecord\(p\.slack\.thread, isThis, isThis\)/);
    const thread = fn('thread');
    expect(thread).toContain('sameThread(parseRequest(i.body), p.slack.channel, p.slack.thread)');
    expect(thread).toMatch(/findRecord\(p\.slack\.thread, isThis, \(i\) => isThis\(i\) && liveRequest\(i\)\)/);
  });
});
