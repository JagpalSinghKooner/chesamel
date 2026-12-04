// The script of .github/workflows/usage-limit-wait.yml (#322). A close-out
// job started it with a WaitPayload for a run that ended on the Claude usage
// limit. Two steps, with the workflow's own GITHUB_TOKEN:
//
// - STEP=check: validates the payload (waitPayloadProblem) and writes the
//   step output `seconds` to sleep until 5 minutes after the reset.
// - STEP=retry: after the sleep, reads the state afresh and, if nothing moved
//   (retryDecision), starts the same workflow again by `workflow_dispatch`
//   with `waits` set, so a 4th limit hit escalates. Otherwise a notice.
//
// Rules in usage-limit.ts.
//
//   STEP=check|retry PAYLOAD='{…}' GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo node .github/agents/usage-limit-retry.ts

import { appendFileSync } from 'node:fs';
import { api, labels, post, type Issue } from './github.ts';
import { AGENT_REVIEW, BOT_APP } from './review-rules.ts';
import { retryDecision, retryInputs, sleepSeconds, waitPayloadProblem, type RetryState, type WaitPayload } from './usage-limit.ts';

const step = process.env.STEP ?? '';
const payload = JSON.parse(process.env.PAYLOAD || 'null') as WaitPayload;
const problem = waitPayloadProblem(payload);
if (problem) throw new Error(`Not a usage-limit wait: ${problem}`);
const p = payload;

if (step === 'check') {
  const seconds = sleepSeconds(p.until, new Date());
  console.log(`${p.workflow} ${p.mode} #${p.subject}: waiting ${seconds} seconds, until ${p.until} (wait ${p.waits})`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `seconds=${seconds}\n`);
} else if (step === 'retry') {
  // Newest first: 100 runs of one workflow cover the hours of a wait.
  const { workflow_runs: runs } = await api<{ workflow_runs: { id: number; display_title: string }[] }>(`/actions/workflows/${p.workflow}/runs?per_page=100`);
  const state: RetryState = { open: false, labels: [], newerRuns: runs.filter((r) => r.id > p.run_id).map((r) => ({ id: r.id, title: r.display_title })) };
  if (p.workflow === 'review.yml') {
    const pr = await api<{ state: string; head: { sha: string }; labels: { name: string }[] }>(`/pulls/${p.subject}`);
    const { check_runs } = await api<{ check_runs: { name: string; app: { slug: string } | null }[] }>(`/commits/${pr.head.sha}/check-runs?filter=all&per_page=100`);
    Object.assign(state, {
      open: pr.state === 'open',
      labels: pr.labels.map((l) => l.name),
      head: pr.head.sha,
      reviewed: check_runs.some((c) => c.name === AGENT_REVIEW && c.app?.slug === BOT_APP),
    });
  } else {
    const issue = await api<Issue>(`/issues/${p.subject}`);
    Object.assign(state, { open: issue.state === 'open', labels: labels(issue) });
  }
  const d = retryDecision(p, state);
  if (!d.retry) {
    console.log(`::notice::No retry of ${p.workflow} ${p.mode} #${p.subject}: ${d.why}`);
  } else {
    const inputs = retryInputs(p);
    await post(`/actions/workflows/${p.workflow}/dispatches`, { ref: 'main', inputs });
    console.log(`Started ${p.workflow} ${JSON.stringify(inputs)}`);
  }
} else throw new Error('STEP must be check or retry');
