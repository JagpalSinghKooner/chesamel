// #965 (ADR-0016 decision 36, Q30): an urgent Slack breakage (the site
// broken, legal, losing business; never the word "urgent" alone, never a
// typo) opens its Role tickets with priority:high and pings the Project
// Manager in #web-pm. Rules in .github/agents/slack-urgent.ts.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { URGENT_PRIORITY, pmChannel, pmSlackId, urgentPing, urgentProblems } from '../.github/agents/slack-urgent.ts';
import { parseOutput } from '../.github/agents/coordinator-rules.ts';
import { PRIORITIES } from '../.github/agents/engine.ts';
import { parseChannels, parsePeople } from '../.github/agents/slack-intake.ts';

const BODY = '## What to build\n\nFix it.\n\n## Settled decisions\n\n- As asked.\n\n## Acceptance criteria\n\n- [ ] Done\n';
const ticket = { key: 'fix', role: 'developer', title: 'Contact form sends again', body: BODY, blockedBy: [], sentBack: 0, change: 'repair' };
const answer = (o: Record<string, unknown>) => JSON.stringify({ summary: 'Why.', tickets: [], ...o });

test.describe("the Coordinator's answer (#965)", () => {
  test("only a Slack request's split is urgent, with a plain why", () => {
    const split = (urgent: unknown, slack = true) => parseOutput(answer({ action: 'split', tickets: slack ? [ticket] : [{ ...ticket, change: undefined }], urgent }), 'split', [], { slack });
    expect(split({ why: 'The contact form fails for everyone, so enquiries are lost.' }).ok).toBe(true);
    expect(split({ why: '' }).ok).toBe(false);
    expect(split({ why: 'x'.repeat(301) }).ok).toBe(false);
    expect(split({ why: 'Broken.', level: 'high' }).ok).toBe(false);
    expect(split({ why: 'Broken.' }, false).ok).toBe(false);
    expect(parseOutput(answer({ action: 'ask', urgent: { why: 'Broken.' } }), 'split', [], { slack: true }).ok).toBe(false);
    expect(urgentProblems(undefined, 'split', false)).toEqual([]);
  });

  test('the answer schema carries urgent, and the run rules say a typo never is', () => {
    const schema = JSON.parse(readFileSync('.github/agents/coordinator-output.schema.json', 'utf8'));
    expect(schema.properties.urgent.required).toEqual(['why']);
    const rules = readFileSync('.github/agents/run-coordinator.md', 'utf8');
    expect(rules).toContain('**Urgent** (#965');
    expect(rules).toContain('A typo is never urgent');
    expect(rules).toContain('never the word "urgent" alone');
  });
});

test.describe('jumping the queue and the ping (#965)', () => {
  test('the tickets open with the high priority the dispatcher starts first', () => {
    expect(URGENT_PRIORITY).toBe(PRIORITIES[0]);
  });

  test("the ping goes to #web-pm and @mentions the Project Manager's Slack member", () => {
    const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
    const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
    expect(pmChannel(channels)?.name).toBe('web-pm');
    expect(pmSlackId(people)).toBe('U0CQALB9XJM');
    expect(pmSlackId([])).toBeNull();
  });

  test('the ping says why, in plain words, and links the request', () => {
    const text = urgentPing({ request: 42, name: 'Priya', channel: 'web-fixes', why: 'The contact form fails, so <enquiries> are lost.', link: 'https://github.com/o/r/issues/42', pm: 'U0PM', count: 2, waits: false });
    expect(text).toBe(
      '<@U0PM> Urgent request from Priya in #web-fixes: The contact form fails, so &lt;enquiries&gt; are lost. Its 2 tickets are high priority, so they start first. https://github.com/o/r/issues/42',
    );
    expect(urgentPing({ request: 42, name: 'Priya', channel: 'web-design', why: 'Broken.', link: 'L', pm: null, count: 1, waits: true })).toBe(
      'Urgent request from Priya in #web-design: Broken. Its one ticket is high priority, so it starts first. It also waits for your go-ahead before work starts. L',
    );
  });

  test('the apply step labels every ticket of an urgent split and pings after the split', () => {
    const src = readFileSync('.github/agents/coordinator-apply.ts', 'utf8');
    const open = src.slice(src.indexOf('async function open('), src.indexOf('async function tellRelated'));
    expect(open).toContain('...(slack?.priority ? [slack.priority] : [])');
    const split = src.slice(src.indexOf('async function slackSplit('), src.indexOf('async function lateSplit('));
    expect(split).toContain('priority');
    expect(split).toContain('pingUrgent(');
    expect(src).toContain('async function pingUrgent(');
  });
});
