// #1182 (ADR-0019 decision 12, finding H6 on #1134): the run summary and log
// of the dispatcher's `slack` job are public, so they carry ids, the kind and
// the outcome of each Slack event, never the message's words or a file's
// name. The request issue keeps the words (ADR-0016 decision 2).

import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { slackSummary, type SlackPayload } from '../.github/agents/slack-rules.ts';

const WORDS = 'Please change the Eastleigh office hours to nine till five ```\n## A heading';
const SECRET_BITS = ['Eastleigh', 'office hours', 'nine till five', '## A heading'];

function payload(slack: Partial<SlackPayload['slack']> = {}, message = WORDS): SlackPayload {
  return {
    kind: 'slack',
    actor: 'chesamel-slack',
    message,
    slack: { channel: 'C0CQEP3738U', thread: '1765100000.000100', user: 'U0CQALB9XJM', files: ['F0ABC123'], reply: false, ...slack },
  } as SlackPayload;
}

test.describe('#1182: no Slack words in the slack job summary', () => {
  const cases: [string, SlackPayload, RegExp][] = [
    ['a new request', payload(), /a new request/],
    ['a reply', payload({ reply: true }), /a reply in a request thread/],
    ['a button click', payload({ reply: true, action: { id: 'summary-confirm', value: '12' } }), /a button click \(`summary-confirm`\)/],
    ['an edit', payload({ change: 'edited' }), /an edit of a message/],
    ['a deletion', payload({ change: 'deleted' }, ''), /a deletion of a message/],
    ['a #web-pm message', payload({ channel: 'C0CQ4R2MXMZ' }), /a new request/],
  ];

  for (const [name, p, kind] of cases) {
    test(`${name}: ids, kind and outcome only`, () => {
      const text = slackSummary(p, '#12: replied "Thanks"');
      for (const bit of SECRET_BITS) expect(text, bit).not.toContain(bit);
      expect(text).not.toMatch(/as data/);
      expect(text).not.toContain('```');
      expect(text).toMatch(kind);
      expect(text).toContain(`\`${p.slack.channel}\``);
      expect(text).toContain(`\`${p.slack.thread}\``);
      expect(text).toContain(`\`${p.slack.user}\``);
      expect(text).toContain('`F0ABC123`');
      expect(text).toContain('#12: replied "Thanks"');
    });
  }

  test('slack-rules.ts keeps no helper that writes the words', () => {
    const src = readFileSync('.github/agents/slack-rules.ts', 'utf8');
    expect(src).not.toMatch(/p\.message/);
    expect(src).not.toMatch(/as data:/);
  });

  test('slack-receive.ts writes its summary only through slackSummary() or the "Ignored" line', () => {
    const src = readFileSync('.github/agents/slack-receive.ts', 'utf8');
    const calls = [...src.matchAll(/^\s*summary\((.*)\);\s*$/gm)].map((m) => m[1]);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c, c).toMatch(/^slackSummary\(p, outcome\)$|^`## Slack message \(#863\)\\n\\nIgnored: \$\{problem\}`$/);
  });

  test('no log line in a Slack script writes the message or a file name', () => {
    const files = readdirSync('.github/agents').filter((f) => /^slack.*\.ts$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const src = readFileSync(`.github/agents/${f}`, 'utf8');
      const logs = [...src.matchAll(/(?:console\.(?:log|warn|error|info)|\bsummary|\bsay)\(([\s\S]*?)\);/g)].map((m) => m[1]);
      for (const l of logs) {
        expect(l, `${f}: ${l}`).not.toMatch(/\bp\.message\b|\bwords\b|\bc\.name\b|\bf\.name\b|\.tooBig\b/);
      }
    }
  });
});
