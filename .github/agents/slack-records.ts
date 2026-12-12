// #1131 (the Project Manager, 9 Dec 2026: "Security is important"): who may
// write a Slack record that a check or job trusts as a person's press.
//
// Every Role and every model job posts as chesamel-bot, so a comment opening
// with a record's marker proves nothing when chesamel-bot wrote it: a Role
// tricked by a crafted Slack message, ticket or web page could post one. So
// these records are written with a sixth App, chesamel-records (Issues and Pull
// requests write), whose key only one step reads: the `records` mint step of
// dispatcher.yml's `slack` job, which runs only on a Slack event the Worker
// checked and sent as chesamel-slack (apps.ts RECORDS_TOKENS). That job runs no
// model. Every reader trusts only chesamel-records' login (RECORDS_LOGIN in
// slack-approved.ts, kept equal to apps.ts's), never chesamel-bot's.
//
// The records (RECORD_MARKS): a Requester's Approve (`slack-approved`), the
// Project Manager's Approve (`slack-approved-pm`), a Lesson answer
// (`slack-lesson`), a Needs changes press on the request (`slack: needs-changes`)
// and the Requester's Needs changes reply on the pull request
// (`slack-needs-changes`). Each names its pull request's head or its Lesson,
// and lives on the pull request or request it is for, so a copy elsewhere is
// chesamel-bot's, or names another head, and never counts.
//
// #1247 (#1199 part 1): the same token opens each new Slack message's
// `slack-request` issue (openRequest), so its author is chesamel-records,
// the only one the dispatcher's `intake` gate and every reader trust.
//
// No fallback: without chesamel-records' token (its secrets not yet in the
// `agents` environment) a press records nothing and the job fails, saying so.

import { fetchWithLimit } from './rate-limit.ts';
import { redactDeep } from './redact.ts';
import { RECORDS_LOGIN, SLACK_REQUEST } from './slack-approved.ts';
import { parseRequest } from './slack-intake.ts';
import { undoOf } from './slack-undo-mark.ts';

export { RECORDS_LOGIN };

/**
 * The first-line markers of the records only chesamel-records writes. #1249
 * (#1199 part 3) adds the sixth: a pause, resume or close press in #web-pm
 * (`slack-pm-press`, slack-pm-close-pause.ts pmPressRecord()). #1240 adds the
 * seventh: the Project Manager's reply in a #web-pm item's thread, copied onto
 * its ticket (`slack-pm-reply`, slack-pm.ts pmReplyComment()), which the
 * dispatcher's `slack-pm-restart` requires.
 */
export const RECORD_MARKS = [
  '<!-- slack-approved: ',
  '<!-- slack-approved-pm: ',
  '<!-- slack-lesson: ',
  '<!-- slack: needs-changes #',
  '<!-- slack-needs-changes: ',
  '<!-- slack-pm-press: ',
  '<!-- slack-pm-reply -->',
] as const;

/** Whether `body` is one of the records (its first line opens with a record's marker). */
export const isRecord = (body: string) => RECORD_MARKS.some((m) => body.replace(/\r\n/g, '\n').split('\n')[0].startsWith(m));

/**
 * #1248 (#1199 part 2): what the `slack` job itself writes for an Undo press,
 * also with chesamel-records' token: the undo ticket (openUndoTicket()) and
 * its note on the merged pull request, `<!-- slack-undo-ticket: <n> -->`
 * (postRecord()). Not a press record of the five above, so not in RECORD_MARKS.
 */
export const UNDO_NOTE_MARK = '<!-- slack-undo-ticket: ';
const isWritable = (body: string) => isRecord(body) || body.replace(/\r\n/g, '\n').split('\n')[0].startsWith(UNDO_NOTE_MARK);

const headers = (token: string) => ({ authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' });

/** The error when the `slack` job has no chesamel-records token. */
export const NO_RECORDS_TOKEN =
  "No chesamel-records token (RECORDS_TOKEN): the App's secrets CHESAMEL_RECORDS_APP_ID and CHESAMEL_RECORDS_PRIVATE_KEY aren't in the `agents` environment yet, so this press is not recorded (#1131). chesamel-bot's copy would never count.";

/** The error when the `slack` job has no chesamel-records token to open a request with (#1247). */
export const NO_REQUEST_TOKEN =
  "No chesamel-records token (RECORDS_TOKEN): the App's secrets CHESAMEL_RECORDS_APP_ID and CHESAMEL_RECORDS_PRIVATE_KEY aren't in the `agents` environment yet, so this Slack message's request is not opened (#1247). chesamel-bot's would start nothing.";

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

// ---------------------------------------------------------------- which run and press wrote it (#1179)
//
// #1179 (finding M13 of #1134, ADR-0019): every record ends with one line
// naming the run that wrote it and the Slack press behind it, so a record can
// be traced to its run's log and to the Worker's log line for the press
// (worker/src/relay.ts pressLog(), the same user and action id):
//
//   <!-- slack-record-by: run <run URL> user <Slack member ID> action <action id, or none> -->
//
// A typed reply (the Needs changes reply) has no action: `action none`.
// Readers read a record's first lines only, so the last line changes nothing
// they decide.

/** The Slack press behind a record: who, and which button (null for a typed reply). */
export interface Press {
  user: string;
  action: string | null;
}

/** The press in a `slack` payload: its Slack user, and its button's action id when it is a click. */
export const pressOf = (p: { slack: { user: string; action?: { id: string } } }): Press => ({ user: p.slack.user, action: p.slack.action?.id ?? null });

const RECORD_BY = /^<!-- slack-record-by: run (\S+) user (\S+) action (\S+) -->$/;
const RUN_URL = /^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/\d+(?:\/attempts\/\d+)?$/;
const MEMBER = /^[UW][A-Z0-9]{2,}$/;
const ACTION_ID = /^[A-Za-z0-9_.:-]{1,255}$/;

/** This job's run, from the variables GitHub Actions sets; throws without them, so no record goes out unnamed. */
export function runUrl(env: Record<string, string | undefined> = process.env): string {
  const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: id, GITHUB_RUN_ATTEMPT: attempt } = env;
  if (!server || !repo || !id) throw new Error('No GITHUB_SERVER_URL, GITHUB_REPOSITORY or GITHUB_RUN_ID, so the record could not name its run (#1179)');
  return `${server}/${repo}/actions/runs/${id}${attempt ? `/attempts/${attempt}` : ''}`;
}

/** `body` with its last line naming the run and the press (#1179). Refuses anything that could break the line. */
export function withRecordBy(body: string, by: Press & { run: string }): string {
  if (!RUN_URL.test(by.run)) throw new Error(`bad run URL for a record: ${JSON.stringify(by.run)}`);
  if (!MEMBER.test(by.user)) throw new Error(`bad Slack user for a record: ${JSON.stringify(by.user)}`);
  if (by.action !== null && !ACTION_ID.test(by.action)) throw new Error(`bad action id for a record: ${JSON.stringify(by.action)}`);
  return `${body.replace(/\s+$/, '')}\n\n<!-- slack-record-by: run ${by.run} user ${by.user} action ${by.action ?? 'none'} -->`;
}

/** The run and press a record names on its last line, or null when it names none (a record from before #1179). */
export function recordBy(body: string | null | undefined): (Press & { run: string }) | null {
  const m = (body ?? '').replace(/\r\n/g, '\n').trimEnd().split('\n').at(-1)?.match(RECORD_BY);
  return m ? { run: m[1], user: m[2], action: m[3] === 'none' ? null : m[3] } : null;
}

/**
 * #1247 (#1199 part 1): opens a new Slack message's `slack-request` issue
 * with chesamel-records' token, so the issue's author is SLACK_REQUEST_AUTHOR,
 * the only one the dispatcher's `intake` gate and every reader trust. Refuses a
 * body that isn't a request's record (its marker, slack-intake.ts
 * requestBody), so the token opens nothing else, and refuses to run without
 * the token: no fallback to chesamel-bot, whose request would start nothing.
 */
export async function openRequest(title: string, body: string, o: { token?: string; repo?: string; fetch?: Fetch } = {}): Promise<{ number: number }> {
  const token = o.token ?? process.env.RECORDS_TOKEN ?? '';
  const repo = o.repo ?? process.env.GITHUB_REPOSITORY ?? '';
  if (!parseRequest(body) || !body.startsWith('<!-- slack-request: ')) throw new Error(`not a Slack request's record, so chesamel-records won't open it: ${JSON.stringify(body.split('\n')[0].slice(0, 200))}`);
  if (!token) throw new Error(NO_REQUEST_TOKEN);
  const res = await (o.fetch ?? fetchWithLimit)(`https://api.github.com/repos/${repo}/issues`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
    // #1222: the title and body hold a Slack user's own words, sent outside
    // github.ts, so they are scrubbed here (after the marker check above).
    body: JSON.stringify(redactDeep({ title, body, labels: [SLACK_REQUEST] })),
  });
  if (!res.ok) throw new Error(`POST /issues as ${RECORDS_LOGIN}: ${res.status} ${await res.text()}`);
  const issue = (await res.json()) as { number?: unknown };
  if (!Number.isInteger(issue.number)) throw new Error(`POST /issues as ${RECORDS_LOGIN}: no issue number in the answer`);
  return { number: issue.number as number };
}

/**
 * Posts one record as a comment on issue or pull request `n`, with
 * chesamel-records' token, ending with the run and `press` that wrote it
 * (#1179). Refuses anything that isn't a record (or #1248's undo note), so
 * the token writes nothing else, and refuses to run without the token.
 */
export async function postRecord(n: number, record: string, press: Press, o: { token?: string; repo?: string; run?: string; fetch?: Fetch } = {}): Promise<void> {
  const token = o.token ?? process.env.RECORDS_TOKEN ?? '';
  const repo = o.repo ?? process.env.GITHUB_REPOSITORY ?? '';
  if (!isWritable(record)) throw new Error(`#${n}: not a Slack record, so chesamel-records won't post it: ${JSON.stringify(record.split('\n')[0])}`);
  if (!token) throw new Error(NO_RECORDS_TOKEN);
  const body = withRecordBy(record, { ...press, run: o.run ?? runUrl() });
  const url = `https://api.github.com/repos/${repo}/issues/${n}/comments`;
  const res = await (o.fetch ?? fetchWithLimit)(url, {
    method: 'POST',
    headers: headers(token),
    // #1222: a Needs changes reply carries a Requester's typed words, sent
    // outside github.ts, so the record is scrubbed here; the markers aren't token-shaped.
    body: JSON.stringify(redactDeep({ body })),
  });
  if (!res.ok) throw new Error(`POST /issues/${n}/comments as ${RECORDS_LOGIN}: ${res.status} ${await res.text()}`);
}

/**
 * #1248: opens the undo ticket with chesamel-records' token, its body ending
 * with the run and `press` that opened it (#1179), and returns its number.
 * Refuses a body whose first line isn't the `slack-undo` marker, so the token
 * opens no other issue, and refuses to run without the token. chesamel-bot
 * adds `ready-for-agent` afterwards.
 */
export async function openUndoTicket(t: { title: string; body: string; labels: string[] }, press: Press, o: { token?: string; repo?: string; run?: string; fetch?: Fetch } = {}): Promise<{ number: number }> {
  const token = o.token ?? process.env.RECORDS_TOKEN ?? '';
  const repo = o.repo ?? process.env.GITHUB_REPOSITORY ?? '';
  if (!undoOf(t.body)) throw new Error(`not an undo ticket, so chesamel-records won't open it: ${JSON.stringify(t.body.split('\n')[0])}`);
  if (!token) throw new Error(NO_RECORDS_TOKEN);
  const body = withRecordBy(t.body, { ...press, run: o.run ?? runUrl() });
  const res = await (o.fetch ?? fetchWithLimit)(`https://api.github.com/repos/${repo}/issues`, {
    method: 'POST',
    headers: headers(token),
    // #1222: the title and body copy a pull request's title, sent outside
    // github.ts, so they are scrubbed here (after the marker check above).
    body: JSON.stringify(redactDeep({ title: t.title, body, labels: t.labels })),
  });
  if (!res.ok) throw new Error(`POST /issues as ${RECORDS_LOGIN}: ${res.status} ${await res.text()}`);
  return { number: ((await res.json()) as { number: number }).number };
}
