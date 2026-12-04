// The close-out half of #322, for report.ts, designer-apply.ts,
// coordinator-apply.ts and verdict.ts. When the run ended on the usage limit
// and may wait, it posts the one wait comment and writes the step output
// `wait` (base64 WaitPayload); the workflow's "Wait for the usage limit" job
// starts usage-limit-wait.yml with it by `workflow_dispatch`. The caller then
// stops: no `needs-human`, and the slot is kept (decision 3). Rules in
// usage-limit.ts.

import { appendFileSync } from 'node:fs';
import { post } from './github.ts';
import { encodeWait, limitPlan, waitComment, type LimitPlan } from './usage-limit.ts';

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
  const plan = limitPlan(r.finalMessage, now, r.waits);
  if (plan.do !== 'wait') {
    if (plan.do === 'escalate') console.log(`::notice::${plan.why}`);
    return plan;
  }
  if (!process.env.GITHUB_OUTPUT) throw new Error('GITHUB_OUTPUT is needed to pass the wait on');
  const runId = Number(process.env.GITHUB_RUN_ID);
  const payload = { workflow: r.workflow, subject: r.subject, mode: r.mode, ...(r.head ? { head: r.head } : {}), waits: plan.wait, until: plan.until.toISOString(), run_id: runId };
  for (const n of r.commentOn) await post(`/issues/${n}/comments`, { body: waitComment({ who: r.who, until: plan.until, resets: plan.resets, wait: plan.wait, run: r.run }) });
  appendFileSync(process.env.GITHUB_OUTPUT, `wait=${encodeWait(payload)}\n`);
  console.log(`Usage limit: waiting until ${payload.until} (wait ${plan.wait}), then ${r.workflow} ${r.mode} #${r.subject} again`);
  return plan;
}

/** A workflow input or env value as a count of earlier waits. */
export const waitsSoFar = (v: string | undefined) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);

/** This run's workflow file name, from GITHUB_WORKFLOW_REF (`owner/repo/.github/workflows/<file>@<ref>`). */
export const workflowFile = () => (process.env.GITHUB_WORKFLOW_REF ?? '').replace(/@.*$/, '').split('/').pop() ?? '';
