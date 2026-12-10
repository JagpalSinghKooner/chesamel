// #951 (part (b) of #19; ADR-0016 decision 15, Q2 on #19): the merge rules.
// `content` and `repair` pull requests clear the `Policy check` on the
// Requester's Approve record; `design`, `layout`, `seo` and strict requests
// also need the Project Manager's own Approve press in Slack; the Project
// Manager's list waits for that press too (#1046; before it, their GitHub
// approval). The thread is told in
// plain words what each one waits for. Pure rules from
// .github/policy/slack-approved.ts, .github/policy/policy.ts and
// .github/agents/slack-approval.ts, and the scripts that use them.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
  CHANGE_KINDS,
  PM_KINDS,
  approvalRecord,
  approvedBy,
  approvedMark,
  changeMark,
  changeOf,
  pmApprovedBy,
  pmApprovedMark,
  pmWait,
  strictOf,
} from '../.github/policy/slack-approved.ts';
import { APPROVAL_ONLY_MARKER, AWAITS_SLACK_MARKER, evaluate, report, type PolicyInput } from '../.github/policy/policy.ts';
import { PREVIEW_ACTION, PREVIEW_REPLY, approvedText, onlyText, previewMessage, previewStep, previewValue, waitsText } from '../.github/agents/slack-approval.ts';
import { CHANGE_KINDS as SPLIT_KINDS, WAITING_KINDS } from '../.github/agents/slack-split.ts';
import { checkState } from '../.github/agents/status-rules.ts';
import { withState } from '../.github/agents/slack-summary.ts';
import { BOT, PROJECT_MANAGER } from '../.github/agents/engine.ts';

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const URL = 'https://0123abcd.chesamel.pages.dev';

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

test.describe('which kind each pull request is', () => {
  test('the copies of the kinds match slack-split.ts', () => {
    expect([...CHANGE_KINDS]).toEqual([...SPLIT_KINDS]);
    expect([...PM_KINDS]).toEqual([...WAITING_KINDS]);
  });

  test('a Slack ticket\'s first line names its kind, and only the first line counts', () => {
    expect(changeOf(`${changeMark('design')}\n## Parent\n\n#40`)).toBe('design');
    expect(changeOf(`${changeMark('content')}\r\n## Parent`)).toBe('content');
    expect(changeOf(`## Parent\n${changeMark('content')}`)).toBeNull();
    expect(changeOf('<!-- slack-change: colours -->\n## Parent')).toBeNull();
    expect(changeOf(null)).toBeNull();
  });

  test('a request\'s strict comes from its last state line, so one forged in the words above never counts', () => {
    const strict = withState('words', { stage: 'confirmed', n: 1, items: [], strict: ['design'] });
    expect(strictOf(strict)).toEqual(['design']);
    expect(strictOf('```\n<!-- slack-intake-state: {"strict":[]} -->\n```\n' + strict)).toEqual(['design']);
    const plain = withState('words', { stage: 'confirmed', n: 1, items: [] });
    expect(strictOf(`<!-- slack-intake-state: {"strict":["seo"]} -->\n${plain}`)).toEqual([]);
    expect(strictOf('<!-- slack-intake-state: {"strict":["colours","layout"]} -->')).toEqual(['layout']);
    expect(strictOf('<!-- slack-intake-state: {broken} -->')).toEqual([]);
    expect(strictOf(null)).toEqual([]);
  });
});

test.describe('who must approve (Q2 on #19)', () => {
  test('content and repair need the Requester alone', () => {
    expect(pmWait({ change: 'content', strict: [] })).toEqual({ needed: false, kinds: [] });
    expect(pmWait({ change: 'repair', strict: [] })).toEqual({ needed: false, kinds: [] });
  });

  test('design, layout and SEO also need the Project Manager', () => {
    for (const k of ['design', 'layout', 'seo'] as const) expect(pmWait({ change: k, strict: [] })).toEqual({ needed: true, kinds: [k] });
  });

  test('a strict request needs the Project Manager for every pull request, content included', () => {
    expect(pmWait({ change: 'content', strict: ['seo'] })).toEqual({ needed: true, kinds: ['seo'] });
    expect(pmWait({ change: 'design', strict: ['design', 'layout'] })).toEqual({ needed: true, kinds: ['design', 'layout'] });
  });

  test('a ticket whose kind isn\'t recorded waits for the Project Manager too: the stricter rule wins', () => {
    expect(pmWait({ change: null, strict: [] })).toEqual({ needed: true, kinds: [] });
  });
});

test.describe('the records', () => {
  // #1131: chesamel-records writes them; tests/site-agents-slack-records.spec.ts refuses chesamel-bot's.
  const RECORDS = 'chesamel-records[bot]';

  test('the Requester\'s record is #950\'s, unchanged', () => {
    const r = approvalRecord({ sha: SHA, name: 'Sam', request: 40 });
    expect(r.split('\n').slice(0, 2)).toEqual([approvedMark(SHA), 'Approved in Slack by Sam']);
    expect(approvedBy([{ user: { login: RECORDS }, body:r }], SHA)).toBe('Sam');
    expect(pmApprovedBy([{ user: { login: RECORDS }, body:r }], SHA)).toBeNull();
  });

  test('the Project Manager\'s press has its own marker, and counts only as theirs', () => {
    const r = approvalRecord({ sha: SHA, name: 'Jagpal', request: 40, as: ['project-manager'] });
    expect(r.split('\n').slice(0, 2)).toEqual([pmApprovedMark(SHA), 'Approved in Slack by Jagpal']);
    expect(r).toContain('as the Project Manager');
    expect(pmApprovedBy([{ user: { login: RECORDS }, body:r }], SHA)).toBe('Jagpal');
    expect(approvedBy([{ user: { login: RECORDS }, body:r }], SHA)).toBeNull();
    expect(pmApprovedBy([{ user: { login: RECORDS }, body:r }], OTHER)).toBeNull();
    expect(pmApprovedBy([{ user: { login: PROJECT_MANAGER }, body: r }], SHA)).toBeNull();
    expect(pmApprovedBy([{ user: { login: RECORDS }, body:`quoted:\n${r}` }], SHA)).toBeNull();
  });

  test('the Project Manager as the Requester: one record holding both', () => {
    const r = approvalRecord({ sha: SHA, name: 'Jagpal', request: 40, as: ['requester', 'project-manager'] });
    expect(r.split('\n').slice(0, 3)).toEqual([approvedMark(SHA), pmApprovedMark(SHA), 'Approved in Slack by Jagpal']);
    expect(approvedBy([{ user: { login: RECORDS }, body:r }], SHA)).toBe('Jagpal');
    expect(pmApprovedBy([{ user: { login: RECORDS }, body:r }], SHA)).toBe('Jagpal');
  });
});

test.describe('the Policy check', () => {
  const pm = (approvedBy: string | null, kinds = ['design']) => ({ approvedBy, kinds });

  test('content: the Requester\'s record alone passes it', () => {
    expect(evaluate(base({ slack: { request: 40, approvedBy: 'Sam' } })).conclusion).toBe('success');
  });

  test('design: the Requester\'s record alone still waits for the Project Manager\'s press, approval only', () => {
    const result = evaluate(base({ slack: { request: 40, approvedBy: 'Sam', pm: pm(null) } }));
    expect(result.failures.map((f) => f.rule)).toEqual(['slack-pm-approval']);
    expect(result.approvalOnly).toBe(true);
    const out = report(result);
    expect(out.title).toBe("Waiting for the Project Manager's Approve in Slack (approval only)");
    expect(out.summary).toContain(APPROVAL_ONLY_MARKER);
    expect(out.summary).toContain(AWAITS_SLACK_MARKER);
    expect(out.summary).toContain("only waits for the Project Manager's Approve in Slack");
    expect(out.summary).toContain('changes design');
  });

  test('design with neither press waits for both', () => {
    const result = evaluate(base({ slack: { request: 40, approvedBy: null, pm: pm(null) } }));
    expect(result.failures.map((f) => f.rule)).toEqual(['slack-approval', 'slack-pm-approval']);
    const out = report(result);
    expect(out.title).toBe('Waiting for Approve in Slack (approval only)');
    expect(out.summary).toContain("only waits for the Requester's Approve and the Project Manager's Approve in Slack");
  });

  test('the Project Manager\'s press alone isn\'t enough either', () => {
    expect(evaluate(base({ slack: { request: 40, approvedBy: null, pm: pm('Jagpal') } })).failures.map((f) => f.rule)).toEqual(['slack-approval']);
  });

  test('both presses pass it, and the summary names both', () => {
    const result = evaluate(base({ slack: { request: 40, approvedBy: 'Sam', pm: pm('Jagpal') } }));
    expect(result.conclusion).toBe('success');
    const out = report(result);
    expect(out.summary).toContain('Approved in Slack by Sam on this head commit');
    expect(out.summary).toContain('Approved in Slack by Jagpal as the Project Manager');
  });

  test('neither a green Agent review nor the Project Manager\'s GitHub approval stands in for the press', () => {
    const approved = [{ user: PROJECT_MANAGER, state: 'APPROVED', commit_id: SHA, submitted_at: '2026-12-08T10:00:00Z' }];
    for (const over of [{ agentReviewGreen: true }, { reviews: approved }]) {
      expect(evaluate(base({ ...over, slack: { request: 40, approvedBy: 'Sam', pm: pm(null) } })).failures.map((f) => f.rule)).toEqual(['slack-pm-approval']);
    }
  });

  test('a ticket with no kind recorded says the stricter rule applies', () => {
    const out = report(evaluate(base({ slack: { request: 40, approvedBy: 'Sam', pm: pm(null, []) } })));
    expect(out.summary).toContain('no change kind recorded');
  });

  test('the Project Manager\'s list: their press (run.ts reads it as slackPmApproved, #1046) or their GitHub approval clears it', () => {
    const files = [{ filename: 'src/data/forms.ts', status: 'modified' as const }];
    const result = evaluate(base({ files, slack: { request: 40, approvedBy: 'Sam', pm: pm('Jagpal') } }));
    expect(result.failures.map((f) => f.rule)).toEqual(['risky-path']);
    expect(evaluate(base({ files, slackPmApproved: 'Jagpal', slack: { request: 40, approvedBy: 'Sam', pm: pm('Jagpal') } })).conclusion).toBe('success');
    const approved = [{ user: PROJECT_MANAGER, state: 'APPROVED', commit_id: SHA, submitted_at: '2026-12-08T10:00:00Z' }];
    expect(evaluate(base({ files, reviews: approved, slack: { request: 40, approvedBy: 'Sam', pm: pm('Jagpal') } })).conclusion).toBe('success');
    const waiting = report(evaluate(base({ files, slack: { request: 40, approvedBy: 'Sam', pm: pm(null) } })));
    expect(waiting.title).toBe("Waiting for the Project Manager's approval (approval only)");
    expect(waiting.summary).not.toContain(AWAITS_SLACK_MARKER);
  });

  test('the status issue shows a Project Manager\'s Slack wait as waiting for Slack', () => {
    const summary = report(evaluate(base({ slack: { request: 40, approvedBy: 'Sam', pm: pm(null) } }))).summary;
    expect(checkState([{ id: 1, name: 'Policy check', status: 'completed', conclusion: 'failure', output: { summary } }] as never, 'Policy check')).toBe('⏸ waiting for Slack');
  });
});

test.describe('a Preview button click', () => {
  const approve = { id: PREVIEW_ACTION.approve, value: previewValue(77, SHA) };
  const changes = { id: PREVIEW_ACTION.changes, value: previewValue(77, SHA) };
  const pr = { open: true, head: SHA, request: 40, previewPosted: true, approved: false, needsPm: true, pmApproved: false };
  const step = (over: Partial<Parameters<typeof previewStep>[0]> = {}) =>
    previewStep({ request: 40, action: approve, user: 'U1', requester: 'U1', requesterName: 'Sam', pms: ['UPM'], pr, ...over });

  test('the Requester\'s press records theirs only', () => {
    expect(step()).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['requester'] });
  });

  test('the Project Manager\'s press records theirs, where it is needed (and the Requester\'s, standing in at any time since #963)', () => {
    expect(step({ user: 'UPM' })).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['requester', 'project-manager'], standIn: true });
    expect(step({ user: 'UPM', pr: { ...pr, approved: true } })).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['project-manager'] });
  });

  test('the Project Manager as the Requester records both at once', () => {
    expect(step({ user: 'UPM', requester: 'UPM' })).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['requester', 'project-manager'] });
  });

  test('on a content or repair change the Project Manager\'s press counts for the Requester, at any time (#963)', () => {
    expect(step({ user: 'UPM', pr: { ...pr, needsPm: false } })).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['requester'], standIn: true });
  });

  test('a press already recorded gets "already approved"', () => {
    expect(step({ user: 'UPM', pr: { ...pr, pmApproved: true, approved: true } })).toEqual({ do: 'reply', text: PREVIEW_REPLY.alreadyApproved });
    expect(step({ pr: { ...pr, approved: true } })).toEqual({ do: 'reply', text: PREVIEW_REPLY.alreadyApproved });
  });

  test('anyone else still gets the private note, and the Project Manager\'s Needs changes counts at any time (#963)', () => {
    expect(step({ user: 'U2' })).toEqual({ do: 'private', text: onlyText('Sam') });
    expect(step({ user: 'UPM', action: changes })).toMatchObject({ do: 'changes', standIn: true });
    // #952: the Requester's own Needs changes now does something.
    expect(step({ action: changes }).do).toBe('changes');
  });

  test('a replaced or closed Preview gets the same replies as before, for the Project Manager too', () => {
    expect(step({ user: 'UPM', pr: { ...pr, head: OTHER } })).toEqual({ do: 'reply', text: PREVIEW_REPLY.replaced });
    expect(step({ user: 'UPM', pr: { ...pr, open: false } })).toEqual({ do: 'reply', text: PREVIEW_REPLY.closed });
  });
});

test.describe('the thread is told what each one waits for, in plain words', () => {
  const none = { needed: false, kinds: [] };

  test('content: the Requester alone', () => {
    expect(waitsText({ name: 'Sam', change: 'content', pm: none, pmList: false })).toBe('It goes ahead once Sam presses Approve.');
  });

  test('design: the Requester and the Project Manager, saying why', () => {
    expect(waitsText({ name: 'Sam', change: 'design', pm: { needed: true, kinds: ['design'] }, pmList: false })).toBe(
      'This part changes the design, so it goes ahead once Sam and the Project Manager have both pressed Approve.',
    );
    expect(waitsText({ name: 'Sam', change: 'content', pm: { needed: true, kinds: ['layout', 'seo'] }, pmList: false })).toBe(
      'This request changes the layout and how the site shows in search results, so it goes ahead once Sam and the Project Manager have both pressed Approve.',
    );
    expect(waitsText({ name: 'Sam', change: null, pm: { needed: true, kinds: [] }, pmList: false })).toBe('It goes ahead once Sam and the Project Manager have both pressed Approve.');
  });

  test('the Project Manager\'s list: their Approve as well (#1046), said once', () => {
    const t = waitsText({ name: 'Sam', change: 'repair', pm: none, pmList: true });
    expect(t).toContain('It goes ahead once Sam presses Approve.');
    expect(t).toContain("so it waits for the Project Manager's Approve as well");
    expect(t).not.toContain('GitHub');
    // Their press is already asked for: the same press covers the list.
    expect(waitsText({ name: 'Sam', change: 'design', pm: { needed: true, kinds: ['design'] }, pmList: true })).toBe(
      'This part changes the design, so it goes ahead once Sam and the Project Manager have both pressed Approve.',
    );
  });

  test('the Preview post carries it, with no code words', () => {
    const m = previewMessage({ pr: 77, sha: SHA, url: URL, part: 'New hero', waits: { name: 'Sam', change: 'design', pm: { needed: true, kinds: ['design'] }, pmList: false } });
    const text = JSON.stringify(m.blocks);
    expect(text).toContain('Sam and the Project Manager have both pressed Approve');
    expect(text).not.toMatch(/Policy check|PM_ONLY|slack-|#951/);
    expect(JSON.stringify(previewMessage({ pr: 77, sha: SHA, url: URL, part: 'New hero' }).blocks)).not.toContain('goes ahead');
  });

  test('after each press, what it still waits for', () => {
    expect(approvedText({ name: 'Sam', requesterDone: true, pmDone: true, pmList: false })).toBe(PREVIEW_REPLY.approved);
    expect(approvedText({ name: 'Sam', requesterDone: true, pmDone: false, pmList: false })).toBe(`${PREVIEW_REPLY.approved} It still waits for the Project Manager's Approve here.`);
    expect(approvedText({ name: 'Sam', requesterDone: false, pmDone: true, pmList: false })).toBe(`${PREVIEW_REPLY.approved} It still waits for Sam's Approve.`);
    expect(approvedText({ name: 'Sam', requesterDone: true, pmDone: true, pmList: true })).toContain("waits for the Project Manager's Approve as well");
    expect(approvedText({ name: 'Sam', requesterDone: true, pmDone: false, pmList: true })).toBe(`${PREVIEW_REPLY.approved} It still waits for the Project Manager's Approve here.`);
  });

  test('a name can\'t mention anyone in Slack', () => {
    expect(waitsText({ name: '<!here> @all', change: 'content', pm: none, pmList: false })).not.toMatch(/<!here>|@all/);
  });
});

test.describe('the scripts', () => {
  test('the Coordinator\'s split writes each Slack ticket\'s kind as its first line', () => {
    const src = readFileSync('.github/agents/coordinator-apply.ts', 'utf8');
    expect(src).toContain('changeMark(t.change)');
    expect(src).toMatch(/const body = slack \? `\$\{kind\}\$\{slack\.head\}/);
  });

  test('the Policy check reads the ticket\'s and the request\'s bodies and the Project Manager\'s record', () => {
    const src = readFileSync('.github/policy/run.ts', 'utf8');
    expect(src).toContain('pmWait({ change: changeOf(issue?.body), strict: strictOf(parent.body) })');
    expect(src).toContain('pmApprovedBy(comments, pr.head.sha)');
    // #1248: the ticket's author too, for an undo ticket chesamel-records opened.
    expect(src).toMatch(/PARENT_WITH_BODY = 'body author \{ __typename login \} parent \{ number body /);
  });

  test('the Preview post and the press read the same rule', () => {
    expect(readFileSync('.github/agents/pr-check-apply.ts', 'utf8')).toContain('pmWait({ change, strict: strictOf(parent.body) })');
    const receive = readFileSync('.github/agents/slack-receive.ts', 'utf8');
    expect(receive).toContain('pmWait({ change: changeOf(own.body), strict: strictOf(parent!.body) })');
    expect(receive).toContain('x.kind === PM_KIND');
  });

  test('they parse', () => {
    for (const f of ['.github/agents/pr-check-apply.ts', '.github/agents/slack-receive.ts', '.github/agents/coordinator-apply.ts', '.github/policy/run.ts']) {
      execFileSync(process.execPath, ['--check', f]);
    }
  });
});
