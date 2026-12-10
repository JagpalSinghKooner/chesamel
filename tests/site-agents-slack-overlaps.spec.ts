// #964 (ADR-0016 decision 35, Q29; the Project Manager's pre-settled Q39):
// two open Slack requests on the same page or component are spotted at the
// split, both threads are told, and they are combined (same Requester, neither
// started) or the newer is built after the older; a contradiction goes to the
// Project Manager. Rules in .github/agents/slack-overlap.ts.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  combinedState,
  mayCombine,
  overlapIneligible,
  overlapLines,
  overlapListing,
  overlapOtherText,
  overlapPlan,
  overlapProblems,
  overlapRequestComment,
  overlapSelfText,
  type OtherRequest,
} from '../.github/agents/slack-overlap.ts';
import { parseOutput } from '../.github/agents/coordinator-rules.ts';
import { BOT, IN_PROGRESS, SLACK_REQUEST, SLACK_REQUEST_AUTHOR } from '../.github/agents/engine.ts';
import type { IntakeState } from '../.github/agents/slack-summary.ts';

const BODY = '## What to build\n\nChange it.\n\n## Settled decisions\n\n- As asked.\n\n## Acceptance criteria\n\n- [ ] Done\n';
const ticket = { key: 'copy', role: 'content-writer', title: 'Hero heading', body: BODY, blockedBy: [], sentBack: 0, change: 'content' };
const answer = (o: Record<string, unknown>) => JSON.stringify({ summary: 'Why.', tickets: [], ...o });
const PRIYA = 'U0PRIYA';
const SAM = 'U0SAM';
const other = (over: Partial<OtherRequest> = {}): OtherRequest => ({ number: 40, open: true, author: SLACK_REQUEST_AUTHOR, labels: [SLACK_REQUEST], user: PRIYA, stage: 'confirmed', children: [], ...over });
const self = (over: { user?: string; children?: OtherRequest['children'] } = {}) => ({ number: 42, user: PRIYA, children: [], ...over });
const unstarted = { number: 50, open: true, labels: ['role:content-writer', 'ready-for-agent'] };
const running = { number: 51, open: true, labels: ['role:developer', IN_PROGRESS] };

test.describe("the Coordinator's answer (#964)", () => {
  test('combine and order go with a split, a contradiction with an ask, only on a Slack request', () => {
    const split = (outcome: string) => parseOutput(answer({ action: 'split', tickets: [ticket], overlaps: [{ request: 40, outcome, area: 'the home page hero' }] }), 'split', [], { slack: true });
    expect(split('combine').ok).toBe(true);
    expect(split('order').ok).toBe(true);
    expect(split('contradiction').ok).toBe(false);
    const ask = (outcome: string) => parseOutput(answer({ action: 'ask', overlaps: [{ request: 40, outcome, area: 'the hero' }] }), 'split', [], { slack: true });
    expect(ask('contradiction').ok).toBe(true);
    expect(ask('order').ok).toBe(false);
    // not a Slack request's split
    expect(parseOutput(answer({ action: 'split', tickets: [{ ...ticket, change: undefined }], overlaps: [{ request: 40, outcome: 'order', area: 'x' }] }), 'split', []).ok).toBe(false);
  });

  test('each overlap names a request once, an outcome and a short area', () => {
    expect(overlapProblems([{ request: 40, outcome: 'order', area: 'x' }, { request: 40, outcome: 'order', area: 'y' }], 'split', true)).toContain('overlap 2: #40 listed twice');
    expect(overlapProblems([{ request: 40, outcome: 'merge', area: 'x' }], 'split', true)[0]).toContain('outcome must be one of combine, order, contradiction');
    expect(overlapProblems([{ request: 40, outcome: 'order', area: 'x'.repeat(101) }], 'split', true)).toEqual(['overlap 1: area must be 1 to 100 characters']);
    expect(overlapProblems([{ request: 40, outcome: 'order', area: 'x', note: 'y' }], 'split', true)).toEqual(['overlap 1: unknown fields note']);
    expect(overlapProblems(undefined, 'split', false)).toEqual([]);
  });

  test('the answer schema lists the three outcomes', () => {
    const schema = JSON.parse(readFileSync('.github/agents/coordinator-output.schema.json', 'utf8'));
    expect(schema.properties.overlaps.items.properties.outcome.enum).toEqual(['combine', 'order', 'contradiction']);
  });
});

test.describe('combine or order (Q39)', () => {
  test('combine only for the same Requester when neither has started', () => {
    expect(mayCombine(self(), { user: PRIYA, children: [unstarted] })).toBe(true);
    expect(mayCombine(self(), { user: SAM, children: [] })).toBe(false);
    expect(mayCombine(self(), { user: PRIYA, children: [unstarted, running] })).toBe(false);
    expect(mayCombine(self({ children: [running] }), { user: PRIYA, children: [] })).toBe(false);
    // a merged ticket is a start too
    expect(mayCombine(self(), { user: PRIYA, children: [{ number: 52, open: false, labels: [] }] })).toBe(false);
  });

  test('a combine closes the other request\'s open Role tickets', () => {
    expect(overlapPlan({ self: self(), other: other({ children: [unstarted] }), outcome: 'combine' })).toEqual({ do: 'combine', close: [50] });
  });

  test('an order blocks the new tickets behind every open Role ticket of the older request', () => {
    expect(overlapPlan({ self: self(), other: other({ user: SAM, children: [unstarted, running, { number: 53, open: false, labels: [] }] }), outcome: 'order' })).toEqual({ do: 'order', blockers: [50, 51], hold: [] });
  });

  test('a newer request split first waits for the older one: its tickets not started yet are held, any started one still comes first', () => {
    expect(overlapPlan({ self: self(), other: other({ number: 45, user: SAM, children: [unstarted, running] }), outcome: 'order' })).toEqual({ do: 'order', blockers: [51], hold: [50] });
  });

  test("an outcome Q39 doesn't give stops the run, never a guess", () => {
    expect(overlapPlan({ self: self(), other: other({ user: SAM }), outcome: 'combine' }).do).toBe('stop');
    expect(overlapPlan({ self: self(), other: other(), outcome: 'order' }).do).toBe('stop');
  });

  test('only another open, confirmed Slack request chesamel-records opened (#1247) can overlap; an order on any other is skipped, a combine stops', () => {
    expect(overlapIneligible(other(), 42)).toBeNull();
    expect(overlapIneligible(other({ number: 42 }), 42)).toBe('it is this request');
    expect(overlapIneligible(other({ open: false }), 42)).toBe('it is closed');
    expect(overlapIneligible(other({ author: 'someone' }), 42)).toContain("isn't a Slack request");
    expect(overlapIneligible(other({ author: BOT }), 42)).toContain("isn't a Slack request");
    expect(overlapIneligible(other({ stage: 'summary' }), 42)).toBe("its Request Summary isn't confirmed yet");
    expect(overlapPlan({ self: self(), other: other({ open: false }), outcome: 'order' })).toEqual({ do: 'skip', why: 'it is closed' });
    expect(overlapPlan({ self: self(), other: other({ open: false }), outcome: 'combine' }).do).toBe('stop');
  });

  test("a combined request's summary lists both, keeps every settled answer, and the stricter rule wins", () => {
    const a: IntakeState = { stage: 'confirmed', n: 1, items: [{ page: 'Home', change: 'Heading', same: 'Picture' }], settled: ['Bold (Priya)'] };
    const b: IntakeState = { stage: 'confirmed', n: 2, items: [{ page: 'Home', change: 'Button', same: 'Heading' }], settled: ['Bold (Priya)', 'Green (Priya)'], strict: ['design'] };
    const r = combinedState(a, b, ['seo']);
    expect(r.ok && r.state.items.map((i) => i.change)).toEqual(['Heading', 'Button']);
    expect(r.ok && r.state.settled).toEqual(['Bold (Priya)', 'Green (Priya)']);
    expect(r.ok && r.state.strict).toEqual(['design', 'seo']);
    expect(r.ok && r.state.n).toBe(1);
    const many = (k: number, tag: string): IntakeState => ({ stage: 'confirmed', n: 1, items: Array.from({ length: k }, (_, i) => ({ page: 'P', change: `${tag}${i}`, same: 'S' })) });
    expect(combinedState(many(6, 'a'), many(5, 'b')).ok).toBe(false);
    // a re-run of a split that stopped part-way never lists the other's items twice
    const once = combinedState(a, b);
    expect(once.ok && combinedState(once.state, b).ok && (combinedState(once.state, b) as { state: IntakeState }).state.items.length).toBe(2);
  });
});

test.describe('both threads are told (decision 35)', () => {
  test('in plain words, naming the area, with no @mention that pings', () => {
    expect(overlapSelfText('combine', 'the home page hero')).toBe('Your other request also changes the home page hero, so the two are combined and built together here.');
    expect(overlapOtherText('combine', 'the home page hero', 'https://slack.example/p1')).toBe('Your other request also changes the home page hero, so the two are combined and carry on in its thread: https://slack.example/p1');
    expect(overlapSelfText('order', 'the hero')).toBe('Another request also changes the hero, so this one is built after it.');
    expect(overlapOtherText('order', 'the hero')).toBe('Another request also changes the hero, so it is built after this one.');
    expect(overlapSelfText('order', 'the hero', true)).toBe('Another request also changes the hero, so it is built after this one.');
    expect(overlapOtherText('order', 'the hero', null, true)).toBe('Another request also changes the hero, so this one is built after it.');
    expect(overlapSelfText('contradiction', 'the hero')).toContain('the Project Manager decides first');
    expect(overlapOtherText('contradiction', 'the hero')).toContain('The Project Manager decides');
    expect(overlapSelfText('order', '<@U1> hero')).not.toContain('<@');
  });

  test('the other request gets one marked comment, and the split lists each overlap', () => {
    const c = overlapRequestComment('combine', 42, 'the hero', [60, 61]);
    expect(c).toMatch(/^<!-- coordinator: slack-overlap #42 combine -->\n/);
    expect(c).toContain('Combined into Slack request #42');
    expect(c).toContain('#60, #61 build both');
    expect(overlapRequestComment('order', 42, '@sam hero', [60])).toContain('`@sam`');
    expect(overlapLines([{ request: 40, outcome: 'order', area: 'the hero' }], [{ request: 41, why: 'it is closed' }])).toEqual([
      '- Overlaps Slack request #40 (the hero): built first; these tickets wait for it.',
      '- Overlap with #41 not acted on: it is closed.',
    ]);
  });
});

test.describe('the context file and the apply step (#964)', () => {
  test("the context lists each other confirmed request with Q39's outcome", () => {
    const listing = overlapListing(self(), [
      { number: 40, name: 'Priya', user: PRIYA, state: { stage: 'confirmed', n: 1, items: [{ page: 'Home', change: 'Heading', same: 'Picture' }] }, children: [{ ...unstarted, title: 'Heading', role: 'content-writer' }] },
      { number: 41, name: 'Sam', user: SAM, state: { stage: 'confirmed', n: 1, items: [{ page: 'Home', change: 'Button', same: 'Heading' }] }, children: [] },
    ]);
    expect(listing).toContain('### Slack request #40, from Priya\nSame Requester as this request: yes. Started: no. If it overlaps, Q39 says: **combine**.');
    expect(listing).toContain('### Slack request #41, from Sam\nSame Requester as this request: no. Started: no. If it overlaps, Q39 says: **order**.');
    expect(listing).toContain('  - Home: Heading (stays the same: Picture)');
    expect(overlapListing(self(), [])).toContain('None');
    const ctx = readFileSync('.github/agents/coordinator-context.ts', 'utf8');
    expect(ctx).toContain('parts.push(overlapListing(');
  });

  test('the apply step checks every overlap before writing, blocks ordered tickets, and tells contradictions', () => {
    const src = readFileSync('.github/agents/coordinator-apply.ts', 'utf8');
    const split = src.slice(src.indexOf('async function slackSplit('), src.indexOf('async function lateSplit('));
    expect(split.indexOf('resolveOverlaps(')).toBeGreaterThan(0);
    expect(split.indexOf('resolveOverlaps(')).toBeLessThan(split.indexOf('withState('));
    expect(split).toContain('blockers: ahead');
    expect(split).toContain('applyOverlaps(parent, record, ov, opened, ids)');
    expect(src).toContain('const contradicts = slack && slackOverlaps.length ? await tellContradictions(slackOverlaps) : [];');
    const ask = src.slice(src.indexOf('const contradicts ='));
    expect(ask.indexOf('tellContradictions(')).toBeLessThan(ask.indexOf("overlapSelfText('contradiction'"));
    // a newer request split first has its unstarted tickets held behind the new ones
    expect(src).toContain('for (const h of x.hold) for (const id of ids)');
    // a combine closes the other request and its unstarted tickets as not planned
    const apply = src.slice(src.indexOf('async function applyOverlaps('), src.indexOf('async function slackSplit('));
    expect(apply.match(/state_reason: 'not_planned'/g)?.length).toBe(2);
  });

  test('the run rules tell the Coordinator how to answer an overlap', () => {
    const rules = readFileSync('.github/agents/run-coordinator.md', 'utf8');
    expect(rules).toContain('**Other Slack requests on the same page** (#964');
    expect(rules).toContain('"overlaps"');
  });
});
