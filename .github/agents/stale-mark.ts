// After every merge (#633, ADR-0013 decision 6): labels `stale` every open
// ticket whose body names a file the merged pull request changed. A plain
// script, no model. Rules in stale-rules.ts.
//
// Runs in .github/workflows/dispatcher.yml's after-merge job, as
// chesamel-bot, for every merged pull request the forwarder passes on (the
// Project Manager's and local windows' too, not only `agent-pr`), after
// after-merge.ts has closed the merged ticket. It never checks out or runs
// the pull request: it reads its file list from the API.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo PR_NUMBER=123 node .github/agents/stale-mark.ts

import { appendFileSync } from 'node:fs';
import { ticketOf } from './engine.ts';
import { HttpError, all, api, labels, post, type Issue } from './github.ts';
import { STALE, changedFiles, staleTickets } from './stale-rules.ts';

const number = Number(process.env.PR_NUMBER);
if (!number) throw new Error('PR_NUMBER is required');
const log: string[] = [];
const say = (line: string) => {
  console.log(line);
  log.push(line);
};

async function main() {
  const pr = await api<{ merged_at: string | null; body: string | null; head: { ref: string } }>(`/pulls/${number}`);
  if (!pr.merged_at) return say(`#${number} is not merged: nothing is stale`);
  // GitHub lists at most 3,000 files of a pull request.
  const files = changedFiles(await all<{ filename: string; previous_filename?: string }>(`/pulls/${number}/files`, 3000));
  const open = (await all<Issue>('/issues?state=open', 1000)).map((i) => ({ number: i.number, author: i.user?.login ?? '', labels: labels(i), body: i.body, pull: !!i.pull_request }));
  const stale = staleTickets(open, files, ticketOf(pr.body, pr.head.ref));
  say(`#${number} changed ${files.length} file${files.length === 1 ? '' : 's'}; ${stale.length} open ticket${stale.length === 1 ? '' : 's'} name one`);
  if (!stale.length) return;
  await post('/labels', { name: STALE, color: 'c5def5', description: 'A merge changed a file this ticket names: refreshed before it starts (#633)' }).catch((e: HttpError) => {
    if (e.status !== 422) throw e; // it exists
  });
  for (const t of stale) {
    await post(`/issues/${t.number}/labels`, { labels: [STALE] });
    say(`#${t.number}: ${STALE} (names ${t.files.map((f) => `\`${f}\``).join(', ')})`);
  }
}

try {
  await main();
} finally {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Stale tickets (#633)\n\n${log.map((l) => `- ${l}`).join('\n')}\n`);
}
