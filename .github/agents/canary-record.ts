// The canary job (#1289) in role-developer.yml (and its copies) and review.yml,
// and since #1291 in role-coordinator.yml, role-designer.yml and consolidation.yml:
// no model, chesamel-bot's token with Checks write only. It judges the canary
// the work or Review job ran (canary-rules.ts) and posts one check run,
// `Canary (<role>)`, on the commit the canary ran on, linking this run. A
// canary that ended on the Claude usage limit records nothing: it writes the
// `wait` output for the workflow's "Wait for the usage limit" job and posts no
// comment anywhere (#322). It never comments on, labels or edits any issue or
// pull request.
//
//   SHA=<commit> OUTCOME=success|failure|… CAP=turns|'' STARTED=<epoch s> ENDED=<epoch s> SUMMARY=<base64> \
//   [VERDICT_FILE=verdict/verdict.json] WAITS=0 RUN_URL=… GITHUB_TOKEN=… node .github/agents/canary-record.ts
//
// The Role comes from the workflow's file name (canaryRoleOf()). A workflow
// with no job that may wait for the usage limit (Consolidation) records the
// limit as a failure instead (canaryPlan(), #1291).

import { existsSync, readFileSync } from 'node:fs';
import { post } from './github.ts';
import { canaryCheck, canaryPlan, checkRunBody, type CanaryRun } from './canary-rules.ts';
import { decode } from './run-summary.ts';
import { waitForLimit, waitsSoFar, workflowFile } from './usage-limit-github.ts';
import { CANARY_MODE, canaryRoleOf } from './canary-request.ts';

const env = process.env;
const role = canaryRoleOf(env.GITHUB_WORKFLOW_REF);
if (!role) throw new Error(`No Role for ${env.GITHUB_WORKFLOW_REF}`);
const sha = env.SHA ?? '';
if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`SHA must be the 40-character commit the canary ran on, not ${JSON.stringify(sha)}`);
const runUrl = env.RUN_URL ?? '';

const started = Number(env.STARTED);
const ended = Number(env.ENDED) || Math.floor(Date.now() / 1000);
const seconds = Number.isInteger(started) && started > 0 && ended >= started ? ended - started : null;
const verdictFile = env.VERDICT_FILE ?? '';
const run: CanaryRun = {
  role,
  outcome: env.OUTCOME ?? '',
  cap: env.CAP ?? '',
  seconds,
  summary: decode(env.SUMMARY),
  answer: verdictFile && existsSync(verdictFile) ? readFileSync(verdictFile, 'utf8') : null,
};

const waits = waitsSoFar(env.WAITS);
const plan = canaryPlan(run, new Date(), waits);
if (plan.do === 'wait') {
  // The one wait path every run takes (#322), with no comment: a canary has nothing to comment on.
  await waitForLimit({ finalMessage: run.summary?.finalMessage, waits, workflow: workflowFile(), subject: 0, mode: CANARY_MODE, head: sha, who: `The ${role} canary`, commentOn: [], run: runUrl });
  console.log(`${canaryCheck(role)}: waiting for the usage limit, so nothing is recorded on ${sha} yet`);
} else {
  await post('/check-runs', checkRunBody({ role, sha, runUrl, verdict: plan.verdict }));
  console.log(`${canaryCheck(role)} on ${sha}: ${plan.verdict.conclusion} (${plan.verdict.title})`);
  if (plan.verdict.conclusion !== 'success') console.log(`::error::${canaryCheck(role)} failed: ${plan.verdict.title}`);
}
