// #1131 (the Project Manager, 9 Dec 2026: "Security is important"): a Slack
// press's record counts only when chesamel-records wrote it. Every Role and
// model job posts as chesamel-bot, so chesamel-bot's copy of a record never
// counts, for any kind. chesamel-records' key is read by one step only, the
// `records` mint step of dispatcher.yml's `slack` job, which runs no model.

import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'yaml';
import { RECORDS_LOGIN as APPS_RECORDS_LOGIN, RECORDS_TOKENS, SECRETS } from '../.github/agents/apps.ts';
import * as policyCopy from '../.github/policy/slack-approved.ts';
import * as agentsCopy from '../.github/agents/slack-approved.ts';
import { lessonPin, lessonsAnswered, recordedAnswers } from '../.github/policy/lessons.ts';
import { lessonAnswerComment, lessonAnswers, pmReplyComment, slackRejects } from '../.github/agents/slack-pm.ts';
import { changesComment, changesSentOn, needsChangesPressComment, previewDue, PR_MARK, restartReleasesPulls, slackFixInput } from '../.github/agents/slack-approval.ts';
import { NO_RECORDS_TOKEN, RECORD_MARKS, isRecord, postRecord, withRecordBy } from '../.github/agents/slack-records.ts';
import { BOT } from '../.github/agents/engine.ts';

const RECORDS = 'chesamel-records[bot]';
const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const BATCH = '2026-12-09';
const PRESS = { user: 'U0CQALB9XJM', action: 'preview_approve' };
const RUN = 'https://github.com/o/r/actions/runs/1/attempts/1';
const by = (login: string, body: string, created_at = '2026-12-09T12:00:00Z') => ({ user: { login }, body, created_at });

const approve = policyCopy.approvalRecord({ sha: SHA, name: 'Sam', request: 40 });
const pmApprove = policyCopy.webPmApprovalRecord({ sha: SHA, name: 'Jag' });
// #1132: an Approve pins its Lesson's title and text (L1 below: "Test first", no text).
const lessonApprove = lessonAnswerComment({ batch: BATCH, id: 'L1', answer: 'approve', name: 'Jag', pin: lessonPin('Test first', '') });
const lessonReject = lessonAnswerComment({ batch: BATCH, id: 'L1', answer: 'reject', name: 'Jag' });
const press = needsChangesPressComment({ pr: 77, sha: SHA, name: 'Sam', escalate: true, open: [77], pm: 'pm' });
const reply = changesComment({ sha: SHA, name: 'Sam', request: 40, words: 'Make it blue.', escalated: false });

test.describe('who writes the records (#1131)', () => {
  test('one login, the same in apps.ts and both copies of slack-approved.ts', () => {
    expect(APPS_RECORDS_LOGIN).toBe(RECORDS);
    expect(policyCopy.RECORDS_LOGIN).toBe(RECORDS);
    expect(agentsCopy.RECORDS_LOGIN).toBe(RECORDS);
    expect(RECORDS).not.toBe(BOT);
  });

  test('every record kind the slack job writes opens with a record marker', () => {
    for (const body of [approve, pmApprove, lessonApprove, lessonReject, press, reply]) expect(isRecord(body), body.split('\n')[0]).toBe(true);
    // #1249: the sixth, a pause, resume or close press in #web-pm (site-agents-slack-pm-close-pause.spec.ts).
    // #1240: the seventh, the Project Manager's #web-pm reply copied onto a ticket (site-agents-dispatch-sender.spec.ts).
    expect(RECORD_MARKS).toHaveLength(7);
    expect(isRecord(pmReplyComment('Jag', 'Use the blue one', true))).toBe(true);
    expect(isRecord('Approved in Slack by Sam')).toBe(false);
    expect(isRecord(`quoted:\n${approve}`)).toBe(false);
  });
});

test.describe('a record posted as chesamel-bot is refused, for each kind (#1131)', () => {
  test("a Requester's Approve (slack-approved)", () => {
    expect(policyCopy.approvedBy([by(BOT, approve)], SHA)).toBeNull();
    expect(policyCopy.approvedBy([by(RECORDS, approve)], SHA)).toBe('Sam');
  });

  test("the Project Manager's Approve (slack-approved-pm), from #web-pm or a Preview", () => {
    const preview = policyCopy.approvalRecord({ sha: SHA, name: 'Jag', request: 40, as: ['project-manager'] });
    for (const body of [pmApprove, preview]) {
      expect(policyCopy.pmApprovedBy([by(BOT, body)], SHA)).toBeNull();
      expect(policyCopy.pmApprovedBy([by(RECORDS, body)], SHA)).toBe('Jag');
    }
  });

  test('both copies of slack-approved.ts read the same way', () => {
    const comments = [by(BOT, approve), by(RECORDS, pmApprove)];
    expect(agentsCopy.approvedBy(comments, SHA)).toBe(policyCopy.approvedBy(comments, SHA));
    expect(agentsCopy.pmApprovedBy(comments, SHA)).toBe(policyCopy.pmApprovedBy(comments, SHA));
  });

  test('a Lesson answer (slack-lesson), for the Policy check, the slack job and the drop', () => {
    expect([...recordedAnswers([by(BOT, lessonApprove)], BATCH)]).toEqual([]);
    expect([...lessonAnswers([by(BOT, lessonApprove)], BATCH)]).toEqual([]);
    expect(slackRejects([by(BOT, lessonReject)], BATCH)).toEqual([]);
    expect([...recordedAnswers([by(RECORDS, lessonApprove)], BATCH)]).toEqual([['L1', 'approve']]);
    expect([...lessonAnswers([by(RECORDS, lessonApprove)], BATCH)]).toEqual([['L1', 'approve']]);
    expect(slackRejects([by(RECORDS, lessonReject)], BATCH)).toEqual(['L1']);
  });

  test("the Policy check's Lesson rule: chesamel-bot's answers leave it waiting, chesamel-records' pass it", () => {
    const body = `<!-- consolidation-batch: ${BATCH} -->\n#### L1: Test first\n`;
    const head = `# Lessons\n\n<!-- lesson ${BATCH} L1 -->\n### Test first\n<!-- /lesson -->\n`;
    const o = { batch: BATCH, body, files: [{ filename: 'site-agents/developer/lessons.md', status: 'modified' }], texts: { 'site-agents/developer/lessons.md': { base: '# Lessons\n', head } } };
    expect(lessonsAnswered({ ...o, comments: [by(BOT, lessonApprove)] })).toEqual({ answered: false, why: 'L1 has no answer in #web-pm yet' });
    expect(lessonsAnswered({ ...o, comments: [by(RECORDS, lessonApprove)] })).toEqual({ answered: true, approved: ['L1'] });
  });

  test('a Needs changes reply (slack-needs-changes): no fix input, no "sent back", no reminder held back', () => {
    const at = '2026-12-09T12:00:00Z';
    expect(slackFixInput({ head: SHA, passed: true, reviewAt: '2026-12-09T11:00:00Z', botComments: [by(BOT, reply, at)], recordComments: [] })).toBeNull();
    expect(slackFixInput({ head: SHA, passed: true, reviewAt: '2026-12-09T11:00:00Z', botComments: [], recordComments: [by(RECORDS, reply, at)] })?.kind).toBe('needs-changes');
    const posted = by(BOT, `${PR_MARK.preview(SHA)}\nPreview https://0123abcd.chesamel.pages.dev`, '2026-12-08T09:00:00Z');
    const due = (c: ReturnType<typeof by>) => previewDue({ pr: 77, head: SHA, comments: [posted, c], now: new Date('2026-12-09T12:00:00Z') }).do;
    expect(due(by(BOT, reply))).toBe('remind');
    expect(due(by(RECORDS, reply))).toBe('none');
  });

  test('a Needs changes press (slack: needs-changes) and reply are read only from chesamel-records by every reader', () => {
    // The readers filter by login before these rules: each names RECORDS_LOGIN for them.
    expect(restartReleasesPulls([press])).toBe(true);
    expect(changesSentOn([reply], SHA)).toBe(true);
    const filters: Record<string, RegExp> = {
      '.github/agents/dispatch.ts': /restartReleasesPulls\(own\.filter\(\(c\) => c\.user\?\.login === RECORDS_LOGIN\)/,
      '.github/agents/slack-receive.ts': /changesSent: changesSentOn\(comments\.filter\(\(c\) => c\.user\?\.login === RECORDS_LOGIN\)/,
      '.github/agents/diary-run.ts': /c\.user\?\.login !== RECORDS_LOGIN \|\| !issue\.pull_request \|\| !changesSha\(c\.body\)/,
      '.github/agents/context.ts': /recordComments: comments\.filter\(\(c\) => c\.user\?\.login === RECORDS_LOGIN\)/,
    };
    for (const [file, re] of Object.entries(filters)) expect(readFileSync(file, 'utf8'), file).toMatch(re);
    expect(readFileSync('.github/agents/slack-receive.ts', 'utf8')).toMatch(/const bodies = own\.filter\(\(c\) => c\.user\?\.login === RECORDS_LOGIN\)/);
  });
});

test.describe('a record copied onto another pull request or head is refused (#1131)', () => {
  test('a record names its head: another head finds none', () => {
    expect(policyCopy.approvedBy([by(RECORDS, approve)], OTHER)).toBeNull();
    expect(policyCopy.pmApprovedBy([by(RECORDS, pmApprove)], OTHER)).toBeNull();
    expect(changesSentOn([reply], OTHER)).toBe(false);
  });

  test("a copy on another pull request is that pull request's comment, so it is chesamel-bot's and never counts", () => {
    // chesamel-records writes only on the pull request the press names (slack-receive.ts, slack-pm-receive.ts);
    // any other copy, the same head and words included, is written by someone else.
    for (const [read, body] of [
      [policyCopy.approvedBy, approve],
      [policyCopy.pmApprovedBy, pmApprove],
    ] as const) {
      expect(read([by(BOT, body), by('someone', body)], SHA)).toBeNull();
    }
    expect([...recordedAnswers([by(BOT, lessonApprove), by('someone', lessonApprove)], BATCH)]).toEqual([]);
  });

  test("a Lesson answer names its batch: another Lesson pull request's batch finds none", () => {
    expect([...recordedAnswers([by(RECORDS, lessonApprove)], '2026-12-10')]).toEqual([]);
  });
});

test.describe('postRecord (#1131)', () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response('{}', { status: 201, headers: { 'content-type': 'application/json' } });
  };

  test('posts a record with the records token, on the issue it names', async () => {
    calls.length = 0;
    await postRecord(77, approve, PRESS, { token: 'rec-token', repo: 'o/r', run: RUN, fetch });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.github.com/repos/o/r/issues/77/comments');
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer rec-token');
    // #1179: the record, then its last line naming the run and the press (site-agents-record-provenance.spec.ts).
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ body: withRecordBy(approve, { run: RUN, ...PRESS }) });
  });

  test('refuses without the token (no fallback to chesamel-bot), and anything that is no record', async () => {
    calls.length = 0;
    await expect(postRecord(77, approve, PRESS, { token: '', repo: 'o/r', run: RUN, fetch })).rejects.toThrow(NO_RECORDS_TOKEN);
    await expect(postRecord(77, 'Hello', PRESS, { token: 'rec-token', repo: 'o/r', run: RUN, fetch })).rejects.toThrow(/not a Slack record/);
    expect(calls).toHaveLength(0);
  });

  test('every record the slack job writes goes through postRecord, never chesamel-bot\'s comment()', () => {
    // #1240: and the Project Manager's #web-pm reply on a ticket (pmReplyComment).
    const writers = ['approvalRecord', 'webPmApprovalRecord', 'lessonAnswerComment', 'needsChangesPressComment', 'changesComment', 'pmReplyComment'];
    const sources = ['.github/agents/slack-receive.ts', '.github/agents/slack-pm-receive.ts'].map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const w of writers) {
      expect(sources, w).not.toMatch(new RegExp(`\\bcomment\\([^\\n]*\\b${w}\\(`));
      expect(sources, w).toMatch(new RegExp(`postRecord\\([^\\n]*\\b${w}\\(`));
    }
  });

  test("a Needs changes press posts its record before it saves the request's state, so a refused record leaves nothing behind", () => {
    const src = readFileSync('.github/agents/slack-receive.ts', 'utf8');
    const body = src.slice(src.indexOf('async function needsChanges('), src.indexOf('async function previewClick('));
    expect(body).toContain('const saveState = () =>');
    const branches = body.split('const open = await openPullsOf(n);');
    expect(branches).toHaveLength(2);
    for (const b of branches) {
      const record = b.indexOf('await postRecord(n, needsChangesPressComment(');
      expect(record).toBeGreaterThan(-1);
      expect(b.indexOf('await saveState();')).toBeGreaterThan(record);
    }
    expect(body).not.toMatch(/await post\(`\/issues\/\$\{n\}`, \{ body: withState/);
  });

  test('only the slack job\'s scripts call postRecord', () => {
    const callers = readdirSync('.github/agents')
      .filter((f) => f.endsWith('.ts') && f !== 'slack-records.ts')
      .filter((f) => /\bpostRecord\(/.test(readFileSync(`.github/agents/${f}`, 'utf8')));
    // #1248: slack-undo-run.ts's Undo, which only slack-pm-receive.ts's UNDO_BUTTONS and UNDO_THREAD_COMMANDS reach.
    // #1249: slack-pm-close-pause-run.ts's commands are registered in slack-pm-receive.ts, so they run only in the slack job too.
    expect(callers.sort()).toEqual(['slack-pm-close-pause-run.ts', 'slack-pm-receive.ts', 'slack-receive.ts', 'slack-undo-run.ts']);
  });
});

test.describe("chesamel-records' key is read by one step, in a job that runs no model (#1131)", () => {
  const workflows = readdirSync('.github/workflows').filter((f) => f.endsWith('.yml'));
  const text = (f: string) => readFileSync(`.github/workflows/${f}`, 'utf8');

  test('only dispatcher.yml names its secrets or RECORDS_TOKEN', () => {
    for (const f of workflows.filter((x) => x !== 'dispatcher.yml')) {
      expect(text(f), f).not.toContain('CHESAMEL_RECORDS_');
      expect(text(f), f).not.toContain('RECORDS_TOKEN');
    }
    expect(RECORDS_TOKENS).toEqual({ 'dispatcher.yml:slack:records': 'records' });
  });

  test('the slack job: one mint step reads the key, the receive step alone gets the token, and no model runs', () => {
    const jobs = parse(text('dispatcher.yml')).jobs as Record<string, { if?: string; steps: { id?: string; uses?: string; run?: string; with?: Record<string, unknown>; env?: Record<string, string>; 'continue-on-error'?: boolean }[] }>;
    for (const [name, job] of Object.entries(jobs)) {
      if (name === 'slack') continue;
      expect(JSON.stringify(job), name).not.toMatch(/CHESAMEL_RECORDS_|RECORDS_TOKEN|steps\.records\./);
    }
    const slack = jobs.slack;
    expect(slack.if).toContain("github.event.sender.login == 'chesamel-slack[bot]'");
    const readers = slack.steps.filter((s) => JSON.stringify(s).includes('CHESAMEL_RECORDS_'));
    expect(readers).toHaveLength(1);
    const mint = readers[0];
    expect(mint.id).toBe('records');
    expect(mint.uses).toMatch(/^actions\/create-github-app-token@/);
    expect(mint.with?.['app-id']).toBe(SECRETS.records.appId);
    expect(mint.with?.['private-key']).toBe(SECRETS.records.privateKey);
    expect(Object.keys(mint.with ?? {}).filter((k) => k.startsWith('permission-')).sort()).toEqual(['permission-issues', 'permission-pull-requests']);
    // A missing App leaves the rest of the job running; a press then records nothing (postRecord).
    expect(mint['continue-on-error']).toBe(true);
    const holders = slack.steps.filter((s) => JSON.stringify(s).includes('steps.records.outputs.token'));
    expect(holders).toHaveLength(1);
    expect(holders[0].run).toBe('node .github/agents/slack-receive.ts');
    expect(holders[0].env?.RECORDS_TOKEN).toBe('${{ steps.records.outputs.token }}');
    expect(JSON.stringify(slack)).not.toMatch(/claude-code-action|anthropic|ANTHROPIC_|CLAUDE_CODE_OAUTH_TOKEN/);
  });

  test("the consolidation drop and the Diary trust chesamel-records' records, never chesamel-bot's", () => {
    const answer = parse(text('consolidation.yml')).jobs.answer.if as string;
    expect(answer).toContain("github.event.comment.user.login == 'chesamel-records[bot]' && github.event.sender.login == 'chesamel-records[bot]' && startsWith(github.event.comment.body, '<!-- slack-lesson: ')");
    expect(answer).not.toContain("github.event.comment.user.login == 'chesamel-bot[bot]'");
    const diary = parse(text('diary.yml')).jobs;
    const ifs = Object.values(diary as Record<string, { if?: string }>).map((j) => j.if ?? '').join('\n');
    expect(ifs).toContain("github.event.comment.user.login == 'chesamel-records[bot]' && github.event.issue.pull_request && startsWith(github.event.comment.body, '<!-- slack-needs-changes: ')");
    expect(ifs).not.toMatch(/'chesamel-bot\[bot\]' && github\.event\.issue\.pull_request && startsWith\(github\.event\.comment\.body, '<!-- slack-needs-changes: /);
    expect(readFileSync('.github/agents/consolidation-pr.ts', 'utf8')).toMatch(/const slack = c\.user\?\.login === RECORDS_LOGIN && event\.sender\?\.login === RECORDS_LOGIN;/);
  });
});
