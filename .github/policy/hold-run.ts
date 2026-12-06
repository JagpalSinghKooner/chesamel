// production-hold.yml's script (#218): decides what a `production-red`
// change or a passing production check does to the hold (hold.ts), and
// comments on a red issue closed too early.
//
// - MODE=decide (GITHUB_TOKEN, read only) writes to $GITHUB_OUTPUT:
//     rerun    re-run every open pull request's Policy check
//     lift     wake the dispatcher with a `manual` payload
//     comment  the closed issue still holds: comment on it
//     sha      main's head that the hold waits for
//   EVENT=issues ACTION=closed ISSUE=212 ISSUE_STATE=closed, or
//   EVENT=workflow_run RUN_ID=123 (a successful push run of the production check).
// - MODE=comment (chesamel-bot's token) posts closedEarlyComment() on ISSUE,
//   once per waiting commit, and only if the hold still waits on it.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo MODE=decide EVENT=issues ACTION=closed ISSUE=212 node .github/policy/hold-run.ts

import { appendFileSync } from 'node:fs';
import { fetchWithLimit } from './rate-limit.ts';
import { printCallCountAtExit } from './call-count.ts';
import { HOLD_MARKER, closedEarlyComment, liftedBy, productionHold, readCheckedHoldInput } from './hold.ts';

const token = process.env.GITHUB_TOKEN ?? '';
const repo = process.env.GITHUB_REPOSITORY ?? '';
const mode = process.env.MODE;
if (!token || !repo || (mode !== 'decide' && mode !== 'comment')) throw new Error('GITHUB_TOKEN, GITHUB_REPOSITORY and MODE (decide or comment) are required');
// #466: the step's summary says how many GitHub calls this run made.
printCallCountAtExit();

const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  // #435: a call refused for GitHub's API limit waits for the reset and is tried once more.
  const res = await fetchWithLimit(`https://api.github.com/repos/${repo}${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}
const get = <T>(path: string) => api<T>(path);

function output(values: Record<string, string>) {
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}`);
  console.log(lines.join('\n'));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join('\n') + '\n');
}

async function decide() {
  const input = await readCheckedHoldInput(get);
  const hold = productionHold(input);
  if (process.env.EVENT === 'workflow_run') {
    const lift = liftedBy(input, Number(process.env.RUN_ID));
    console.log(lift ? 'This passing check ended the hold' : hold ? 'Still held' : 'Nothing was held');
    return output({ rerun: String(lift), lift: String(lift), comment: 'false', sha: '' });
  }
  // A production-red issue changed: the Policy checks read the new state.
  const action = process.env.ACTION;
  const issue = Number(process.env.ISSUE);
  const ended = action === 'closed' || (action === 'unlabeled' && process.env.ISSUE_STATE === 'open');
  const waitsOn = action === 'closed' && hold && !hold.open && hold.issue === issue ? hold.sha : '';
  console.log(hold ? `Held: ${JSON.stringify(hold)}` : 'Not held');
  output({ rerun: 'true', lift: String(ended && hold === null), comment: String(!!waitsOn), sha: waitsOn });
}

async function comment() {
  const issue = Number(process.env.ISSUE);
  const hold = productionHold(await readCheckedHoldInput(get));
  // The check may have passed between the two jobs.
  if (!hold || hold.open || hold.issue !== issue) return console.log('No longer waiting: no comment');
  const comments = await api<{ body: string }[]>(`/issues/${issue}/comments?per_page=100`);
  if (comments.some((c) => c.body.includes(HOLD_MARKER(hold.sha)))) return console.log(`#${issue} already says it waits on ${hold.sha}`);
  await api(`/issues/${issue}/comments`, { method: 'POST', body: JSON.stringify({ body: closedEarlyComment(hold) }) });
  console.log(`Commented on #${issue}: waits for a green production check on ${hold.sha}`);
}

await (mode === 'decide' ? decide() : comment());
