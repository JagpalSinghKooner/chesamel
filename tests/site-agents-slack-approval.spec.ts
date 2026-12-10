// #950 (part (a) of #19; ADR-0016 decision 15, Q1 on #19, Q1 and Q2 on #950):
// the Coordinator's check of each Slack request's pull request, its Preview
// post with Approve and Needs changes, the "Approved in Slack" record the
// `Policy check` waits for, the Coordinator's own send-back cap and its Diary
// entry. Pure rules from .github/agents/slack-approval.ts and
// .github/policy/slack-approved.ts, and the workflows that run them.

import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import {
  MAX_PR_SEND_BACKS,
  PREVIEW_ACTION,
  PREVIEW_REPLY,
  PR_MARK,
  isPreviewAction,
  isSlackRequest,
  onlyText,
  parsePreviewAction,
  prSendBackAllowed,
  previewMessage,
  previewStep,
  previewValue,
  quietText,
  sendBackComment,
  sendBackFeedback,
  sendBackSha,
} from '../.github/agents/slack-approval.ts';
import { approvalRecord, approvedBy, approvedMark, isSlackRequest as policyIsSlackRequest } from '../.github/policy/slack-approved.ts';
import { APPROVAL_ONLY_MARKER, AWAITS_REVIEW_MARKER, AWAITS_SLACK_MARKER, evaluate, report, type PolicyInput } from '../.github/policy/policy.ts';
import { AWAITS_SLACK_MARKER as STATUS_SLACK_MARKER, awaitsApproval, checkState } from '../.github/agents/status-rules.ts';
import { BOT, KINDS, PROJECT_MANAGER, payloadProblem } from '../.github/agents/engine.ts';
import { MODES, coordinatorTools, measures, parseOutput } from '../.github/agents/coordinator-rules.ts';
import { WAITING_WORKFLOWS } from '../.github/agents/usage-limit.ts';

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const URL = 'https://0123abcd.chesamel.pages.dev';
const yml = (path: string) => parse(readFileSync(path, 'utf8'));

const base = (over: Partial<PolicyInput> = {}): PolicyInput => ({
  author: BOT,
  headSha: SHA,
  body: 'Ticket: #12',
  commitMessages: ['Change the hero (#12)'],
  files: [{ filename: 'src/content/pages/about.md', status: 'modified' }],
  reviews: [],
  isChangeRequest: false,
  ...over,
});

test.describe('the Policy check waits for "Approved in Slack" (decision 15)', () => {
  test('a Slack request\'s pull request with no record on its head waits, approval only', () => {
    const result = evaluate(base({ slack: { request: 40, approvedBy: null } }));
    expect(result.conclusion).toBe('failure');
    expect(result.failures.map((f) => f.rule)).toEqual(['slack-approval']);
    expect(result.approvalOnly).toBe(true);
    const out = report(result);
    expect(out.title).toBe('Waiting for Approve in Slack (approval only)');
    expect(out.summary).toContain(APPROVAL_ONLY_MARKER);
    expect(out.summary).toContain(AWAITS_SLACK_MARKER);
    expect(out.summary).not.toContain(AWAITS_REVIEW_MARKER);
    expect(out.summary).toContain('Slack request #40');
  });

  test('the record on its head passes it, and the summary names who approved', () => {
    const result = evaluate(base({ slack: { request: 40, approvedBy: 'Sam' } }));
    expect(result.conclusion).toBe('success');
    expect(report(result).summary).toContain('Approved in Slack by Sam');
  });

  test('neither a green Agent review nor the Project Manager\'s GitHub approval clears it', () => {
    const approved = [{ user: PROJECT_MANAGER, state: 'APPROVED', commit_id: SHA, submitted_at: '2026-12-08T10:00:00Z' }];
    for (const over of [{ agentReviewGreen: true }, { reviews: approved }]) {
      const result = evaluate(base({ ...over, slack: { request: 40, approvedBy: null } }));
      expect(result.failures.map((f) => f.rule)).toEqual(['slack-approval']);
    }
  });

  test('beside the Project Manager\'s list it waits for them, with no Slack marker', () => {
    const result = evaluate(base({ files: [{ filename: 'public/_redirects', status: 'modified' }], slack: { request: 40, approvedBy: null } }));
    const out = report(result);
    expect(out.title).toBe("Waiting for the Project Manager's approval (approval only)");
    expect(out.summary).not.toContain(AWAITS_SLACK_MARKER);
  });

  test('beside a wait a review clears, both markers', () => {
    const out = report(evaluate(base({ files: [{ filename: 'GLOSSARY.md', status: 'modified' }], slack: { request: 40, approvedBy: null } })));
    expect(out.title).toBe('Waiting for Approve in Slack (approval only)');
    expect(out.summary).toContain(AWAITS_SLACK_MARKER);
    expect(out.summary).toContain(AWAITS_REVIEW_MARKER);
  });

  test('beside AI attribution it is no longer approval only', () => {
    const result = evaluate(base({ body: 'Ticket: #12\n\nGenerated with Claude Code', slack: { request: 40, approvedBy: null } }));
    expect(result.approvalOnly).toBe(false);
  });

  test('any other pull request reads as before', () => {
    for (const over of [{}, { files: [{ filename: 'GLOSSARY.md', status: 'modified' as const }] }, { files: [{ filename: 'public/_redirects', status: 'modified' as const }] }]) {
      expect(report(evaluate(base({ ...over, slack: null })))).toEqual(report(evaluate(base(over))));
      expect(report(evaluate(base(over))).summary).not.toContain(AWAITS_SLACK_MARKER);
    }
  });
});

test.describe('the record (slack-approved.ts)', () => {
  const record = approvalRecord({ sha: SHA, name: 'Sam', request: 40 });

  test('opens with its marker, then "Approved in Slack by <first name>"', () => {
    const [mark, line] = record.split('\n');
    expect(mark).toBe(approvedMark(SHA));
    expect(line).toBe('Approved in Slack by Sam');
    expect(() => approvalRecord({ sha: 'abc', name: 'Sam', request: 40 })).toThrow();
  });

  test('counts only chesamel-records\' (#1131), and only for the head it names', () => {
    const RECORDS = 'chesamel-records[bot]';
    expect(approvedBy([{ user: { login: RECORDS }, body: record }], SHA)).toBe('Sam');
    expect(approvedBy([{ user: { login: RECORDS }, body: record }], OTHER)).toBeNull();
    expect(approvedBy([{ user: { login: BOT }, body: record }], SHA)).toBeNull();
    expect(approvedBy([{ user: { login: 'someone' }, body: record }], SHA)).toBeNull();
    expect(approvedBy([{ user: { login: PROJECT_MANAGER }, body: record }], SHA)).toBeNull();
    expect(approvedBy([{ user: { login: RECORDS }, body: `quoted:\n${record}` }], SHA)).toBeNull();
    expect(approvedBy([], SHA)).toBeNull();
  });

  test('a name can\'t forge a marker or mention anyone', () => {
    const odd = approvalRecord({ sha: SHA, name: '<!-- x --> @someone', request: 40 });
    expect(odd.split('\n')[1]).not.toContain('<!--');
    expect(odd).not.toMatch(/@someone/);
  });

  test('a Slack request is a slack-request chesamel-records opened (#1247), in both copies', () => {
    for (const is of [isSlackRequest, policyIsSlackRequest]) {
      expect(is({ labels: ['slack-request'], author: 'chesamel-records[bot]' })).toBe(true);
      expect(is({ labels: ['slack-request'], author: BOT })).toBe(false);
      expect(is({ labels: ['slack-request'], author: PROJECT_MANAGER })).toBe(false);
      expect(is({ labels: ['change-request'], author: 'chesamel-records[bot]' })).toBe(false);
      expect(is(null)).toBe(false);
    }
  });
});

test.describe('the status issue', () => {
  const policy = (summary: string) => [{ id: 1, name: 'Policy check' as const, status: 'completed', conclusion: 'failure', output: { summary } }];

  test('a Slack wait shows as waiting for Slack, never under Needs you', () => {
    const runs = policy(report(evaluate(base({ slack: { request: 40, approvedBy: null } }))).summary);
    expect(checkState(runs as never, 'Policy check')).toBe('⏸ waiting for Slack');
    expect(awaitsApproval(runs as never)).toBe(false);
  });

  test('its marker is the Policy check\'s', () => {
    expect(STATUS_SLACK_MARKER).toBe(AWAITS_SLACK_MARKER);
  });
});

test.describe('the Preview post (Q1 on #19)', () => {
  const m = previewMessage({ pr: 77, sha: SHA, url: URL, part: 'Change the hero <b> @team' });

  test('names the part and links its Preview', () => {
    expect(m.text).toContain(URL);
    expect(JSON.stringify(m.blocks)).toContain(`<${URL}|open the Preview>`);
    expect(JSON.stringify(m.blocks)).toContain('&lt;b&gt;');
    expect(JSON.stringify(m.blocks)).not.toMatch(/@team/);
  });

  test('Approve and Needs changes, each naming the pull request and its head', () => {
    const actions = (m.blocks as { type: string; elements?: { action_id: string; value: string; text: { text: string } }[] }[]).find((b) => b.type === 'actions')!;
    expect(actions.elements!.map((e) => [e.action_id, e.text.text, e.value])).toEqual([
      [PREVIEW_ACTION.approve, 'Approve', previewValue(77, SHA)],
      [PREVIEW_ACTION.changes, 'Needs changes', previewValue(77, SHA)],
    ]);
  });

  test('only a commit\'s own Preview and a full head', () => {
    expect(() => previewMessage({ pr: 77, sha: SHA, url: 'https://chesamel.pages.dev', part: 'x' })).toThrow();
    expect(() => previewMessage({ pr: 77, sha: 'abc', url: URL, part: 'x' })).toThrow();
  });
});

test.describe('a Preview button click (decision 15)', () => {
  const approve = { id: PREVIEW_ACTION.approve, value: previewValue(77, SHA) };
  const pr = { open: true, head: SHA, request: 40, previewPosted: true, approved: false };
  const step = (over: Partial<Parameters<typeof previewStep>[0]> = {}) =>
    previewStep({ request: 40, action: approve, user: 'U1', requester: 'U1', requesterName: 'Sam', pr, ...over });

  test('reads only the two Preview buttons', () => {
    expect(parsePreviewAction(approve)).toEqual({ kind: 'approve', pr: 77, sha: SHA });
    expect(parsePreviewAction({ id: 'request_confirm', value: '40:1' })).toBeNull();
    expect(parsePreviewAction({ id: PREVIEW_ACTION.approve, value: '77:abc' })).toBeNull();
    expect(isPreviewAction({ id: PREVIEW_ACTION.changes })).toBe(true);
    expect(isPreviewAction({ id: 'request_confirm' })).toBe(false);
    expect(isPreviewAction(undefined)).toBe(false);
  });

  test('the Requester\'s Approve on the posted head approves it', () => {
    expect(step()).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['requester'] });
  });

  test('anyone else gets "only <first name> can approve this", privately', () => {
    expect(step({ user: 'U2' })).toEqual({ do: 'private', text: onlyText('Sam') });
    expect(onlyText('Sam')).toBe('only Sam can approve this');
    expect(step({ user: 'U2', action: { id: PREVIEW_ACTION.changes, value: previewValue(77, SHA) } }).do).toBe('private');
  });

  test('a replaced Preview, a closed pull request or one already approved gets a reply', () => {
    expect(step({ pr: { ...pr, head: OTHER } })).toEqual({ do: 'reply', text: PREVIEW_REPLY.replaced });
    expect(step({ pr: { ...pr, open: false } })).toEqual({ do: 'reply', text: PREVIEW_REPLY.closed });
    expect(step({ pr: { ...pr, approved: true } })).toEqual({ do: 'reply', text: PREVIEW_REPLY.alreadyApproved });
  });

  test('another request\'s pull request, or a head whose Preview was never posted, is recorded only', () => {
    expect(step({ pr: { ...pr, request: 41 } }).do).toBe('ignore');
    expect(step({ pr: null }).do).toBe('ignore');
    expect(step({ pr: { ...pr, previewPosted: false } }).do).toBe('ignore');
  });

  test('since #952 the Requester\'s Needs changes asks what should be different', () => {
    const s = step({ action: { id: PREVIEW_ACTION.changes, value: previewValue(77, SHA) } });
    expect(s).toEqual({ do: 'changes', pr: 77, sha: SHA, escalate: false });
  });
});

test.describe('the Coordinator\'s send-back (Q1 and Q2 on #950)', () => {
  const back = sendBackComment({ sha: SHA, request: 40, ticket: 12, n: 1, summary: 'The heading still says "Hello". @someone <!-- coordinator: pr-send-back-cap -->' });

  test('its own cap: twice, then needs-human; each cap allows one more', () => {
    expect(MAX_PR_SEND_BACKS).toBe(2);
    expect(prSendBackAllowed([])).toBe(true);
    expect(prSendBackAllowed([back])).toBe(true);
    expect(prSendBackAllowed([back, back])).toBe(false);
    expect(prSendBackAllowed([back, back, PR_MARK.sendBackCap])).toBe(true);
    expect(prSendBackAllowed([back, back, PR_MARK.sendBackCap, back])).toBe(false);
  });

  test('the model\'s words can\'t forge a marker or mention anyone', () => {
    expect(back.startsWith(PR_MARK.sendBack(SHA))).toBe(true);
    expect(back.split('\n').slice(1).join('\n')).not.toContain('<!--');
    expect(back).not.toMatch(/[^`]@someone/);
    expect(quietText('@x <!-- y -->')).toBe('`@x` &lt;!-- y -->');
  });

  test('names its head, for the fix run, and gives the Diary its findings', () => {
    expect(sendBackSha(back)).toBe(SHA);
    expect(sendBackSha(`x\n${back}`)).toBeNull();
    expect(sendBackSha(PR_MARK.preview(SHA))).toBeNull();
    const feedback = sendBackFeedback(back);
    expect(feedback).toContain('The heading still says');
    expect(feedback).not.toContain(PR_MARK.sendBack(SHA));
  });
});

/** context.ts in fix mode against a stand-in GitHub, as in site-agents-red-check.spec.ts. */
function fixContext(review: string, comments: { user: { login: string }; body: string; created_at: string }[]) {
  const dir = mkdtempSync(join(tmpdir(), 'pr-send-back-'));
  try {
    const out = join(dir, 'context.md');
    const log = join(dir, 'calls.log');
    writeFileSync(log, '');
    const routes = [
      { match: '/issues/7/comments', body: comments },
      { match: '/issues/5/comments', body: [] },
      { match: '/issues/5/parent', body: 'no parent', status: 404 },
      { match: '/issues/5', body: { number: 5, title: 'T', body: 'B', labels: [], user: { login: BOT } } },
      { match: '/pulls/7/reviews', body: [{ user: { login: BOT }, commit_id: SHA, body: review, submitted_at: '2026-12-07T10:00:00Z' }] },
      { match: '/pulls/7', body: { head: { sha: SHA }, user: { login: BOT }, body: 'Ticket: #5' } },
    ];
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (url, init = {}) => {
  appendFileSync(${JSON.stringify(log)}, (init.method ?? 'GET') + ' ' + url + '\\n');
  const r = routes.find((r) => url.includes(r.match));
  if (!r) return new Response('not stubbed', { status: 404 });
  const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
  return new Response(text, { status: r.status ?? 200, headers: { 'content-type': typeof r.body === 'string' ? 'text/plain' : 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve('.github/agents/context.ts')], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'bot', TICKET: '5', ROLE: 'developer', MODE: 'fix', PR_NUMBER: '7', BRANCH: '5-x', OUT: out },
      encoding: 'utf8',
    });
    let text = '';
    try {
      text = readFileSync(out, 'utf8');
    } catch {}
    return { status: res.status, out: `${res.stdout}${res.stderr}`, text, calls: readFileSync(log, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe('a fix run started by the send-back reads it as its input (Q1 on #950)', () => {
  const PASSED = '## Agent review: passed\n\nLooks right.';
  const back = sendBackComment({ sha: SHA, request: 40, ticket: 5, n: 1, summary: 'The heading still says "Hello", the Request Summary says "Welcome".' });
  const at = '2026-12-07T11:00:00Z';

  test('after a passed review, the send-back of this head is the input', () => {
    const r = fixContext(PASSED, [{ user: { login: BOT }, body: back, created_at: at }]);
    expect(r.status, r.out).toBe(0);
    expect(r.text).toContain('the Request Summary says "Welcome"');
    expect(r.text).toContain("the Coordinator's check against the Slack request sent it back (#950)");
    expect(r.text).not.toContain(PR_MARK.sendBack(SHA));
  });

  test("another head's send-back, or anyone else's comment, leaves the review as the input", () => {
    const old = sendBackComment({ sha: OTHER, request: 40, ticket: 5, n: 1, summary: 'Old.' });
    const r = fixContext(PASSED, [
      { user: { login: BOT }, body: old, created_at: at },
      { user: { login: 'someone' }, body: back, created_at: at },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.text).toContain('Looks right.');
    expect(r.text).not.toContain('sent it back (#950)');
  });

  test('a review that did not pass is the input as before, and the comments are never read', () => {
    const r = fixContext('## Agent review: sent back\n\nFix the heading.', [{ user: { login: BOT }, body: back, created_at: at }]);
    expect(r.status, r.out).toBe(0);
    expect(r.text).toContain('Fix the heading.');
    expect(r.text).not.toContain('sent it back (#950)');
    expect(r.calls).not.toContain('/issues/7/comments');
  });
});

test.describe('kind slack-check and mode pr-check', () => {
  test('only chesamel-bot sends slack-check, with the ticket and the pull request', () => {
    expect(KINDS).toContain('slack-check');
    expect(payloadProblem({ kind: 'slack-check', ticket: 12, actor: BOT, message: '77' })).toBeNull();
    expect(payloadProblem({ kind: 'slack-check', ticket: 12, actor: PROJECT_MANAGER, message: '77' })).toContain('only');
    expect(payloadProblem({ kind: 'slack-check', ticket: null, actor: BOT, message: '77' })).toContain('needs a ticket');
    expect(payloadProblem({ kind: 'slack-check', ticket: 12, actor: BOT, message: 'seventy' })).toContain('pull request');
  });

  test('a pull request\'s check answers match, mismatch or blocked, with no ticket and no related', () => {
    const ok = (o: object) => parseOutput(JSON.stringify({ summary: 'Checked /about/ on its Preview.', tickets: [], ...o }), 'pr-check', []);
    expect(ok({ action: 'match' }).ok).toBe(true);
    expect(ok({ action: 'mismatch' }).ok).toBe(true);
    expect(ok({ action: 'blocked', blocked: { step: 'Look at the Preview', error: 'refused' } }).ok).toBe(true);
    expect(ok({ action: 'split' }).ok).toBe(false);
    expect(ok({ action: 'mismatch', related: [{ ticket: 3, note: 'x' }] }).ok).toBe(false);
    const ticket = { key: 'fix', role: 'developer', title: 'x', body: '## What to build\n\n## Settled decisions\n\n## Acceptance criteria\n', blockedBy: [], sentBack: 0 };
    expect(ok({ action: 'mismatch', tickets: [ticket] }).ok).toBe(false);
  });

  test('it measures a Preview, as check does', () => {
    expect(MODES).toContain('pr-check');
    expect(measures('pr-check')).toBe(true);
    expect(coordinatorTools('pr-check').allowed).toEqual(coordinatorTools('check').allowed);
  });

  test('it waits for the usage limit as the other modes do', () => {
    expect(WAITING_WORKFLOWS['role-coordinator.yml']).toContain('pr-check');
  });
});

test.describe('the workflows', () => {
  test('role-coordinator.yml runs pr-check and starts a send-back\'s fix round with its own token only', () => {
    const wf = yml('.github/workflows/role-coordinator.yml');
    expect(wf.on.workflow_dispatch.inputs.mode.options).toContain('pr-check');
    expect(wf.jobs.work.permissions).toEqual({ checks: 'read' });
    expect(wf.jobs.work.outputs.head).toContain('steps.context.outputs.head');
    const context = wf.jobs.work.steps.find((s: { id?: string }) => s.id === 'context');
    expect(context.run).toContain('pr-check-context.ts');
    const closeout = wf.jobs.apply.steps.find((s: { id?: string }) => s.id === 'closeout');
    expect(closeout.run).toContain('pr-check-apply.ts');
    expect(closeout.env.HEAD).toContain('needs.work.outputs.head');
    expect(closeout.env.PREVIEW).toContain('needs.work.outputs.preview');
    expect(wf.jobs.apply.outputs.fix).toContain('steps.closeout.outputs.fix');
    const fix = wf.jobs['fix-round'];
    expect(fix.permissions).toEqual({ actions: 'write' });
    expect(fix.environment).toBeUndefined();
    expect(fix.steps[0].uses).toMatch(/^JagpalSinghKooner\/chesamel\/\.github\/actions\/gh-api-limit@[0-9a-f]{40}$/); // #1173
    expect(fix.steps[1].run).toContain('-f mode=fix');
    expect(fix.steps[1].run).toContain('^role-[a-z-]+\\.yml$');
  });

  test('the dispatcher\'s slack job may start policy.yml, and nothing more', () => {
    const job = yml('.github/workflows/dispatcher.yml').jobs.slack;
    expect(job.permissions).toEqual({ actions: 'write' });
    expect(job.steps.find((s: { run?: string }) => s.run?.includes('slack-receive.ts')).env.JOB_TOKEN).toBe('${{ github.token }}');
  });

  test('diary.yml records a send-back chesamel-bot posts on a pull request', () => {
    const job = yml('.github/workflows/diary.yml').jobs.record;
    expect(job.if).toContain("github.event.comment.user.login == 'chesamel-bot[bot]'");
    expect(job.if).toContain("startsWith(github.event.comment.body, '<!-- coordinator: pr-send-back ')");
  });

  test('the new scripts parse', () => {
    for (const f of ['pr-check-context.ts', 'pr-check-apply.ts', 'slack-receive.ts', 'verdict.ts', 'dispatch.ts', 'diary-run.ts', 'context.ts']) {
      execFileSync(process.execPath, ['--check', `.github/agents/${f}`]);
    }
    execFileSync(process.execPath, ['--check', '.github/policy/run.ts']);
  });
});
