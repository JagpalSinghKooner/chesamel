// After a merge that changes how agents run (#1290, ADR-0020 decisions 1 and
// 2): sends kind `canary` for the merge commit, as chesamel-bot, so the
// Developer's and the Reviewer's canaries (#1289) run before any ticket
// starts, with (#1291) the canary of each other model workflow whose own files
// the merge touched (canaryRolesFor()). A merge changing nothing under
// CANARY_PREFIXES sends nothing. Rules in canary-hold.ts and canary-request.ts.
//
// Runs in .github/workflows/dispatcher.yml's after-merge job for every merged
// pull request the forwarder passes on. It reads the file list from the API
// and never checks out or runs the pull request.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo PR_NUMBER=123 node .github/agents/canary-start.ts

import { appendFileSync } from 'node:fs';
import { all, api, dispatch } from './github.ts';
import { changedFiles } from './stale-rules.ts';
import { canaryPayload, startsCanary } from './canary-hold.ts';
import { canaryRolesFor } from './canary-request.ts';

const number = Number(process.env.PR_NUMBER);
if (!number) throw new Error('PR_NUMBER is required');
const log: string[] = [];
const say = (line: string) => {
  console.log(line);
  log.push(line);
};

async function main() {
  const pr = await api<{ merged_at: string | null; merge_commit_sha: string | null }>(`/pulls/${number}`);
  if (!pr.merged_at || !pr.merge_commit_sha) return say(`#${number} is not merged: no canary`);
  // GitHub lists at most 3,000 files of a pull request; a rename counts by both names.
  const files = changedFiles(await all<{ filename: string; previous_filename?: string }>(`/pulls/${number}/files`, 3000));
  if (!startsCanary(files)) return say(`#${number} changed nothing on how agents run: no canary`);
  const payload = canaryPayload({ sha: pr.merge_commit_sha, pull: number, roles: canaryRolesFor(files) });
  await dispatch(payload);
  say(`#${number} changed how agents run: canaries started for ${pr.merge_commit_sha.slice(0, 7)} (${payload.canary!.workflows.join(', ')})`);
}

try {
  await main();
} finally {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Canaries (#1290)\n\n${log.map((l) => `- ${l}`).join('\n')}\n`);
}
