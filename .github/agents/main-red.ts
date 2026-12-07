// main-red.yml's main-red job (#792): the full suite failed on a push to main, so
// open a `role:developer` `priority:high` ticket naming the failing tests and
// the merge, as chesamel-bot, with `ready-for-agent` added last; or comment
// on the one already open, once per commit. Rules in main-red-rules.ts.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SHA=… RUN_URL=… FAILURES_FILE=failed-jobs.json
//   node .github/agents/main-red.ts
//
// FAILURES_FILE: the failed shard jobs and their annotations, read with the
// job's own token by the step before (FailedJob[] in main-red-rules.ts).

import { existsSync, readFileSync } from 'node:fs';
import { READY } from './engine.ts';
import { all, api, post, type Issue } from './github.ts';
import { MAIN_RED_COMMIT, mainRedComment, mainRedTicket, mergedPull, openMainRed, type FailedJob } from './main-red-rules.ts';

const sha = process.env.SHA ?? '';
const runUrl = process.env.RUN_URL ?? '';
if (!sha || !runUrl) throw new Error('SHA and RUN_URL are required');
// main-red.yml runs on workflow_run, after CI's push run on main finished red.
if (process.env.GITHUB_EVENT_NAME && process.env.GITHUB_EVENT_NAME !== 'workflow_run') throw new Error("Only main-red.yml, after CI's push run on main, opens a main-red ticket");

const file = process.env.FAILURES_FILE;
const jobs: FailedJob[] = file && existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as FailedJob[]) : [];

const pulls = await api<{ number: number; title: string; merged_at: string | null }[]>(`/commits/${sha}/pulls`).catch(() => []);
const subject = await api<{ commit: { message: string } }>(`/commits/${sha}`)
  .then((c) => c.commit.message.split('\n')[0])
  .catch(() => '');
const report = { sha, pull: mergedPull(pulls, subject), jobs, runUrl };

const open = openMainRed(await all<Issue>('/issues?state=open&labels=role:developer', 1000));
if (open) {
  const comments = await all<{ body: string }>(`/issues/${open.number}/comments`, 1000);
  if ((open.body ?? '').includes(MAIN_RED_COMMIT(sha)) || comments.some((c) => c.body.includes(MAIN_RED_COMMIT(sha)))) {
    console.log(`#${open.number} already names ${sha}`);
  } else {
    await post(`/issues/${open.number}/comments`, { body: mainRedComment(report) });
    console.log(`Commented on #${open.number}`);
  }
} else {
  const ticket = mainRedTicket(report);
  console.log(ticket.body);
  const issue = await post<{ number: number }>('/issues', { title: ticket.title, body: ticket.body, labels: ticket.labels });
  // Last, on its own, so the forwarder sees a labelled ticket that is ready (#460).
  await post(`/issues/${issue.number}/labels`, { labels: [READY] });
  console.log(`Opened #${issue.number}`);
}
