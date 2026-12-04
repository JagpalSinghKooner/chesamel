// #286: turns an `agent-pr` pull request's auto-merge off when `needs-human`
// is added to it. #308: `needs-human` added to a ticket does the same for the
// ticket's open `agent-pr` pull requests (head branch `<n>-…`). Run by
// status.yml's `auto-merge-off` job with chesamel-bot's App token (#321: the
// job's github.token was refused); it never checks out a pull request. The
// rules are in auto-merge-off-rules.ts.
//
// Auto-merge not on (until #76, or never turned on), or a ticket with no open
// `agent-pr` pull request, logs a notice and exits 0. A failure to turn it off
// when it is on fails the run, so it shows.

import { readFileSync } from 'node:fs';
import {
  autoMergeOffStep,
  autoMergeOffTarget,
  noTicketPullRequestsMessage,
  ticketAutoMergeOffTarget,
  ticketPullRequests,
  type IssueLabelEvent,
  type LabelEvent,
  type OpenPull,
} from './auto-merge-off-rules.ts';
import { all, api, repo } from './github.ts';

async function graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await api<{ data: T; errors?: { message: string }[] }>('https://api.github.com/graphql', { method: 'POST', body: JSON.stringify({ query, variables }) });
  if (res.errors?.length) throw new Error(res.errors.map((e) => e.message).join('; '));
  return res.data;
}

const [owner, name] = repo.split('/');

/** Turns auto-merge off on `pr` when it is on; throws only when it is still on after a failed mutation. */
async function turnOff(pr: number) {
  const read = async () =>
    (
      await graphql<{ repository: { pullRequest: { id: string; state: string; autoMergeRequest: { enabledAt: string | null } | null } } }>(
        'query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){pullRequest(number:$n){id state autoMergeRequest{enabledAt}}}}',
        { owner, name, n: pr },
      )
    ).repository.pullRequest;
  const { id, state, autoMergeRequest } = await read();
  const step = autoMergeOffStep(pr, autoMergeRequest, state);
  if (step.action === 'disable') {
    try {
      await graphql('mutation($id:ID!){disablePullRequestAutoMerge(input:{pullRequestId:$id}){pullRequest{number}}}', { id });
    } catch (e) {
      // Turned off (or merged) in between: harmless. Still on: fail, so it shows.
      const now = await read();
      const again = autoMergeOffStep(pr, now.autoMergeRequest, now.state);
      if (again.action === 'disable') throw e;
      console.log(again.message);
      return;
    }
  }
  console.log(step.message);
}

const eventName = process.env.GITHUB_EVENT_NAME ?? '';
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as LabelEvent & IssueLabelEvent;
const pr = autoMergeOffTarget(eventName, event);
const ticket = ticketAutoMergeOffTarget(eventName, event);

if (pr !== null) {
  await turnOff(pr);
} else if (ticket !== null) {
  const pulls = ticketPullRequests(ticket, await all<OpenPull>('/pulls?state=open'));
  if (pulls.length === 0) console.log(noTicketPullRequestsMessage(ticket));
  const failed: string[] = [];
  for (const n of pulls) {
    try {
      await turnOff(n);
    } catch (e) {
      // Try every pull request, then fail once, naming each.
      console.log(`::error::Auto-merge still on for #${n}: ${(e as Error).message}`);
      failed.push(`#${n}`);
    }
  }
  if (failed.length) throw new Error(`Couldn't turn auto-merge off for ${failed.join(', ')} (#${ticket} got needs-human)`);
} else {
  console.log('Not needs-human added to an agent-pr pull request or a ticket: nothing to do');
}
