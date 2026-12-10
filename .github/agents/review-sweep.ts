// The sweep job of .github/workflows/review.yml (#219). No secret: it uses the
// workflow's own GITHUB_TOKEN, and never checks out a pull request.
//
// GitHub sometimes drops `workflow_run` events (about 1.5 hours on 2 Dec:
// #200 and #201 never got a review). On review.yml's schedule, and on every
// finished CI and Policy run (review-sweep.yml, #325; not label changes since #576), this finds open pull
// requests whose head commit has CI finished but no `Agent review`, and for
// each one `sweepAction` (review-rules.ts) picks what the gate would do:
//
// - retry: a red first CI attempt, re-run once (Q7), as the gate does. The
//   retry finishing wakes the gate, or the next sweep.
// - retry-preview (#819): a red first CI attempt whose Preview wait ran out
//   (the marked step, #791). The sweep holds no Cloudflare token, so it starts
//   review.yml by `workflow_dispatch` with `pr` and `sweep: true`, as for a
//   review; that run's gate finds the same red first attempt and hands it to
//   the `preview-retry` job (main only, the `agents` environment), which
//   retries the Cloudflare deploy, then re-runs CI once. The run's title
//   ("swept") keeps the next sweep from starting a second one, and the re-run
//   makes it attempt 2, so it happens once per head.
// - #1063: a later red attempt whose only red is the Preview wait (preview-down)
//   is never reviewed; once Cloudflare's own `Cloudflare Pages` finished on the
//   head, it is re-run (preview-late.yml's re-run, missed). A head whose pull
//   request changes nothing on the website reads its checks through
//   withoutPreview, so a missing Cloudflare check doesn't hold its review; so
//   does a website head Cloudflare skipped whose commit below it with the same
//   website has its green Preview (#1255, previewBelow in preview-retry.ts).
// - missing-preview (#1226): CI finished 30 minutes ago or more and the head
//   has no `Cloudflare Pages` check at all. It starts review.yml by
//   `workflow_dispatch` with `pr` and `missing_preview` (retry, rebase or
//   report, from chesamel-bot's marked comments on the pull request,
//   missingPreviewAction in review-rules.ts), whose `missing-preview` job
//   takes the step and marks it, once per head.
// - review: starts review.yml by `workflow_dispatch` with `pr` and
//   `sweep: true`, the same path as a review by hand. The gate then checks
//   everything again on that run.
//
// A head whose only `Agent review` is a "didn't run" one (a required check was
// red, #454) counts as unreviewed once every required check is green, so a
// pull request held only by its `Policy check` gets a real review after it
// clears, with no new commit.
//
// - recheck-policy (#805): a head with a green `Agent review` whose newest
//   `Policy check` isn't green and finished before that review. review.yml's
//   "Re-run the Policy check" job should have started it again; when that
//   start failed fast on the job token, or the verdict job failed after
//   posting, the sweep starts policy.yml on main by `workflow_dispatch` with
//   the pull request's number (as that job does), once per head: never when a
//   Policy run for the pull request was started since the review.
//
// #1030: a head skipped only because its CI finished inside the grace, which
// would be reviewed once the grace ends, is looked at once more by this same
// sweep after the grace (recheckWait in review-rules.ts): its CI finish may be
// the last event that wakes a sweep for a while.
//
// It never starts a second review: a head with a real `Agent review`, or a review run
// for the pull request queued or running (read from the runs' titles), is skipped,
// and so is a head whose CI finished under SWEEP_GRACE_MINUTES ago. A review
// waiting for the Claude usage limit to reset (usage-limit-wait.yml, #322)
// counts as in flight, so the sweep never starts a second one into the limit.
//
//   DRY_RUN=1 GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo node .github/agents/review-sweep.ts

import { appendFileSync } from 'node:fs';
import { all, api, post } from './github.ts';
import { AGENT_REVIEW, BOT_APP, CLOUDFLARE_PAGES, POLICY_CHECK, alreadyRerunning, shouldRetry, policyRecheckedSince, SWEEP_GRACE_MINUTES, couldNotRunPolicy, fromPolicySource, onlyDidntRun, policyRunId, recheckWait, reviewRunPull, sweepAction, type CheckRun, type PolicyRun, type SweepAction, type SweepPull, unreadablePolicyRun } from './review-rules.ts';
import { MISSING_PREVIEW_MINUTES, missingMarks, missingState, needsParent, previewMissing, type MissingState } from './review-rules.ts';
import { AGENT_PR } from './engine.ts';
import { WAIT_WORKFLOW, waitRunPull } from './usage-limit.ts';
import { onlyPreviewTimedOut, previewBelow, previewTimedOut, toCommitInfo, type CfRun, type Job } from './preview-retry.ts';
import { changedPaths, needsPreview } from './test-selection.ts';

const CI = 'ci.yml';
const REVIEW = 'review.yml';
const POLICY = 'policy.yml';
const IN_FLIGHT = ['queued', 'in_progress', 'waiting', 'requested', 'pending'];

interface Pull {
  number: number;
  user: { login: string } | null;
  head: { sha: string; repo: { full_name: string } | null };
  labels?: { name: string }[];
}
interface Run {
  id: number;
  status: string;
  conclusion: string | null;
  run_attempt: number;
  display_title: string;
  updated_at: string;
  created_at: string;
}
type Check = {
  name: string;
  status: string;
  conclusion: string | null;
  completed_at?: string | null;
  output?: { title?: string | null; summary?: string | null };
  app?: { slug: string } | null;
  external_id?: string | null;
};

const dryRun = !!process.env.DRY_RUN;
const say = (line: string) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
};

/** Pull requests with a review run queued or running, from the runs' titles. */
async function inFlight(): Promise<Set<number>> {
  const pulls = new Set<number>();
  for (const status of IN_FLIGHT) {
    const { workflow_runs } = await api<{ workflow_runs: Run[] }>(`/actions/workflows/${REVIEW}/runs?status=${status}&per_page=100`);
    for (const r of workflow_runs) {
      const n = reviewRunPull(r.display_title);
      if (n) pulls.add(n);
    }
  }
  // #322: a review waiting for the usage limit's reset is in flight too.
  for (const status of IN_FLIGHT) {
    try {
      const { workflow_runs } = await api<{ workflow_runs: Run[] }>(`/actions/workflows/${WAIT_WORKFLOW}/runs?status=${status}&per_page=100`);
      for (const r of workflow_runs) {
        const n = waitRunPull(r.display_title);
        if (n) pulls.add(n);
      }
    } catch (e) {
      console.log(`::warning::Couldn't read ${WAIT_WORKFLOW}'s runs: ${(e as Error).message}`);
    }
  }
  return pulls;
}

async function look(pr: Pull, running: Set<number>): Promise<SweepPull> {
  const sha = pr.head.sha;
  const { workflow_runs } = await api<{ workflow_runs: Run[] }>(`/actions/workflows/${CI}/runs?head_sha=${sha}&event=pull_request&per_page=1`);
  const ci = workflow_runs[0];
  const { check_runs } = await api<{ check_runs: Check[] }>(`/commits/${sha}/check-runs?filter=latest&per_page=100`);
  const checks: CheckRun[] = check_runs
    .filter(fromPolicySource)
    .map((c) => ({ name: c.name, status: c.status, conclusion: c.conclusion, summary: c.output?.summary ?? '', externalId: c.external_id ?? null, completedAt: c.completed_at ?? null, app: c.app?.slug }));
  // #371: the Policy run is read only when it matters: its check couldn't run, or CI finished within the grace
  // (a Policy re-run already finished lifts the grace), so the sweep spends no call on every other head.
  const recent = !!ci?.updated_at && Date.now() - Date.parse(ci.updated_at) < SWEEP_GRACE_MINUTES * 60_000;
  const policyId = policyRunId(couldNotRunPolicy(checks) ?? (recent ? checks.find((c) => c.name === POLICY_CHECK) : null));
  let policyRun: PolicyRun | null = null;
  if (policyId) {
    const r = await api<Run>(`/actions/runs/${policyId}`).catch(() => null);
    policyRun = r ? { id: r.id, attempt: r.run_attempt, status: r.status, updatedAt: r.updated_at } : unreadablePolicyRun(policyId);
  }
  // #819: a red first attempt the sweep would re-run (CI past its grace, no review run in flight) has its jobs
  // read (one call, only then): when the Preview wait ran out, it goes to the gate's Preview retry instead.
  // An unreadable jobs list is a plain re-run, as the gate treats it.
  let timedOut = false;
  if (ci?.status === 'completed' && shouldRetry(ci.conclusion ?? '', ci.run_attempt, false) && !recent && !running.has(pr.number)) {
    const jobs = await api<{ jobs?: Job[] }>(`/actions/runs/${ci.id}/jobs?filter=latest`).then((r) => r?.jobs ?? []).catch(() => []);
    timedOut = previewTimedOut(jobs);
  }
  // #1063: a later red attempt is read the same way (one call, only then): red only on the Preview wait, it waits
  // for Cloudflare and is never reviewed.
  let previewDown = false;
  if (ci?.status === 'completed' && ci.conclusion !== 'success' && ci.run_attempt > 1 && !recent && !running.has(pr.number)) {
    const jobs = await api<{ jobs?: Job[] }>(`/actions/runs/${ci.id}/jobs?filter=latest`).then((r) => r?.jobs ?? []).catch(() => []);
    previewDown = onlyPreviewTimedOut(jobs);
  }
  // #454: `filter=latest` shows only the newest `Agent review`. When that one didn't run, every one on the head
  // is read (one more call, only then), so an earlier real review still counts.
  const ours = (c: Check) => c.name === AGENT_REVIEW && c.app?.slug === BOT_APP;
  const reviews = check_runs.filter(ours);
  let didntRun = false;
  if (onlyDidntRun(reviews.map((c) => c.output?.title))) {
    const every = await api<{ check_runs: Check[] }>(`/commits/${sha}/check-runs?check_name=${encodeURIComponent(AGENT_REVIEW)}&filter=all&per_page=100`);
    didntRun = onlyDidntRun(every.check_runs.filter(ours).map((c) => c.output?.title));
  }
  // #1063: with no green `Cloudflare Pages` of Cloudflare's on a head still to review, its files say whether it
  // needs a Preview at all (one call, only then). A list that may be cut short (the files API stops at 3000; the
  // pulls list carries no changed_files to compare, as the gate does) needs one.
  let previewFree = false;
  const cfGreen = check_runs.some((c) => c.name === CLOUDFLARE_PAGES && c.app?.slug !== BOT_APP && c.conclusion === 'success');
  if (ci?.status === 'completed' && !cfGreen && (!reviews.length || didntRun)) {
    const files = await all<{ filename: string; previous_filename?: string }>(`/pulls/${pr.number}/files`, 3000).catch(() => null);
    previewFree = !!files && files.length < 3000 && !needsPreview(changedPaths(files));
  }
  // #1255: a website head Cloudflare skipped (no check of its own at all), whose CI went green on the Preview of
  // a commit below it with the same website, is read the same way, by the gate's rule (previewBelow): its gate
  // then counts that Preview. Read only for a green CI still to review, so other heads cost no call.
  const cfOwn = check_runs.some((c) => c.name === CLOUDFLARE_PAGES && c.app?.slug !== BOT_APP);
  if (!previewFree && !cfOwn && ci?.status === 'completed' && ci.conclusion === 'success' && (!reviews.length || didntRun)) {
    const below = await previewBelow({
      head: sha,
      read: (c) => api<Parameters<typeof toCommitInfo>[0]>(`/commits/${c}`).then(toCommitInfo),
      needs: needsPreview,
      checks: (c) => api<{ check_runs: CfRun[] }>(`/commits/${c}/check-runs?check_name=${encodeURIComponent(CLOUDFLARE_PAGES)}&per_page=20`).then((r) => r.check_runs ?? []),
    }).catch(() => null);
    previewFree = !!below;
  }
  const seen: SweepPull = {
    number: pr.number,
    author: pr.user?.login ?? '',
    fork: pr.head.repo?.full_name !== process.env.GITHUB_REPOSITORY,
    ci: ci ? { id: ci.id, status: ci.status, conclusion: ci.conclusion, attempt: ci.run_attempt, finishedAt: ci.updated_at } : null,
    reviewed: reviews.length > 0,
    didntRun,
    running: running.has(pr.number),
    checks,
    policyRun,
    review: reviews[0] ? { conclusion: reviews[0].conclusion, completedAt: reviews[0].completed_at ?? null } : null,
    previewTimedOut: timedOut,
    previewDown,
    previewFree,
    agentPr: (pr.labels ?? []).some((l) => l.name === AGENT_PR),
  };
  // #1226: no `Cloudflare Pages` check at all, 30 minutes after CI finished, on a head still to review: its
  // missing-Preview steps so far are read from chesamel-bot's marked comments (one call, two when a rebase was
  // marked on another head, to read this head's first parent). Unreadable is null: the sweep does nothing then.
  if (previewMissing(seen) && !seen.running && (!reviews.length || didntRun)) {
    seen.missing = await missingOf(pr.number, sha).catch(() => null);
  }
  return seen;
}

/** #1226: where the head stands on its missing Preview (missingState in review-rules.ts). */
async function missingOf(pr: number, sha: string): Promise<MissingState> {
  const marks = missingMarks(await all<{ user: { login: string } | null; body: string | null; created_at: string }>(`/issues/${pr}/comments`, 1000));
  const parent = needsParent(marks, sha) ? ((await api<{ parents?: { sha: string }[] }>(`/commits/${sha}`)).parents?.[0]?.sha ?? null) : null;
  return missingState(marks, sha, parent);
}

/**
 * #805: whether a Policy run for the pull request was started since its green
 * review (one call, only for a head whose `Policy check` is older than that
 * review), so the sweep starts it at most once per head.
 */
async function policyRechecked(pr: number, since: string): Promise<boolean> {
  const { workflow_runs } = await api<{ workflow_runs: Run[] }>(
    `/actions/workflows/${POLICY}/runs?event=workflow_dispatch&created=${encodeURIComponent(`>=${since}`)}&per_page=100`,
  );
  return policyRecheckedSince(workflow_runs, pr, since);
}

/**
 * Re-runs a run's failed jobs; false when it was already re-running. The gate
 * (or another sweep) can see the same first attempt at the same moment and
 * re-run it first: GitHub refusing the second counts as done (#474).
 */
async function rerun(run: number): Promise<boolean> {
  try {
    await post(`/actions/runs/${run}/rerun-failed-jobs`, {});
    return true;
  } catch (e) {
    if (!alreadyRerunning(e)) throw e;
    return false;
  }
}

/** Does what sweepAction picked for one pull request; true when it started a review. */
async function act(pr: Pull, action: SweepAction): Promise<boolean> {
  const at = `#${pr.number} at ${pr.head.sha.slice(0, 7)}`;
  if (action.do === 'skip') {
    console.log(`${at}: skip, ${action.why}`);
  } else if (action.do === 'retry') {
    if (!dryRun && !(await rerun(action.run))) say(`${at}: the red first CI attempt (run ${action.run}) is already re-running (#474)`);
    else say(`${at}: ${dryRun ? '(dry run) would re-run' : 're-ran'} the red first CI attempt's failed jobs once (Q7)`);
  } else if (action.do === 'retry-preview') {
    // #819: the gate of the run this starts hands CI run `action.run` to `preview-retry` (#791).
    if (!dryRun) await post(`/actions/workflows/${REVIEW}/dispatches`, { ref: 'main', inputs: { pr: String(pr.number), sweep: 'true' } });
    say(`${at}: CI's Preview wait ran out on its first attempt (run ${action.run}); ${dryRun ? '(dry run) would start' : 'started'} review.yml, whose \`preview-retry\` job retries the Cloudflare deploy, then re-runs CI once (#791, #819)`);
  } else if (action.do === 'missing-preview') {
    // #1226: the run's title (`Agent review: #n preview`) counts as in flight, so no sweep starts it twice; its
    // `missing-preview` job marks the step on the pull request, once per head.
    if (!dryRun) await post(`/actions/workflows/${REVIEW}/dispatches`, { ref: 'main', inputs: { pr: String(pr.number), missing_preview: action.step } });
    say(`${at}: no \`Cloudflare Pages\` check ${MISSING_PREVIEW_MINUTES} minutes or more after CI finished; ${dryRun ? '(dry run) would start' : 'started'} review.yml for the \`${action.step}\` step (#1226)`);
  } else if (action.do === 'retry-policy') {
    if (!dryRun && !(await rerun(action.run))) say(`${at}: Policy run ${action.run}, whose check couldn't run, is already re-running (#474)`);
    else say(`${at}: ${dryRun ? '(dry run) would re-run' : 're-ran'} Policy run ${action.run}, whose check couldn't run, once (#371)`);
  } else if (action.do === 'recheck-policy') {
    if (await policyRechecked(pr.number, action.since)) console.log(`${at}: skip, a Policy run was already started since its green \`Agent review\` (#805)`);
    else {
      if (!dryRun) await post(`/actions/workflows/${POLICY}/dispatches`, { ref: 'main', inputs: { pr: String(pr.number) } });
      say(`${at}: ${dryRun ? '(dry run) would start' : 'started'} the \`Policy check\` again: it finished before its green \`Agent review\` and nothing re-ran it (#805)`);
    }
  } else {
    if (!dryRun) await post(`/actions/workflows/${REVIEW}/dispatches`, { ref: 'main', inputs: { pr: String(pr.number), sweep: 'true' } });
    say(`${at}: ${dryRun ? '(dry run) would start' : 'started'} the review its \`workflow_run\` missed`);
    return true;
  }
  return false;
}

async function main() {
  const pulls = await all<Pull>('/pulls?state=open', 300);
  const running = await inFlight();
  let started = 0;
  const waiting: SweepAction[] = [];
  const again = new Set<number>();
  for (const pr of pulls) {
    const action = sweepAction(await look(pr, running));
    if (action.do === 'skip' && action.recheckAt !== undefined) {
      waiting.push(action);
      again.add(pr.number);
    }
    if (await act(pr, action)) started++;
  }
  // #1030: a head skipped only for the grace, which would be reviewed once it ends, is looked at once more by
  // this same sweep: its CI finish may be the last event for a while (six heads waited about 90 minutes on 8 Dec).
  // Only those heads, and only once: a skip in this second look never waits again, since a newer CI finish
  // woke its own sweep. The `review-sweep` group keeps any other sweep queued meanwhile, so none races it.
  const wait = recheckWait(waiting);
  if (wait !== null) {
    say(`${[...again].map((n) => `#${n}`).join(', ')}: CI finished inside the ${SWEEP_GRACE_MINUTES}-minute grace with no review in flight; looking again in ${Math.round(wait / 1000)} seconds (#1030)`);
    await new Promise((r) => setTimeout(r, wait));
    const now = await all<Pull>('/pulls?state=open', 300);
    const runningNow = await inFlight();
    for (const pr of now.filter((p) => again.has(p.number))) {
      if (await act(pr, sweepAction(await look(pr, runningNow)))) started++;
    }
  }
  say(`Swept ${pulls.length} open pull request${pulls.length === 1 ? '' : 's'}; started ${started} review${started === 1 ? '' : 's'}`);
}

await main();
