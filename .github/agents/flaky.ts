// review.yml's `flaky` job (#794): after a CI attempt that passed, reads
// whether the attempt before it failed and, if so, which tests failed there
// (Playwright's GitHub annotations on the failed jobs), then opens one
// `role:developer` ticket per test, `ready-for-agent` added last, or comments
// on the open one. Rules in flaky-rules.ts.
//
// GITHUB_TOKEN is chesamel-bot's (Issues write), since `ready-for-agent`
// starts an agent only when chesamel-bot adds it (apps.ts). JOB_TOKEN is the
// job's own (actions: read, checks: read), for the run's attempts, jobs and
// annotations, which chesamel-bot's token doesn't read.

import { appendFileSync, readFileSync } from 'node:fs';
import { api, post, type Issue } from './github.ts';
import { FLAKY_LABEL, flakyPlan, flakyRerun, flakyTests, type Annotation } from './flaky-rules.ts';

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8'));
const jobToken = process.env.JOB_TOKEN ?? '';
const read = <T>(path: string) => api<T>(path, { headers: { authorization: `Bearer ${jobToken}` } });
const say = (line: string) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
};

interface Job {
  name: string;
  conclusion: string | null;
  check_run_url: string;
}

async function main() {
  const run = event.workflow_run;
  const attempt = Number(run?.run_attempt);
  if (!run || attempt < 2) return say('Not a re-run: nothing to check');
  const previous = await read<{ conclusion: string | null }>(`/actions/runs/${run.id}/attempts/${attempt - 1}`);
  if (!flakyRerun({ conclusion: run.conclusion, attempt }, previous)) return say(`Attempt ${attempt} ${run.conclusion} after ${previous.conclusion}: no flake`);

  const { jobs } = await read<{ jobs: Job[] }>(`/actions/runs/${run.id}/attempts/${attempt - 1}/jobs?per_page=100`);
  const failed = jobs.filter((j) => j.conclusion === 'failure');
  const annotations: Annotation[] = [];
  for (const j of failed) annotations.push(...(await read<Annotation[]>(`${j.check_run_url}/annotations?per_page=100`)));
  const tests = flakyTests(annotations);
  if (!tests.length) return say(`Attempt ${attempt - 1} failed (${failed.map((j) => j.name).join(', ') || 'no failed job'}) with no failing test named: nothing to open`);

  const open = await api<(Issue & { body: string | null })[]>(`/issues?state=open&labels=${FLAKY_LABEL}&per_page=100`);
  const plan = flakyPlan(
    tests,
    open.filter((i) => !i.pull_request),
    {
      repo: process.env.GITHUB_REPOSITORY ?? '',
      runId: run.id,
      failedAttempt: attempt - 1,
      passedAttempt: attempt,
      sha: run.head_sha,
      pr: Number(run.pull_requests?.[0]?.number) || null,
      failedJobs: failed.map((j) => j.name),
    },
  );
  if (plan.some((a) => a.do === 'open')) {
    await post('/labels', { name: FLAKY_LABEL, color: 'fbca04', description: 'A test that failed, then passed on a re-run (#794)' }).catch((e: { status?: number }) => {
      if (e.status !== 422) throw e; // already there
    });
  }
  for (const a of plan) {
    if (a.do === 'comment') {
      await post(`/issues/${a.issue}/comments`, { body: a.body });
      say(`\`${a.key}\` flaked again: commented on #${a.issue}`);
      continue;
    }
    const created = await post<Issue>('/issues', { title: a.title, body: a.body, labels: a.labels });
    await post(`/issues/${created.number}/labels`, { labels: [a.last] });
    say(`\`${a.key}\` flaked: opened #${created.number}`);
  }
}

await main();
