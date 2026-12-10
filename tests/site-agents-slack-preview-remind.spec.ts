// #953 (part (d) of #19; Q4 on #19, ADR-0016 decision 26): a Slack request's
// Preview waiting for Approve gets one reminder in its thread after 24 hours
// and never closes by itself; after that reminder a stand-in (anyone in
// people.json who has posted in the thread, or the Project Manager) may press
// Approve or Needs changes, and the record names them; and "It's live" goes in
// the thread once the production check passes on the merge commit, once per
// pull request. Rules in .github/agents/slack-approval.ts, the record in
// .github/policy/slack-approved.ts, the state and thread step in
// slack-summary.ts, the runs in slack-due.ts and slack-live.ts.

import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import {
  LIVE_LOOKBACK,
  LIVE_PREFIX,
  PREVIEW_ACTION,
  PREVIEW_REMINDER_HEAD,
  PREVIEW_REMIND_AFTER_MS,
  PREVIEW_REPLY,
  PR_MARK,
  approvedText,
  changesComment,
  changesRequestComment,
  liveCandidates,
  liveComment,
  liveText,
  mayStandInOnPreview,
  needsChangesPressComment,
  onlyText,
  previewDue,
  previewReminderMessage,
  previewRemindedComment,
  previewStandInText,
  previewStep,
  previewValue,
  toldLive,
} from '../.github/agents/slack-approval.ts';
import { approvalRecord, approvedBy, approvedMark, pmApprovedBy, pmApprovedMark } from '../.github/policy/slack-approved.ts';
import { parseState, threadStep, withState, type IntakeState, type SummaryItem } from '../.github/agents/slack-summary.ts';
import { parseChannels, parsePeople, requestBody } from '../.github/agents/slack-intake.ts';
import { BOT, PROJECT_MANAGER, SLACK_REQUEST, SLACK_REQUEST_AUTHOR } from '../.github/agents/engine.ts';
import { JOBS } from '../.github/agents/apps.ts';

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const URL = 'https://abcd1234.chesamel.pages.dev';
const ITEMS: SummaryItem[] = [{ page: 'Home page', change: 'The hero heading reads "Built for growth".', same: 'The picture and the button.' }];
const PEOPLE = [
  { slack: 'U1', name: 'Sam', kind: 'Requester' },
  { slack: 'U2', name: 'Alex', kind: 'Requester' },
  { slack: 'U3', name: 'Jo', kind: 'Requester' },
  { slack: 'UPM', name: 'Jag', kind: 'Project Manager' },
];
const at = (iso: string) => new Date(iso);
const bot = (body: string, created_at = '2026-12-08T10:00:00Z') => ({ user: { login: BOT }, body, created_at });
// #1131: a press's record (an Approve, a Needs changes reply) is chesamel-records'.
const rec = (body: string, created_at = '2026-12-08T10:00:00Z') => ({ user: { login: 'chesamel-records[bot]' }, body, created_at });

test.describe('the Preview reminder (Q4 on #19)', () => {
  const preview = bot(`${PR_MARK.preview(SHA)}\nThe Coordinator's check of \`aaaaaaa\` matches, so its Preview (${URL}) was posted in the request's thread.`);
  const due = (comments: ReturnType<typeof bot>[], now = '2026-12-09T10:00:00Z', pending: { pr: number; sha: string } | null = null) => previewDue({ pr: 77, head: SHA, comments, now: at(now), pending });

  test('24 hours after the Preview was posted, plain calendar time, it is reminded once, with its own Preview link', () => {
    expect(PREVIEW_REMIND_AFTER_MS).toBe(24 * 60 * 60 * 1000);
    expect(due([preview], '2026-12-09T09:59:59Z')).toMatchObject({ do: 'none', why: 'not yet 24 hours' });
    expect(due([preview], '2026-12-09T10:00:00Z')).toEqual({ do: 'remind', url: URL });
    expect(due([preview, bot(previewRemindedComment(SHA, 40))], '2026-12-20T10:00:00Z')).toMatchObject({ do: 'none' });
  });

  test('it never closes by itself: long after the reminder nothing more is due', () => {
    for (const days of [2, 5, 30]) {
      const now = new Date(Date.parse('2026-12-08T10:00:00Z') + days * 24 * 60 * 60 * 1000).toISOString();
      expect(due([preview, bot(previewRemindedComment(SHA, 40))], now).do).toBe('none');
    }
  });

  test('only a Preview of the current head counts; a new head starts its own clock', () => {
    expect(due([bot(`${PR_MARK.preview(OTHER)}\n${URL}`)]).do).toBe('none');
    // A reminder of an older head doesn't stop the new head's.
    expect(due([bot(previewRemindedComment(OTHER, 40)), preview])).toEqual({ do: 'remind', url: URL });
  });

  test("nothing once the Requester has approved, or Needs changes was pressed on it", () => {
    expect(due([preview, rec(approvalRecord({ sha: SHA, name: 'Sam', request: 40 }))]).do).toBe('none');
    expect(due([preview], undefined, { pr: 77, sha: SHA }).do).toBe('none');
    expect(due([preview], undefined, { pr: 78, sha: SHA }).do).toBe('remind');
    expect(due([preview, rec(changesComment({ sha: SHA, name: 'Sam', request: 40, words: 'x', escalated: false }))]).do).toBe('none');
    // #1131: chesamel-bot's copy of either record holds nothing back.
    expect(due([preview, bot(approvalRecord({ sha: SHA, name: 'Sam', request: 40 }))]).do).toBe('remind');
    expect(due([preview, bot(changesComment({ sha: SHA, name: 'Sam', request: 40, words: 'x', escalated: false }))]).do).toBe('remind');
  });

  test('the Project Manager\'s own Approve alone still leaves the Requester\'s waiting', () => {
    expect(due([preview, rec(approvalRecord({ sha: SHA, name: 'Jag', request: 40, as: ['project-manager'] }))]).do).toBe('remind');
  });

  test("only chesamel-bot's marks count", () => {
    const forged = { ...preview, user: { login: 'someone' } };
    expect(due([forged]).do).toBe('none');
    expect(due([preview, { ...bot(previewRemindedComment(SHA, 40)), user: { login: 'someone' } }]).do).toBe('remind');
  });

  test('the reminder says it is still waiting, who may press instead, and that it stays open, with the same two buttons on the same head', () => {
    const m = previewReminderMessage({ pr: 77, sha: SHA, url: URL, part: 'Home page heading' });
    expect(m.text.startsWith(PREVIEW_REMINDER_HEAD)).toBe(true);
    expect(PREVIEW_REMINDER_HEAD).toContain('anyone who has posted in this thread, or the Project Manager, can press instead');
    expect(PREVIEW_REMINDER_HEAD).toContain('It stays open until someone does.');
    const actions = (m.blocks as { type: string; elements?: { action_id: string; value: string }[] }[]).find((b) => b.type === 'actions')!;
    expect(actions.elements!.map((e) => e.action_id)).toEqual([PREVIEW_ACTION.approve, PREVIEW_ACTION.changes]);
    expect(actions.elements!.every((e) => e.value === previewValue(77, SHA))).toBe(true);
  });

  test("the reminder's record on the pull request names the head and the stand-ins", () => {
    const c = previewRemindedComment(SHA, 40);
    expect(c.split('\n')[0]).toBe(PR_MARK.reminded(SHA));
    expect(c).toContain('Slack request #40');
    expect(c).toContain('never closes by itself');
    expect(c).not.toContain('@');
  });
});

test.describe('stand-ins on a Preview (decision 26)', () => {
  const approve = { id: PREVIEW_ACTION.approve, value: previewValue(77, SHA) };
  const changes = { id: PREVIEW_ACTION.changes, value: previewValue(77, SHA) };
  const pr = { open: true, head: SHA, request: 40, previewPosted: true, approved: false };
  const step = (over: Partial<Parameters<typeof previewStep>[0]> = {}) =>
    previewStep({ request: 40, action: approve, user: 'U2', requester: 'U1', requesterName: 'Sam', pms: ['UPM'], pr, people: PEOPLE, posted: ['U2'], ...over });

  test('who may stand in: someone listed who has posted in the thread, or the Project Manager; never someone unlisted', () => {
    const may = (user: string, posted: string[] = []) => mayStandInOnPreview({ user, requester: 'U1', people: PEOPLE, posted });
    expect(may('U2', ['U2'])).toBe(true);
    expect(may('U3', ['U2'])).toBe(false);
    expect(may('UPM')).toBe(true);
    expect(may('U9', ['U9'])).toBe(false);
    expect(may('U1', ['U1'])).toBe(false);
  });

  test('before the reminder a stand-in gets the private note', () => {
    expect(step()).toEqual({ do: 'private', text: onlyText('Sam') });
    expect(step({ action: changes })).toEqual({ do: 'private', text: onlyText('Sam') });
  });

  test('after the reminder a stand-in\'s Approve counts for the Requester, named as a stand-in', () => {
    expect(step({ pr: { ...pr, reminded: true } })).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['requester'], standIn: true });
  });

  test('someone listed who never posted, or anyone unlisted, still gets the private note after the reminder', () => {
    expect(step({ user: 'U3', pr: { ...pr, reminded: true } })).toEqual({ do: 'private', text: onlyText('Sam') });
    expect(step({ user: 'U9', posted: ['U9'], pr: { ...pr, reminded: true } })).toEqual({ do: 'private', text: onlyText('Sam') });
  });

  test("the Project Manager after the reminder stands in on a content change, and counts as both on a design change", () => {
    expect(step({ user: 'UPM', pr: { ...pr, reminded: true } })).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['requester'], standIn: true });
    expect(step({ user: 'UPM', pr: { ...pr, reminded: true, needsPm: true } })).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['requester', 'project-manager'], standIn: true });
    // #963 (decision 32): before the reminder too, the Project Manager stands in at any time.
    expect(step({ user: 'UPM', pr: { ...pr, needsPm: true } })).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['requester', 'project-manager'], standIn: true });
    expect(step({ user: 'UPM' })).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['requester'], standIn: true });
    // The Requester's Approve already recorded: the Project Manager's press is only their own, with no stand-in.
    expect(step({ user: 'UPM', pr: { ...pr, reminded: true, needsPm: true, approved: true } })).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['project-manager'] });
  });

  test('a stand-in on a Preview already approved by the Requester gets the already-approved reply', () => {
    expect(step({ pr: { ...pr, reminded: true, approved: true } })).toEqual({ do: 'reply', text: PREVIEW_REPLY.alreadyApproved });
  });

  test("after the reminder a stand-in's Needs changes counts, as the Requester's would", () => {
    expect(step({ action: changes, pr: { ...pr, reminded: true } })).toEqual({ do: 'changes', pr: 77, sha: SHA, escalate: false, standIn: true });
    expect(step({ action: changes, user: 'UPM', pr: { ...pr, reminded: true }, changesSoFar: 1 })).toEqual({ do: 'changes', pr: 77, sha: SHA, escalate: true, standIn: true });
  });

  test("the Requester's own presses are unchanged", () => {
    expect(step({ user: 'U1' })).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['requester'] });
    expect(step({ user: 'U1', action: changes })).toEqual({ do: 'changes', pr: 77, sha: SHA, escalate: false });
  });

  test('the record says "Approved in Slack by <first name>, standing in for <first name>", which the Policy check still reads', () => {
    const r = approvalRecord({ sha: SHA, name: 'Alex', request: 40, standInFor: 'Sam' });
    expect(r.split('\n')[0]).toBe(approvedMark(SHA));
    expect(r).toContain('Approved in Slack by Alex, standing in for Sam');
    expect(r).toContain('24-hour reminder');
    expect(approvedBy([rec(r)], SHA)).toBe('Alex, standing in for Sam');
    const both = approvalRecord({ sha: SHA, name: 'Jag', request: 40, as: ['requester', 'project-manager'], standInFor: 'Sam' });
    expect(both.split('\n').slice(0, 2)).toEqual([approvedMark(SHA), pmApprovedMark(SHA)]);
    expect(both).toContain('Approved in Slack by Jag, standing in for Sam');
    expect(pmApprovedBy([rec(both)], SHA)).toBe('Jag, standing in for Sam');
    // The Project Manager's own press only never says "standing in".
    expect(approvalRecord({ sha: SHA, name: 'Jag', request: 40, as: ['project-manager'], standInFor: 'Sam' })).not.toContain('standing in');
  });

  test('the thread hears who approved, and for whom', () => {
    expect(previewStandInText('approve', 'Alex', 'Sam')).toBe('Approved by Alex, standing in for Sam.');
    expect(approvedText({ name: 'Sam', requesterDone: true, pmDone: true, pmList: false, standIn: 'Alex' })).toBe('Approved by Alex, standing in for Sam. Thank you.');
    expect(approvedText({ name: 'Sam', requesterDone: true, pmDone: false, pmList: false, standIn: 'Alex' })).toBe("Approved by Alex, standing in for Sam. Thank you. It still waits for the Project Manager's Approve here.");
    expect(previewStandInText('changes', 'Alex', 'Sam')).toBe('Needs changes pressed by Alex, standing in for Sam.');
  });

  test("a stand-in's Needs changes is recorded with both names on the request and the pull request", () => {
    const press = needsChangesPressComment({ pr: 77, sha: SHA, name: 'Alex', escalate: false, open: [], pm: PROJECT_MANAGER, standInFor: 'Sam' });
    expect(press).toContain('Alex, standing in for Sam');
    const reply = changesComment({ sha: SHA, name: 'Alex', request: 40, words: 'Bigger heading.', escalated: false, standInFor: 'Sam' });
    expect(reply.split('\n')[0]).toBe(PR_MARK.changes(SHA));
    expect(reply).toContain('Alex, standing in for Sam, who asked for Slack request #40, pressed Needs changes');
    expect(changesRequestComment({ pr: 77, name: 'Alex', words: 'Bigger heading.', escalated: false, standInFor: 'Sam' })).toContain('Alex, standing in for Sam, said what should be different');
  });
});

test.describe("a stand-in's reply to Needs changes (decision 26)", () => {
  const confirmed: IntakeState = { stage: 'confirmed', n: 1, items: ITEMS, posted: ['U2'] };
  const step = (state: IntakeState, user: string, text = 'The heading should be bigger.') =>
    threadStep({ issue: 40, open: true, requester: 'U1', user, state, labels: [], text, people: PEOPLE, split: true });

  test('the stand-in who pressed it answers "What should be different?"', () => {
    const s = { ...confirmed, changes: { pr: 77, sha: SHA, by: 'U2' } };
    expect(step(s, 'U2')).toEqual({ do: 'needs-changes', pr: 77, sha: SHA, escalated: false, standIn: true });
    // The Requester may still answer it.
    expect(step(s, 'U1')).toEqual({ do: 'needs-changes', pr: 77, sha: SHA, escalated: false });
    // Anyone else's reply is judged as before (#924).
    expect(step(s, 'U3')).toMatchObject({ do: 'copy', judge: true });
  });

  test("with no stand-in, only the Requester's reply answers it, as #952", () => {
    const s = { ...confirmed, changes: { pr: 77, sha: SHA } };
    expect(step(s, 'U2')).toMatchObject({ do: 'copy', judge: true });
    expect(step(s, 'U1')).toEqual({ do: 'needs-changes', pr: 77, sha: SHA, escalated: false });
  });

  test('a stand-in taken off people.json no longer answers it', () => {
    const s = { ...confirmed, changes: { pr: 77, sha: SHA, by: 'U8' } };
    expect(step(s, 'U8').do).toBe('ignore');
  });

  test("the state keeps who pressed it, and drops a bad one", () => {
    const body = withState('words', { ...confirmed, changes: { pr: 77, sha: SHA, by: 'U2' } });
    expect(parseState(body)?.changes).toEqual({ pr: 77, sha: SHA, by: 'U2' });
    expect(parseState(body.replace('"by":"U2"', '"by":5'))).toBeNull();
  });
});

test.describe("It's live (Q4 on #19)", () => {
  test('the merged pull request behind each of the newest commits up to the checked one', () => {
    expect(LIVE_LOOKBACK).toBe(10);
    const commits = ['c1', 'c2', 'c3'];
    const pulls = {
      c1: [{ number: 90, merged_at: '2026-12-08T10:00:00Z', merge_commit_sha: 'c1' }],
      c2: [{ number: 91, merged_at: null, merge_commit_sha: null }, { number: 89, merged_at: '2026-12-08T09:00:00Z', merge_commit_sha: 'c2' }],
      // A commit whose listed pull request merged as another commit isn't that pull request's merge.
      c3: [{ number: 88, merged_at: '2026-12-08T08:00:00Z', merge_commit_sha: 'zz' }],
    };
    expect(liveCandidates(commits, pulls)).toEqual([
      { sha: 'c1', pr: 90 },
      { sha: 'c2', pr: 89 },
    ]);
    const many = Array.from({ length: 15 }, (_, i) => `c${i}`);
    const each = Object.fromEntries(many.map((c, i) => [c, [{ number: i, merged_at: 'x', merge_commit_sha: c }]]));
    expect(liveCandidates(many, each)).toHaveLength(LIVE_LOOKBACK);
  });

  test('the thread hears "It\'s live" with the part and a link; the record names the commit checked', () => {
    expect(liveText('Home page <heading>', 'https://chesamel.pages.dev')).toBe("It's live: *Home page &lt;heading&gt;* is now on the website (<https://chesamel.pages.dev|open it>).");
    const own = liveComment({ sha: SHA, checked: SHA, request: 40, run: 'https://run' });
    expect(own.split('\n')[0]).toBe(PR_MARK.live(SHA));
    expect(own).toContain('its merge commit `aaaaaaa`');
    expect(liveComment({ sha: SHA, checked: OTHER, request: 40, run: 'https://run' })).toContain('`bbbbbbb`, which holds its merge commit `aaaaaaa`');
  });

  test("once per pull request: only chesamel-bot's record counts", () => {
    expect(toldLive([{ user: { login: BOT }, body: liveComment({ sha: SHA, checked: SHA, request: 40, run: 'r' }) }])).toBe(true);
    expect(toldLive([{ user: { login: 'someone' }, body: `${LIVE_PREFIX}${SHA} -->` }])).toBe(false);
    expect(toldLive([])).toBe(false);
  });
});

test.describe('the workflows', () => {
  const production = parse(readFileSync('.github/workflows/production-check.yml', 'utf8'));
  const dispatcher = parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8'));
  const coordinator = parse(readFileSync('.github/workflows/role-coordinator.yml', 'utf8'));

  test("production-check.yml's live job runs after a passing push check that loaded its pages, as chesamel-bot", () => {
    const job = production.jobs.live;
    expect(job.needs).toBe('check');
    expect(String(job.if)).toBe("needs.check.result == 'success' && needs.check.outputs.superseded != 'true' && github.event_name == 'push'");
    expect(job.environment).toBe('agents');
    expect(job.permissions).toEqual({});
    const token = job.steps.find((s: { id?: string }) => s.id === 'token');
    expect(token.with['app-id']).toBe('${{ secrets.CHESAMEL_BOT_APP_ID }}');
    expect(token.with['permission-issues']).toBe('write');
    expect(token.with['permission-pull-requests']).toBe('read');
    const run = job.steps.find((s: { run?: string }) => s.run);
    expect(run.run).toBe('node .github/agents/slack-live.ts');
    expect(run.env.SLACK_BOT_TOKEN).toBe('${{ secrets.SLACK_BOT_TOKEN }}');
    expect(JOBS['production-check.yml:live']).toBe('bot');
    expect(readFileSync('.github/workflows/production-check.yml', 'utf8')).not.toMatch(/^\s*-?\s*cron:/m);
  });

  test('both slack-due jobs may read pull requests, for the Preview reminder, with no cron', () => {
    for (const job of [dispatcher.jobs['slack-due'], coordinator.jobs['slack-due']]) {
      const token = job.steps.find((s: { id?: string }) => s.id === 'token');
      expect(token.with['permission-issues']).toBe('write');
      expect(token.with['permission-pull-requests']).toBe('read');
    }
    expect(dispatcher.on.schedule).toBeUndefined();
    expect(coordinator.on.schedule).toBeUndefined();
  });
});

// ---------------------------------------------------------------- the scripts, against a stand-in GitHub and Slack

type Route = { match: string; method?: string; body: unknown; status?: number };

/** Runs a script with fetch stubbed: GitHub answers from `routes`, Slack says ok; every call is logged. */
function runScript(script: string, routes: Route[], env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'preview-remind-'));
  try {
    const log = join(dir, 'calls.jsonl');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (url, init = {}) => {
  const method = init.method ?? 'GET';
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, url: String(url), body: init.body ? String(init.body) : '' }) + '\\n');
  if (String(url).startsWith('https://slack.com/')) return new Response(JSON.stringify({ ok: true, ts: '1.2' }), { status: 200, headers: { 'content-type': 'application/json' } });
  const r = routes.find((r) => String(url).includes(r.match) && (r.method ?? 'GET') === method);
  if (!r) return new Response(method === 'GET' ? '[]' : '{}', { status: method === 'GET' ? 200 : 201, headers: { 'content-type': 'application/json' } });
  return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve(`.github/agents/${script}`)], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'bot', SLACK_BOT_TOKEN: 'xoxb', ...env },
      encoding: 'utf8',
    });
    let calls: { method: string; url: string; body: string }[] = [];
    try {
      calls = readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l));
    } catch {}
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const CHANNEL = 'C0CQEP3738U';
const REQUESTER = 'U0CQREQ0001';
const record = { channel: CHANNEL, thread: '1765100000.000100', user: REQUESTER, name: 'Sam', files: [], first: { channel: CHANNEL, thread: '1765100000.000100' }, words: 'Please change the heading.' };
const requestIssue = (state: IntakeState) => ({
  number: 40,
  title: 'Slack request',
  state: 'open',
  user: { login: SLACK_REQUEST_AUTHOR },
  labels: [{ name: SLACK_REQUEST }],
  body: withState(requestBody(record, parseChannels(readFileSync('.github/policy/channels.json', 'utf8'))), state),
});
const ticket = { number: 50, title: 'Home page heading', state: 'open', user: { login: BOT }, labels: [{ name: 'role:content-writer' }], body: '<!-- slack-change: content -->\nThe heading.' };
const pull = { number: 77, title: 'Heading (#50)', body: 'Ticket: #50', head: { sha: SHA, ref: '50-heading' }, merged_at: null, merge_commit_sha: null };

test.describe('slack-due.ts reminds a Preview once', () => {
  // slack-due.ts reads people.json on main: the Requester must be listed there.
  const requester = parsePeople(readFileSync('.github/policy/people.json', 'utf8'))[0].slack;

  test('a Preview posted over 24 hours ago gets its record, then the reminder in the thread', () => {
    const state: IntakeState = { stage: 'confirmed', n: 1, items: ITEMS };
    const issue = requestIssue(state);
    issue.body = issue.body.replace(`"user":"${REQUESTER}"`, `"user":"${requester}"`);
    expect(issue.body).toContain(requester);
    const r = runScript(
      'slack-due.ts',
      [
        { match: '/issues?state=open&labels=slack-request', body: [issue] },
        { match: '/issues/40/sub_issues', body: [ticket] },
        { match: '/pulls?state=open', body: [pull] },
        { match: '/issues/77/comments', body: [bot(`${PR_MARK.preview(SHA)}\nIts Preview (${URL}) was posted.`, '2026-01-01T00:00:00Z')] },
        { match: '/pulls/77/files', body: [{ filename: 'src/content/home.md', status: 'modified' }] },
      ],
      {},
    );
    expect(r.status, r.out).toBe(0);
    const writes = r.calls.filter((c) => c.method !== 'GET');
    const record = writes.findIndex((c) => c.url.endsWith('/issues/77/comments'));
    const slack = writes.findIndex((c) => c.url.includes('slack.com/api/chat.postMessage'));
    expect(record).toBeGreaterThanOrEqual(0);
    expect(slack).toBeGreaterThan(record);
    expect(JSON.parse(writes[record].body).body.startsWith(PR_MARK.reminded(SHA))).toBe(true);
    expect(JSON.parse(writes[slack].body).text.startsWith(PREVIEW_REMINDER_HEAD)).toBe(true);
    // Nothing closes and nothing is labelled.
    expect(writes.some((c) => c.method === 'PATCH' || c.url.endsWith('/labels'))).toBe(false);
  });

  test('a Preview already reminded gets nothing more', () => {
    const issue = requestIssue({ stage: 'confirmed', n: 1, items: ITEMS });
    issue.body = issue.body.replace(`"user":"${REQUESTER}"`, `"user":"${requester}"`);
    const r = runScript(
      'slack-due.ts',
      [
        { match: '/issues?state=open&labels=slack-request', body: [issue] },
        { match: '/issues/40/sub_issues', body: [ticket] },
        { match: '/pulls?state=open', body: [pull] },
        { match: '/issues/77/comments', body: [bot(`${PR_MARK.preview(SHA)}\n${URL}`, '2026-01-01T00:00:00Z'), bot(previewRemindedComment(SHA, 40), '2026-01-02T00:00:00Z')] },
      ],
      {},
    );
    expect(r.status, r.out).toBe(0);
    // It did look at the pull request.
    expect(r.calls.some((c) => c.url.includes('/issues/77/comments'))).toBe(true);
    expect(r.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });
});

test.describe("slack-live.ts tells the thread once", () => {
  const merged = { ...pull, merged_at: '2026-12-08T10:00:00Z', merge_commit_sha: SHA };
  const parent = requestIssue({ stage: 'confirmed', n: 1, items: ITEMS });
  const base: Route[] = [
    { match: `/commits?sha=${SHA}`, body: [{ sha: SHA }] },
    { match: `/commits/${SHA}/pulls`, body: [merged] },
    { match: '/issues/50/parent', body: parent },
    { match: '/issues/50', body: ticket },
  ];
  const env = { SHA, RUN_URL: 'https://run', GITHUB_EVENT_NAME: 'push' };

  test('a Slack request\'s merged pull request: the record first, then "It\'s live" in its thread', () => {
    const r = runScript('slack-live.ts', [...base, { match: '/issues/77/comments', body: [] }], env);
    expect(r.status, r.out).toBe(0);
    const writes = r.calls.filter((c) => c.method !== 'GET');
    expect(writes.map((c) => (c.url.includes('slack.com') ? 'slack' : c.url.replace(/^.*\/repos\/o\/r/, ''))), r.out).toEqual(['/issues/77/comments', 'slack', 'slack']); // #970: then the It's live item with Undo in #web-pm
    expect(JSON.parse(writes[0].body).body.startsWith(PR_MARK.live(SHA))).toBe(true);
    const msg = JSON.parse(writes[1].body);
    expect(msg.text).toBe(liveText('Home page heading', 'https://chesamel.pages.dev'));
    expect(msg.thread_ts).toBe(record.thread);
  });

  test('already told: nothing', () => {
    const r = runScript('slack-live.ts', [...base, { match: '/issues/77/comments', body: [bot(liveComment({ sha: SHA, checked: SHA, request: 40, run: 'r' }))] }], env);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.some((c) => c.url.includes('/issues/77/comments'))).toBe(true);
    expect(r.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  test("a pull request that isn't a Slack request's: nothing", () => {
    const routes = base.map((x) => (x.match === '/issues/50/parent' ? { ...x, body: { message: 'Not Found' }, status: 404 } : x));
    const r = runScript('slack-live.ts', [...routes, { match: '/issues/77/comments', body: [] }], env);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  test('a manual run only reports', () => {
    const r = runScript('slack-live.ts', [...base, { match: '/issues/77/comments', body: [] }], { ...env, GITHUB_EVENT_NAME: 'workflow_dispatch' });
    expect(r.status, r.out).toBe(0);
    expect(r.calls).toEqual([]);
  });
});

test('the changed scripts parse', () => {
  for (const f of ['slack-receive.ts', 'slack-due.ts', 'slack-live.ts']) execFileSync(process.execPath, ['--check', `.github/agents/${f}`]);
});
