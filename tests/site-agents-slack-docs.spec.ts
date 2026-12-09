import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';

// #1008: on 8 Dec 2026 nearly every merge of a Slack pull request made the
// other open ones clash with `main`, because each appended to the same
// `**The Slack relay**` paragraph in AGENTS.md. The detail now lives in
// docs/agents/slack/, one file per feature; AGENTS.md keeps a short summary
// and one link line per file, in file-name order so new lines land apart.

const DIR = 'docs/agents/slack';
const LINK = /^- \[[^\]]+\]\(docs\/agents\/slack\/([a-z0-9-]+\.md)\)( \(#\d+(?:, #\d+)*\))?$/;
/**
 * The summary's prose length on #1008, exactly, so any growth fails. A
 * rewording that shortens it lowers this cap; never raise it.
 */
const MAX_PROSE = 585;
/** The lead of every paragraph moved out of AGENTS.md: none may come back. */
const LEADS = [
  '**Intake** (#920',
  '**Questions** (#921',
  '**Splitting, attachments, gates and progress**',
  '**Reminders, closing and stand-ins**',
  '**Late changes',
  '**A Slack request\'s Role ticket asks its Requester in the thread**',
  '**Approving each pull request**',
  '**Who must approve**',
  '**Needs changes** (#952',
  '**Preview reminders, stand-ins and It\'s live**',
  '**Status questions**',
  '**Running late** (#967',
  '**Slack requests are grilled**',
  '**Overlapping Slack requests**',
  '**Urgent Slack breakages**',
  '**Unanswered questions and Add something**',
  '**A late change waiting when the last ticket closes**',
  '**Nothing outside the chain**',
  "**`#web-pm`, the Project Manager's channel**",
  '**Handover and the Project Manager at any time**',
  '**The people list from `#web-pm`**',
  '**Alerts** (#373',
  '**Stale buttons come off**',
  '**A press too early**',
  '**Edited and deleted requests**',
];
/** One link line, title and ticket numbers included. */
const MAX_LINE = 160;

function summary() {
  const agents = readFileSync('AGENTS.md', 'utf8');
  const start = agents.indexOf('**The Slack relay**');
  expect(start, 'AGENTS.md has its Slack relay summary').toBeGreaterThan(-1);
  const end = agents.indexOf('\n\n**', start);
  const block = agents.slice(start, end < 0 ? undefined : end);
  const [prose, ...rest] = block.split('\n\n');
  const lines = rest.join('\n\n').split('\n').filter(Boolean);
  return { prose, lines };
}

test('the Slack summary in AGENTS.md stays short: one paragraph, then one link line per file', () => {
  const { prose, lines } = summary();
  expect(prose.includes('\n'), 'the summary is one paragraph').toBe(false);
  expect(prose.length, 'a new Slack feature adds a file in docs/agents/slack/, never words in the summary; a rewording must lower MAX_PROSE, never raise it').toBeLessThanOrEqual(MAX_PROSE);
  for (const line of lines) {
    expect(line, 'only link lines follow the summary').toMatch(LINK);
    expect(line.length, line).toBeLessThanOrEqual(MAX_LINE);
  }
});

test('the summary links every file in docs/agents/slack/, and nothing else, in file-name order', () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.md'));
  const linked = summary().lines.map((l) => l.match(LINK)?.[1]);
  expect(linked).toEqual([...files].sort());
  expect(readdirSync(DIR).filter((f) => !f.endsWith('.md')), 'only Markdown files').toEqual([]);
});

test('each file is one feature with a heading, and the old paragraphs are gone from AGENTS.md', () => {
  for (const f of readdirSync(DIR)) expect(readFileSync(`${DIR}/${f}`, 'utf8'), f).toMatch(/^# \S/);
  const agents = readFileSync('AGENTS.md', 'utf8');
  for (const lead of LEADS) expect(agents, lead).not.toContain(lead);
});

test('handoff.md and the Harness Developer’s run rules say a new Slack feature documents itself in its own file', () => {
  for (const path of ['docs/agents/handoff.md', '.github/agents/run-harness-developer.md']) {
    expect(readFileSync(path, 'utf8'), path).toContain('`docs/agents/slack/`');
  }
});
