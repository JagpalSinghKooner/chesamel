import { test, expect } from '@playwright/test';
import { evaluate, report, type PolicyInput } from '../.github/policy/policy.ts';
import { approvalRecord } from '../.github/policy/slack-approved.ts';
import { PR_MARK } from '../.github/agents/slack-approval.ts';
import { SLACK_PM_RULE, awaitsApproval, needsYou, slackPmRequest, slackPmWait, type CheckRun } from '../.github/agents/status-rules.ts';

// #957 (follow-up from #951): a pull request waiting for the Project
// Manager's own Approve press in Slack is listed under "Needs you" on the
// status issue, with a link, and drops off once pressed or the pull request
// closes (the Project Manager, 8 Dec 2026).

const SHA = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const BOT = 'chesamel-bot[bot]';

const base = (over: Partial<PolicyInput> = {}): PolicyInput => ({
  author: BOT,
  headSha: SHA,
  files: [{ filename: 'src/content/pages/about.md', status: 'modified' }],
  reviews: [],
  body: 'Ticket: #12',
  commitMessages: ['Change the about page (#12)'],
  isChangeRequest: false,
  ...over,
});

const policyRun = (summary: string, id = 1): CheckRun => ({ id, name: 'Policy check', status: 'completed', conclusion: 'failure', output: { summary } });
const summaryOf = (slack: PolicyInput['slack'], over: Partial<PolicyInput> = {}) => report(evaluate(base({ slack, ...over }))).summary;
const pm = (approvedBy: string | null) => ({ approvedBy, kinds: ['design' as const] });

const preview = (sha = SHA, at = '2026-12-08T09:30:00Z') => ({ user: { login: BOT }, body: `${PR_MARK.preview(sha)}\nPreview posted in the thread.`, created_at: at });

test.describe("Status issue: the Project Manager's Approve in Slack (#957)", () => {
  test("SLACK_PM_RULE is how the Policy check's summary names the Project Manager's Slack wait", () => {
    expect(summaryOf({ request: 40, approvedBy: 'Sam', pm: pm(null) })).toContain(SLACK_PM_RULE);
    expect(summaryOf({ request: 40, approvedBy: null })).not.toContain(SLACK_PM_RULE);
  });

  test('only a Policy check naming the wait costs a comments read', () => {
    expect(slackPmRequest([policyRun(summaryOf({ request: 40, approvedBy: 'Sam', pm: pm(null) }))])).toBe(40);
    expect(slackPmRequest([policyRun(summaryOf({ request: 40, approvedBy: null }))])).toBeNull();
    expect(slackPmRequest([])).toBeNull();
  });

  test('waiting for the press, with the Preview posted, is a wait since the Preview', () => {
    const runs = [policyRun(summaryOf({ request: 40, approvedBy: 'Sam', pm: pm(null) }))];
    expect(slackPmWait({ runs, sha: SHA, comments: [preview()] })).toEqual({ request: 40, since: '2026-12-08T09:30:00Z' });
  });

  test('waiting for both presses still waits for the Project Manager', () => {
    const runs = [policyRun(summaryOf({ request: 40, approvedBy: null, pm: pm(null) }))];
    expect(slackPmWait({ runs, sha: SHA, comments: [preview()] })).toEqual({ request: 40, since: '2026-12-08T09:30:00Z' });
  });

  test('no Preview posted for this head yet is no wait: there is nothing to press', () => {
    const runs = [policyRun(summaryOf({ request: 40, approvedBy: 'Sam', pm: pm(null) }))];
    expect(slackPmWait({ runs, sha: SHA, comments: [] })).toBeNull();
    expect(slackPmWait({ runs, sha: SHA, comments: [preview(OLD)] })).toBeNull();
    expect(slackPmWait({ runs, sha: SHA, comments: [{ ...preview(), user: { login: 'someone' } }] })).toBeNull();
  });

  test('pressed drops it off at once, before the Policy check runs again', () => {
    const runs = [policyRun(summaryOf({ request: 40, approvedBy: 'Sam', pm: pm(null) }))];
    const pressed = { user: { login: 'chesamel-records[bot]' }, body: approvalRecord({ sha: SHA, name: 'Jagpal', request: 40, as: ['project-manager'] }), created_at: '2026-12-08T10:00:00Z' };
    expect(slackPmWait({ runs, sha: SHA, comments: [preview(), pressed] })).toBeNull();
  });

  test("a wait for the Requester alone, a pass or a newer passing run isn't the Project Manager's", () => {
    expect(slackPmWait({ runs: [policyRun(summaryOf({ request: 40, approvedBy: null }))], sha: SHA, comments: [preview()] })).toBeNull();
    const pass = { id: 2, name: 'Policy check', status: 'completed', conclusion: 'success', output: { summary: 'No rule failed.' } };
    expect(slackPmWait({ runs: [policyRun(summaryOf({ request: 40, approvedBy: 'Sam', pm: pm(null) })), pass], sha: SHA, comments: [preview()] })).toBeNull();
    expect(slackPmWait({ runs: [], sha: SHA, comments: [preview()] })).toBeNull();
  });

  test('a risky-path wait is listed as your approval too, so both of your actions show', () => {
    const files = [{ filename: 'src/data/forms.ts', status: 'modified' as const }];
    const runs = [policyRun(summaryOf({ request: 40, approvedBy: 'Sam', pm: pm(null) }, { files }))];
    expect(awaitsApproval(runs)).toBe(true);
    expect(slackPmWait({ runs, sha: SHA, comments: [preview()] })).toEqual({ request: 40, since: '2026-12-08T09:30:00Z' });
  });

  test('Needs you names it with its request', () => {
    const text = needsYou([{ number: 77, title: 'Warmer about page', why: 'slack-approve', request: 40, pr: true, since: '2026-12-08T09:30:00Z' }]);
    expect(text).toContain('Needs you (1)');
    expect(text).toContain("- #77 Warmer about page: your Approve in Slack (request #40's thread), waiting since 8 Dec, 09:30 UTC");
  });
});
