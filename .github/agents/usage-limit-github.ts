// The close-out half of #322, for report.ts, designer-apply.ts,
// coordinator-apply.ts and verdict.ts. When the run ended on the usage limit
// and may wait, it posts the one wait comment and writes the step output
// `wait` (base64 WaitPayload); the workflow's "Wait for the usage limit" job
// starts usage-limit-wait.yml with it by `workflow_dispatch`. The caller then
// stops: no `needs-human`, and the slot is kept (decision 3). Rules in
// usage-limit.ts.
//
// #435: waitForApiLimit() does the same for a builder Role's work job that
// failed on GitHub's API limit, reading chesamel-bot's `rate_limit` (free)
// and the work job's log. The log needs a token with `actions: read`, the
// Report job's own token as JOB_TOKEN; without it the log reads as no limit,
// so the failure stays a real failure. Since #569 the review, Coordinator and
// Designer close-outs (verdict.ts, coordinator-apply.ts, designer-apply.ts)
// call it too, each with its own job token as JOB_TOKEN. Since #739 they call
// it with `timeCap: true` when their model job hit its time cap, so a job cut
// off while github.ts waited for the reset waits too (apiLimitLogTest), and
// since #844 so does a builder's Report job when its work job hit the
// 120-minute time cap. Since #845 the Coordinator's refresh close-out
// (refresh-apply.ts) calls it both ways too, as coordinator-apply.ts does.

import { appendFileSync } from 'node:fs';
import { api, post, repo } from './github.ts';
import { fetchWithLimit } from './rate-limit.ts';
import { noteWait } from './breaker-outcome.ts';
import { apiLimitLogTest, apiLimitPlan, encodeWait, limitPlan, waitComment, WORK_JOB, type LimitPlan, type RateResource } from './usage-limit.ts';

export interface LimitRun {
  finalMessage: string | null | undefined;
  /** This run's `waits` input: how many waits came before it. */
  waits: number;
  workflow: string;
  subject: number;
  mode: string;
  head?: string;
  /** Who hit it, for the comment: "The Developer's fix run on #304". */
  who: string;
  /** Issues or pull requests to post the wait comment on. */
  commentOn: number[];
  run: string;
}

/** 'wait' when the run now waits and the caller must stop; otherwise the plan, for an escalation to name. */
export async function waitForLimit(r: LimitRun, now = new Date()): Promise<LimitPlan> {
  return startWait(r, limitPlan(r.finalMessage, now, r.waits));
}

/** Posts the wait comment and writes the `wait` output for a plan that waits. */
async function startWait(r: LimitRun, plan: LimitPlan): Promise<LimitPlan> {
  if (plan.do !== 'wait') {
    if (plan.do === 'escalate') console.log(`::notice::${plan.why}`);
    return plan;
  }
  if (!process.env.GITHUB_OUTPUT) throw new Error('GITHUB_OUTPUT is needed to pass the wait on');
  const runId = Number(process.env.GITHUB_RUN_ID);
  const reason = plan.reason === 'claude' ? {} : { reason: plan.reason };
  const payload = { workflow: r.workflow, subject: r.subject, mode: r.mode, ...(r.head ? { head: r.head } : {}), waits: plan.wait, until: plan.until.toISOString(), run_id: runId, ...reason };
  for (const n of r.commentOn) await post(`/issues/${n}/comments`, { body: waitComment({ who: r.who, until: plan.until, resets: plan.resets, wait: plan.wait, run: r.run, reason: plan.reason }) });
  appendFileSync(process.env.GITHUB_OUTPUT, `wait=${encodeWait(payload)}\n`);
  // #1292: a limit wait neither counts nor resets the circuit breaker.
  noteWait();
  console.log(`${plan.reason === 'claude' ? 'Usage' : 'GitHub API'} limit: waiting until ${payload.until} (wait ${plan.wait}), then ${r.workflow} ${r.mode} #${r.subject} again`);
  return plan;
}

/** The work job's log, or '' when it can't be read (no JOB_TOKEN, or an error). */
async function workJobLog(workJob: string): Promise<string> {
  const token = process.env.JOB_TOKEN;
  if (!token) {
    console.log("::notice::No JOB_TOKEN: the work job's log isn't read, so a failure is never taken for GitHub's API limit (#435)");
    return '';
  }
  const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
  try {
    const jobsRes = await fetchWithLimit(`https://api.github.com/repos/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}/jobs?per_page=100`, { headers });
    if (!jobsRes.ok) throw new Error(`jobs: ${jobsRes.status}`);
    const { jobs } = (await jobsRes.json()) as { jobs: { id: number; name: string }[] };
    const job = jobs.find((j) => j.name === workJob);
    if (!job) throw new Error(`no job named ${workJob}`);
    // Redirects to a signed download link; fetch drops the token on the way.
    const logRes = await fetchWithLimit(`https://api.github.com/repos/${repo}/actions/jobs/${job.id}/logs`, { headers });
    if (!logRes.ok) throw new Error(`log: ${logRes.status}`);
    return await logRes.text();
  } catch (e) {
    console.log(`::notice::The work job's log couldn't be read (${(e as Error).message}): not taken for GitHub's API limit (#435)`);
    return '';
  }
}

/**
 * #435 decision 3: a failed work job waits like the usage limit when both
 * chesamel-bot's `rate_limit` reading and the work job's log say it hit
 * GitHub's API limit. 'none' when they don't both agree. #569: the review,
 * Coordinator and Designer close-outs take the same path, naming their own
 * model job as `workJob` (MODEL_JOBS); a builder's Report job leaves it out.
 */
export async function waitForApiLimit(r: Omit<LimitRun, 'finalMessage'> & { workJob?: string; timeCap?: boolean }, now = new Date()): Promise<LimitPlan> {
  // GET /rate_limit costs nothing against the limit.
  const reading = await api<{ resources: Record<string, RateResource> }>('https://api.github.com/rate_limit');
  const resources = Object.values(reading.resources ?? {});
  const spent = resources.some((x) => x.remaining === 0 && x.reset * 1000 > now.getTime());
  // Read the log only when the reading already agrees: it is the costlier half.
  // #739: a job its time cap stopped counts only when it was waiting for the reset.
  const logHit = spent && apiLimitLogTest(r.timeCap ?? false)(await workJobLog(r.workJob ?? WORK_JOB));
  if (spent && !logHit)
    console.log(
      r.timeCap
        ? "::notice::chesamel-bot's API limit is spent, but the model job's log doesn't show it waiting for the reset when its time cap stopped it: the time cap stands (#739)"
        : "::notice::chesamel-bot's API limit is spent, but the work job's log doesn't name it: a real failure (#435)",
    );
  return startWait({ ...r, finalMessage: null }, apiLimitPlan({ resources, logHit, now, waitsSoFar: r.waits }));
}

/** A workflow input or env value as a count of earlier waits. */
export const waitsSoFar = (v: string | undefined) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);

/** This run's workflow file name, from GITHUB_WORKFLOW_REF (`owner/repo/.github/workflows/<file>@<ref>`). */
export const workflowFile = () => (process.env.GITHUB_WORKFLOW_REF ?? '').replace(/@.*$/, '').split('/').pop() ?? '';
