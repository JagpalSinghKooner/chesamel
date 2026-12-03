// #286: turns an `agent-pr` pull request's auto-merge off when `needs-human`
// is added to it. Run by status.yml's `auto-merge-off` job with the job's
// github.token (Pull requests write); it never checks out the pull request.
// The rules are in auto-merge-off-rules.ts.
//
// Auto-merge not on (until #76, or never turned on) logs a notice and exits
// 0. A failure to turn it off when it is on fails the run, so it shows.

import { readFileSync } from 'node:fs';
import { autoMergeOffStep, autoMergeOffTarget, type LabelEvent } from './auto-merge-off-rules.ts';
import { api, repo } from './github.ts';

async function graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await api<{ data: T; errors?: { message: string }[] }>('https://api.github.com/graphql', { method: 'POST', body: JSON.stringify({ query, variables }) });
  if (res.errors?.length) throw new Error(res.errors.map((e) => e.message).join('; '));
  return res.data;
}

const eventName = process.env.GITHUB_EVENT_NAME ?? '';
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as LabelEvent;
const pr = autoMergeOffTarget(eventName, event);

if (pr === null) {
  console.log('Not needs-human added to an agent-pr pull request: nothing to do');
} else {
  const [owner, name] = repo.split('/');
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
      process.exit(0);
    }
  }
  console.log(step.message);
}
