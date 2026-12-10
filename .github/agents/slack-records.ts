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
// No fallback: without chesamel-records' token (its secrets not yet in the
// `agents` environment) a press records nothing and the job fails, saying so.

import { fetchWithLimit } from './rate-limit.ts';
import { RECORDS_LOGIN } from './slack-approved.ts';

export { RECORDS_LOGIN };

/** The first-line markers of the records only chesamel-records writes. */
export const RECORD_MARKS = ['<!-- slack-approved: ', '<!-- slack-approved-pm: ', '<!-- slack-lesson: ', '<!-- slack: needs-changes #', '<!-- slack-needs-changes: '] as const;

/** Whether `body` is one of the records (its first line opens with a record's marker). */
export const isRecord = (body: string) => RECORD_MARKS.some((m) => body.replace(/\r\n/g, '\n').split('\n')[0].startsWith(m));

/** The error when the `slack` job has no chesamel-records token. */
export const NO_RECORDS_TOKEN =
  "No chesamel-records token (RECORDS_TOKEN): the App's secrets CHESAMEL_RECORDS_APP_ID and CHESAMEL_RECORDS_PRIVATE_KEY aren't in the `agents` environment yet, so this press is not recorded (#1131). chesamel-bot's copy would never count.";

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Posts one record as a comment on issue or pull request `n`, with
 * chesamel-records' token. Refuses anything that isn't a record, so the token
 * writes nothing else, and refuses to run without the token.
 */
export async function postRecord(n: number, body: string, o: { token?: string; repo?: string; fetch?: Fetch } = {}): Promise<void> {
  const token = o.token ?? process.env.RECORDS_TOKEN ?? '';
  const repo = o.repo ?? process.env.GITHUB_REPOSITORY ?? '';
  if (!isRecord(body)) throw new Error(`#${n}: not a Slack record, so chesamel-records won't post it: ${JSON.stringify(body.split('\n')[0])}`);
  if (!token) throw new Error(NO_RECORDS_TOKEN);
  const url = `https://api.github.com/repos/${repo}/issues/${n}/comments`;
  const res = await (o.fetch ?? fetchWithLimit)(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) throw new Error(`POST /issues/${n}/comments as ${RECORDS_LOGIN}: ${res.status} ${await res.text()}`);
}
