// preview-late.yml (#1063 decision 4): Cloudflare's own `Cloudflare Pages`
// check run finished on commit SHA. For each open pull request that commit
// belongs to (its head, or any commit below it: GitHub's commit-to-pulls
// lookup; a re-run that finds no Preview only waits again), CI's latest run on
// the head that ended red on the Preview wait (lateRerun) has its failed
// jobs re-run, with the workflow's own job token (actions: write).
// chesamel-bot gets no Actions
// permission (decision 7). A run already re-running counts as done (#474).
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SHA=<commit> PRS='[12]' node .github/agents/preview-late.ts

import { appendFileSync } from 'node:fs';
import { api, post, repo } from './github.ts';
import { lateRerun, type Job } from './preview-retry.ts';
import { alreadyRerunning } from './review-rules.ts';

const sha = process.env.SHA ?? '';
if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('SHA is required');
const say = (line: string) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
};

interface Pull {
  number: number;
  state: string;
  head: { sha: string; repo: { full_name: string } | null };
}
interface Run {
  id: number;
  status: string;
  conclusion: string | null;
}

// The event names the pull requests whose head is this commit; GitHub's commit-to-pulls lookup adds those it sits below.
const named = (JSON.parse(process.env.PRS || '[]') as number[]).filter(Number.isInteger);
const below = await api<Pull[]>(`/commits/${sha}/pulls?per_page=100`).catch(() => [] as Pull[]);
const numbers = [...new Set([...named, ...below.map((p) => p.number)])];
if (!numbers.length) say(`${sha.slice(0, 7)}: no open pull request has this commit`);

for (const number of numbers) {
  const pr = below.find((p) => p.number === number) ?? (await api<Pull>(`/pulls/${number}`).catch(() => null));
  if (!pr || pr.state !== 'open' || pr.head.repo?.full_name !== repo) continue;
  const head = pr.head.sha;
  const { workflow_runs } = await api<{ workflow_runs: Run[] }>(`/actions/workflows/ci.yml/runs?head_sha=${head}&event=pull_request&per_page=1`);
  const ci = workflow_runs[0];
  if (!ci || ci.status !== 'completed' || ci.conclusion === 'success') {
    say(`#${number} at ${head.slice(0, 7)}: CI is ${ci ? `${ci.status} ${ci.conclusion ?? ''}`.trim() : 'not run'}, so nothing to re-run`);
    continue;
  }
  const jobs = await api<{ jobs?: Job[] }>(`/actions/runs/${ci.id}/jobs?filter=latest`).then((r) => r?.jobs ?? []).catch(() => [] as Job[]);
  if (!lateRerun(ci, jobs)) {
    say(`#${number} at ${head.slice(0, 7)}: CI run ${ci.id} is red for another reason, so it isn't re-run here`);
    continue;
  }
  try {
    await post(`/actions/runs/${ci.id}/rerun-failed-jobs`, {});
    say(`#${number} at ${head.slice(0, 7)}: Cloudflare finished after CI's Preview wait ran out, so CI run ${ci.id}'s failed jobs re-run (#1063)`);
  } catch (e) {
    if (!alreadyRerunning(e)) throw e;
    say(`#${number} at ${head.slice(0, 7)}: CI run ${ci.id}'s failed jobs are already re-running (#474)`);
  }
}
