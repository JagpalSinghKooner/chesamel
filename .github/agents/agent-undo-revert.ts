// role-harness-developer.yml's work job in mode `undo` (#1293): the revert,
// with no model step. On main's checkout, with the job's own read-only token:
//
// - reads the undo ticket, which must be chesamel-records' with #970's
//   `slack-undo` marker first and the `agent-undo` marker second (else it
//   fails, and the Report job stops the ticket with `needs-human`);
// - finds the press record, chesamel-records' note naming this ticket on the
//   merged pull request (else it fails the same way);
// - runs `git revert --no-edit <sha>` (`-m 1` for a two-parent merge) on
//   `<n>-undo-<sha7>` (agent-undo-git.ts) and leaves the pull request's title
//   and body in .site-agent/ for the push job, as a model would;
// - on a conflict, pushes nothing: it leaves the ticket's comment and
//   .site-agent/undo.json (the conflicting files), which the push job's
//   agent-undo-tell.ts turns into the thread's reply, the breaker's comment
//   and the ticket's close.
//
//   GITHUB_TOKEN=<job token> GITHUB_REPOSITORY=owner/repo TICKET=<n> node .github/agents/agent-undo-revert.ts

import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { all, api, type Issue } from './github.ts';
import { trustedUndoOf } from './slack-undo-mark.ts';
import { UNDO_TICKET_MARK } from './slack-undo.ts';
import { RECORDS_LOGIN } from './slack-approved.ts';
import { OUTBOX } from './builder-push-rules.ts';
import { agentUndoOf, conflictComment, undoBranch, undoPr } from './agent-undo.ts';
import { revertMerge } from './agent-undo-git.ts';

type Comment = { user: { login: string } | null; body: string | null; html_url: string };

const ticket = Number(process.env.TICKET);
if (!Number.isInteger(ticket) || ticket < 1) throw new Error('TICKET is required');

const issue = await api<Issue>(`/issues/${ticket}`);
const undo = issue.pull_request ? null : trustedUndoOf({ author: issue.user?.login, body: issue.body });
const agent = agentUndoOf(issue.body);
if (!undo || !agent) throw new Error(`#${ticket} isn't an undo ticket chesamel-records opened from a breaker's Undo, so nothing is reverted`);

const record = (await all<Comment>(`/issues/${undo.pr}/comments`, 1000)).find(
  (c) => c.user?.login === RECORDS_LOGIN && (c.body ?? '').replace(/\r\n/g, '\n').split('\n')[0] === UNDO_TICKET_MARK(ticket),
);
if (!record) throw new Error(`Pull request #${undo.pr} has no press record naming #${ticket} by ${RECORDS_LOGIN}, so nothing is reverted`);

mkdirSync('.site-agent', { recursive: true });
appendFileSync('.git/info/exclude', '\n.site-agent/\n');
const write = (name: string, text: string) => writeFileSync(`.site-agent/${name}`, text);

const result = revertMerge({ sha: undo.sha, branch: undoBranch(ticket, undo.sha) });
if (result.ok) {
  const pr = undoPr({ ticket, title: issue.title, pr: undo.pr, sha: undo.sha, parents: result.parents, record: record.html_url, breaker: agent.breaker });
  write(OUTBOX.title, `${pr.title}\n`);
  write(OUTBOX.body, pr.body);
  write('undo.json', JSON.stringify({ conflict: [] }));
  console.log(`Reverted ${undo.sha.slice(0, 7)} (pull request #${undo.pr}) on ${undoBranch(ticket, undo.sha)}${result.parents > 1 ? ' with -m 1' : ''}.`);
} else {
  write(OUTBOX.comment, conflictComment({ pr: undo.pr, sha: undo.sha, files: result.files }));
  write('undo.json', JSON.stringify({ conflict: result.files }));
  console.log(`::warning::The revert of ${undo.sha.slice(0, 7)} conflicts in ${result.files.join(', ')}: aborted, nothing pushed.`);
}
