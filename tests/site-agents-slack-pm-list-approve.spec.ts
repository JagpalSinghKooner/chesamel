// #1046 (ADR-0018 decision 3, amending ADR-0016 decision 15): the Project
// Manager's Approve press in #web-pm counts as their approval for their own
// list (PM_ONLY_PATHS: the gates, the Slack relay, URLs and redirects, forms
// and HubSpot, and a deleted or renamed page) too, on the head it was posted
// for. The #web-pm item for such a pull request carries the Approve button and
// its "For the Project Manager" text (else the files on their list), nothing
// tells them to approve on GitHub, and the status issue points to the press.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { BOT } from '../.github/agents/engine.ts';
import { PM_ACTION, PM_REPLY, approveValue, pmItemMessage, pmListOf, type PmItem } from '../.github/agents/slack-pm.ts';
import { approvedText, waitsText } from '../.github/agents/slack-approval.ts';
import { needsYou } from '../.github/agents/status-rules.ts';
import { pmApprovedBy, webPmApprovalRecord } from '../.github/policy/slack-approved.ts';
import { evaluate, report, type ChangedFile, type PolicyInput } from '../.github/policy/policy.ts';
import { onlyWaitsOnPmPress } from '../.github/policy/reuse.ts';

const SHA = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const REPO = 'JagpalSinghKooner/chesamel';
// #1131: the press's record is chesamel-records'.
const bot = (body: string) => ({ user: { login: 'chesamel-records[bot]' }, body });
const file = (filename: string, status: ChangedFile['status'] = 'modified'): ChangedFile => ({ filename, status });
const pr = (over: Partial<PolicyInput>): PolicyInput => ({ author: BOT, headSha: SHA, body: 'Ticket: #123', commitMessages: ['Work (#123)'], files: [], reviews: [], isChangeRequest: false, ...over });
/** The first name run.ts would hand evaluate(): the record read back for the head (pmApprovedBy). */
const pressedOn = (recordSha: string) => pmApprovedBy([bot(webPmApprovalRecord({ sha: recordSha, name: 'Jagpal' }))], SHA);

test.describe('the Policy check: their #web-pm record clears their list (#1046)', () => {
  const LIST = ['public/_redirects', 'src/data/forms.ts', '.github/workflows/ci.yml', 'site-agents/developer/role.md', 'AGENTS.md', 'worker/src/relay.ts'];

  test('only their list, a green Agent review and the record on the head: green, and the title says so', () => {
    for (const path of LIST) {
      const waiting = evaluate(pr({ files: [file(path)], agentReviewGreen: true }));
      expect(waiting.failures.map((f) => f.rule), path).toEqual(['risky-path']);
      const r = evaluate(pr({ files: [file(path)], agentReviewGreen: true, slackPmApproved: pressedOn(SHA) }));
      expect(r.conclusion, path).toBe('success');
      expect(r.slackCleared, path).toBe(true);
      expect(report(r).title, path).toBe("Passed: cleared by the Project Manager's Approve in Slack (#865)");
    }
  });

  test('a record on an older head still waits', () => {
    expect(pressedOn(OLD)).toBeNull();
    const r = evaluate(pr({ files: [file('public/_redirects')], agentReviewGreen: true, slackPmApproved: pressedOn(OLD) }));
    expect(r.failures.map((f) => f.rule)).toEqual(['risky-path']);
    expect(r.approvalOnly).toBe(true);
  });

  test('a deleted or renamed page clears the same way', () => {
    for (const f of [file('src/pages/old.astro', 'removed'), { filename: 'src/content/a.md', previous_filename: 'src/content/b.md', status: 'renamed' as const }]) {
      expect(evaluate(pr({ files: [f] })).failures.map((x) => x.rule)).toEqual(['risky-path']);
      expect(evaluate(pr({ files: [f], slackPmApproved: 'Jagpal' })).conclusion).toBe('success');
    }
  });

  test('their GitHub approval on the head keeps working', () => {
    const r = evaluate(pr({ files: [file('public/_redirects')], reviews: [{ user: 'JagpalSinghKooner', state: 'APPROVED', commit_id: SHA, submitted_at: '2026-12-09T10:00:00Z' }] }));
    expect(r.conclusion).toBe('success');
    expect(report(r).title).toBe('Passed: approved by, or opened by, the Project Manager');
  });

  test('their list beside a design token: the one press clears both', () => {
    const r = evaluate(pr({ files: [file('src/styles/theme.css'), file('public/_redirects')], slackPmApproved: 'Jagpal' }));
    expect(r.conclusion).toBe('success');
  });

  test('never cleared by the press: production-red, AI attribution, a missing Requester, slack-chain', () => {
    const base = { files: [file('public/_redirects')], agentReviewGreen: true, slackPmApproved: 'Jagpal' };
    expect(evaluate(pr({ ...base, productionRed: 9 })).failures.map((f) => f.rule)).toEqual(['production-red']);
    expect(evaluate(pr({ ...base, commitMessages: ['x\n\nCo-Authored-By: Claude <x@y>'] })).failures.map((f) => f.rule)).toEqual(['ai-attribution']);
    expect(evaluate(pr({ ...base, isChangeRequest: true })).failures.map((f) => f.rule)).toEqual(['requester']);
    expect(evaluate(pr({ ...base, slackChain: { request: 40, problem: 'it was never confirmed' } })).failures.map((f) => f.rule)).toEqual(['slack-chain']);
  });

  test('the risky-path wait names the press, never only GitHub', () => {
    const r = evaluate(pr({ files: [file('public/_redirects')] }));
    expect(r.failures[0].message).toContain('#web-pm');
  });

  test('run.ts reads the record whenever every wait left is one the press clears, their list included', () => {
    expect(onlyWaitsOnPmPress(evaluate(pr({ files: [file('public/_redirects')], agentReviewGreen: true })))).toBe(true);
    expect(onlyWaitsOnPmPress(evaluate(pr({ files: [file('src/styles/theme.css'), file('public/_redirects')] })))).toBe(true);
    expect(onlyWaitsOnPmPress(evaluate(pr({ files: [file('public/_redirects')], productionRed: 9 })))).toBe(false);
    expect(onlyWaitsOnPmPress(evaluate(pr({})))).toBe(false);
    expect(readFileSync('.github/policy/run.ts', 'utf8')).toMatch(/onlyWaitsOnPmPress\(evaluate\(input\)\)\)\s+input\.slackPmApproved = pmApprovedBy\(/);
  });

  test("the record's own words say it counts for their list too, in both copies", () => {
    const record = webPmApprovalRecord({ sha: SHA, name: 'Jagpal' });
    expect(record).not.toMatch(/GitHub approval/);
    expect(record).toContain('their list too');
    expect(readFileSync('.github/agents/slack-approved.ts', 'utf8')).toBe(readFileSync('.github/policy/slack-approved.ts', 'utf8'));
  });
});

test.describe('the #web-pm item for their list (#1046)', () => {
  const item: PmItem = { kind: 'pr-waiting', number: 88, pr: true, title: 'Redirects', repo: REPO, approveSha: SHA };
  const buttons = (i: PmItem) => (pmItemMessage(i).blocks.find((b) => (b as { type: string }).type === 'actions') as { elements: { action_id: string; value: string }[] } | undefined)?.elements ?? [];

  test('pmListOf: the body\'s "For the Project Manager" section, else the files on their list', () => {
    const body = '## For the Project Manager\n\nThis moves two old addresses to the new page.\nNothing to do by hand.\n\nTicket: #61\n\nWhat changed.\n\n## Handoff\n\nx';
    expect(pmListOf(body, ['public/_redirects'])).toEqual({ summary: 'This moves two old addresses to the new page.\nNothing to do by hand.', files: ['public/_redirects'] });
    expect(pmListOf('## For the Project Manager\n\nShort.\n\n## Follow-ups\n\nNone', ['a'])?.summary).toBe('Short.');
    expect(pmListOf('Ticket: #61\n\nNo section.', ['public/_redirects', 'urls/x.json'])).toEqual({ summary: null, files: ['public/_redirects', 'urls/x.json'] });
    expect(pmListOf('## For the Project Manager\n\nAnything', [])).toBeNull();
  });

  test('it carries Approve for the head it was posted for, and quotes their summary', () => {
    const i = { ...item, list: { summary: 'This moves two old addresses.', files: ['public/_redirects'] } };
    expect(buttons(i).map((b) => [b.action_id, b.value])).toEqual([[PM_ACTION.approve, approveValue(88, SHA)]]);
    const text = pmItemMessage(i).text;
    expect(text).toContain('>This moves two old addresses.');
    expect(text).toContain('your list');
    expect(text).not.toMatch(/GitHub/);
    expect(pmItemMessage(i).metadata.event_payload).toEqual({ kind: 'pr-waiting', number: 88, pr: true, sha: SHA });
  });

  test('with no summary it lists the files on their list', () => {
    const text = pmItemMessage({ ...item, list: { summary: null, files: ['public/_redirects', 'src/data/forms.ts'] } }).text;
    expect(text).toContain('`public/_redirects`');
    expect(text).toContain('`src/data/forms.ts`');
    expect(text).not.toMatch(/GitHub/);
  });

  test("the Approve reply never sends them to GitHub", () => {
    expect(PM_REPLY.approved(88, 'The Policy check runs again.')).not.toMatch(/GitHub/);
    expect(Object.keys(PM_REPLY)).not.toContain('pmList');
  });

  test("a Slack request's thread is told the Project Manager's Approve, never GitHub", () => {
    const none = { needed: false, kinds: [] };
    expect(waitsText({ name: 'Sam', change: 'repair', pm: none, pmList: true })).not.toMatch(/GitHub/);
    expect(waitsText({ name: 'Sam', change: 'repair', pm: none, pmList: true })).toContain("the Project Manager's Approve");
    expect(approvedText({ name: 'Sam', requesterDone: true, pmDone: true, pmList: true })).not.toMatch(/GitHub/);
    expect(approvedText({ name: 'Sam', requesterDone: true, pmDone: true, pmList: false })).toBe('Approved, thank you.');
  });

  test('no post or reply tells the Project Manager to approve on GitHub', () => {
    for (const path of ['.github/agents/slack-pm.ts', '.github/agents/slack-pm-post.ts', '.github/agents/slack-pm-receive.ts', '.github/agents/pr-check-apply.ts', '.github/agents/slack-approval.ts', '.github/agents/slack-undo-run.ts', '.github/agents/slack-people.ts', '.github/agents/skills-update.ts']) {
      const src = readFileSync(path, 'utf8');
      for (const words of ['approve on GitHub', 'approve it on GitHub', 'needs your GitHub approval', 'needs their GitHub approval', 'your GitHub approval too', 'approval there as well', 'waits for your GitHub approval', 'pmGitHub'])
        expect(src, `${path}: ${words}`).not.toContain(words);
    }
  });
});

test.describe('the status issue points to the press (#1046)', () => {
  test('a wait on their list reads "your Approve in #web-pm (your list)"', () => {
    const text = needsYou([{ number: 14, title: 'Redirects', why: 'approval', pr: true, since: '2026-12-09T09:00:00Z' }]);
    expect(text).toContain('- #14 Redirects: your Approve in #web-pm (your list), waiting since 9 Dec, 09:00 UTC');
    expect(text).not.toMatch(/GitHub/);
  });
});
