// The verdict job of .github/workflows/review.yml (#24 item 3). It never checks
// out or runs the pull request's code, and never runs the model's output: it
// reads the output as data, validates it against the schema in the repo, and:
//
// - posts `Agent review` (success or failure) on the head commit, and one
//   review comment listing the findings;
// - on an `agent-pr` pull request, wakes the ticket's Role for a fix round (#80 Q67)
//   (repository_dispatch, kind `fix`) or, at the cap or a failed run, adds
//   `needs-human` to the ticket and the pull request and @mentions the
//   Project Manager (Q2 to Q8);
// - #171 Q3: a `blocked` verdict (the Reviewer couldn't do a Required step),
//   or Q2's backstop (the review job's run summary shows a Required command
//   refused and never run afterwards): `Agent review` red as `Blocked`, never
//   a pass and never a fix round; on an `agent-pr` pull request `needs-human`
//   on the ticket and the pull request;
// - when only `URL parity on Preview` is red and the branch is missing a
//   commit on `main` that touched `public/_redirects` or `urls/**`, posts
//   `Behind main` instead and starts the ticket's Role in mode `rebase`
//   (repository_dispatch, kind `rebase`), which is never a fix round (#221);
// - on a send-back whose ticket has one `role:` label, writes the Diary entry
//   (#25): `design-brief` findings to the Designer's Diary when a Designer
//   ticket blocks the ticket, the rest to the ticket's Role (Q1, decision 34).
// - #789: findings with `cause: on-main` (problems already on main, always a
//   note) go on one cleanup ticket (`cleanup`, `needs-triage`), opened when
//   none is open, else commented with only the ones it doesn't list yet.
//
// - #1225: a green review of an `agent-pr` pull request whose ticket is
//   `in-progress` wakes the fill (kind `freed`), which frees the slot when
//   the pull request now waits only for the Project Manager (`awaiting-pm`).
//
// - #322: a review that ended on the Claude usage limit posts no `Agent review`
//   and no label: it comments on the pull request and waits for the reset,
//   then reviews the same head again (usage-limit-github.ts).
//
// GITHUB_TOKEN is chesamel-bot's token for this job (Checks, Pull requests and
// Issues write); DISPATCH_TOKEN is the job's own GITHUB_TOKEN (contents: write),
// used only for repository_dispatch.

import { existsSync, readFileSync } from 'node:fs';
import { BOT, EVENT_TYPE, IN_PROGRESS, NEEDS_HUMAN, prRole, wakesFillAfterReview, whichCap, type Payload } from './engine.ts';
import { all, api, labels, post, removeLabel, repo, type Issue } from './github.ts';
import { diaryRole, reviewFeedback, routeFindings } from './diary-rules.ts';
import { decode, renderBlocked } from './run-summary.ts';
import { blockedReason } from './required-steps.ts';
import { writeEntry } from './diary.ts';
import { countedFetch } from './call-count.ts';
import { waitForApiLimit, waitForLimit, waitsSoFar } from './usage-limit-github.ts';
import { MODEL_JOBS } from './usage-limit.ts';
import { CLEANUP_LABEL, cleanupPlan, isCleanup, onMainFindings } from './cleanup-rules.ts';
import { isSlackRequest } from './slack-approval.ts';
import {
  AGENT_REVIEW,
  BOT_APP,
  REBASE,
  REVIEW_TIMEOUT_MINUTES,
  behindMain,
  escalation,
  nextAction,
  parseVerdict,
  posted,
  quiet,
  onlyUrlParityRed,
  roundsBefore as roundsBeforeReview,
  urlCommitsMissing,
  type Head,
  type MainCommit,
  type Outcome,
  type Schema,
  type Verdict,
} from './review-rules.ts';

const env = (k: string) => process.env[k] ?? '';
const number = Number(env('PR_NUMBER'));
const sha = env('SHA');
const go = env('GO'); // review | red
const ticket = Number(env('TICKET')) || null;
const agentPr = env('AGENT_PR') === 'true';
const run = env('RUN_URL');
// #793: a re-review of a head a fix run left unchanged (the gate checked it had a review): its failure is a round.
const unchanged = env('UNCHANGED') === 'true';
if (!number || !sha || !['review', 'red'].includes(go)) throw new Error('PR_NUMBER, SHA and GO (review or red) are required');

async function dispatch(payload: Payload) {
  // #466: counted in the run's summary line, as the client's calls are.
  const res = await countedFetch(`https://api.github.com/repos/${repo}/dispatches`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env('DISPATCH_TOKEN')}`, accept: 'application/vnd.github+json' },
    body: JSON.stringify({ event_type: EVENT_TYPE, client_payload: payload }),
  });
  if (!res.ok) throw new Error(`repository_dispatch: ${res.status} ${await res.text()}`);
  console.log(`repository_dispatch ${EVENT_TYPE}: ${JSON.stringify(payload)}`);
}

type Run = { name: string; head_sha: string; output: { title: string | null }; app: { slug: string } | null };
const ours = (r: Run) => r.app?.slug === BOT_APP;

/** Every head commit of the pull request, with the `Agent review` and `Rebase` checks chesamel-bot posted on it. */
async function history(): Promise<Head[]> {
  const commits = await all<{ sha: string }>(`/pulls/${number}/commits`, 250);
  const heads: Head[] = [];
  for (const c of commits) {
    const runs = (await api<{ check_runs: Run[] }>(`/commits/${c.sha}/check-runs?filter=all&per_page=100`)).check_runs.filter(ours);
    heads.push({
      sha: c.sha,
      reviews: runs.filter((r) => r.name === AGENT_REVIEW).map((r) => r.output.title ?? ''),
      rebase: runs.some((r) => r.name === REBASE),
    });
  }
  return heads;
}

/**
 * #221 Q16: the commits on `main` the head is missing that touched
 * `public/_redirects` or `urls/**`. A lookup that fails is logged and treated
 * as none, so the red counts as it did before.
 */
async function urlCommitsBehind(): Promise<string[]> {
  try {
    const cmp = await api<{ commits: { sha: string }[] }>(`/compare/${sha}...main`);
    const missing: MainCommit[] = [];
    for (const c of cmp.commits) {
      const commit = await api<{ files?: { filename: string }[] }>(`/commits/${c.sha}`);
      missing.push({ sha: c.sha, files: (commit.files ?? []).map((f) => f.filename) });
    }
    return urlCommitsMissing(missing);
  } catch (e) {
    console.log(`::warning::Couldn't compare ${sha.slice(0, 7)} with main, so the red counts as normal: ${(e as Error).message}`);
    return [];
  }
}

// #322: set when the review hit the usage limit and may not wait again.
let limitWhy = '';

/** What happened: from the gate (red), the review job's result and caps (Q4), and the validated output (Q1, Q6). */
function judge(): { outcome: Outcome; verdict?: Verdict; reasons?: string[]; problem?: string } {
  if (go === 'red') return { outcome: 'red-check', reasons: JSON.parse(env('REASONS') || '[]') };
  const cap = whichCap(env('CAP'), env('RESULT'), Number(env('MINUTES') || 0), REVIEW_TIMEOUT_MINUTES);
  if (cap === 'turns') return { outcome: 'run-failed', problem: 'it hit the turn cap (`--max-turns 80`)' };
  // #739: a time cap that cut off an API-limit wait after the last of the 3 waits names that.
  if (cap === 'time') return { outcome: 'run-failed', problem: limitWhy || `it hit the time cap (\`timeout-minutes: ${REVIEW_TIMEOUT_MINUTES}\`)` };
  if (limitWhy) return { outcome: 'run-failed', problem: limitWhy };
  if (env('RESULT') !== 'success') return { outcome: 'run-failed', problem: `the review job ended as ${env('RESULT') || 'unknown'}` };
  // #171 Q2: a Required command refused and never run afterwards blocks, whatever the verdict says.
  const blocked = decode(env('SUMMARY'))?.blocked ?? [];
  if (blocked.length) return { outcome: 'blocked', problem: `${blockedReason(blocked)}\n\n${renderBlocked(blocked)}` };
  const file = env('VERDICT_FILE');
  const raw = file && existsSync(file) ? readFileSync(file, 'utf8') : '';
  const schema = JSON.parse(readFileSync('.github/agents/review-verdict.schema.json', 'utf8')) as Schema;
  const parsed = parseVerdict(raw, schema);
  if (!parsed.ok) return { outcome: 'run-failed', problem: parsed.problem };
  return { outcome: parsed.outcome, verdict: parsed.verdict };
}

async function main() {
  const pr = await api<{ state: string; head: { sha: string } }>(`/pulls/${number}`);
  if (pr.state !== 'open' || pr.head.sha !== sha) return console.log(`#${number} is ${pr.state} at ${pr.head.sha.slice(0, 7)}, not ${sha.slice(0, 7)}: nothing posted`);

  // #322: a review that ended on the usage limit waits for the reset instead.
  if (go === 'review') {
    const limit = await waitForLimit({ finalMessage: decode(env('SUMMARY'))?.finalMessage, waits: waitsSoFar(env('WAITS')), workflow: 'review.yml', subject: number, mode: 'review', head: sha, who: `The \`Agent review\` of ${sha.slice(0, 7)}`, commentOn: [number], run });
    if (limit.do === 'wait') return;
    if (limit.do === 'escalate') limitWhy = limit.why;
    // #569: a review job that failed on GitHub's API limit waits as a builder's does (#435).
    if (limit.do === 'none' && !whichCap(env('CAP'), env('RESULT'), Number(env('MINUTES') || 0), REVIEW_TIMEOUT_MINUTES) && env('RESULT') === 'failure') {
      const apiLimit = await waitForApiLimit({ waits: waitsSoFar(env('WAITS')), workflow: 'review.yml', subject: number, mode: 'review', head: sha, who: `The \`Agent review\` of ${sha.slice(0, 7)}`, commentOn: [number], run, workJob: MODEL_JOBS.review });
      if (apiLimit.do === 'wait') return;
      if (apiLimit.do === 'escalate') limitWhy = apiLimit.why;
    }
    // #739: a time cap that cut off github.ts's wait for GitHub's API reset waits as the API limit.
    if (limit.do === 'none' && whichCap(env('CAP'), env('RESULT'), Number(env('MINUTES') || 0), REVIEW_TIMEOUT_MINUTES) === 'time') {
      const apiLimit = await waitForApiLimit({ waits: waitsSoFar(env('WAITS')), workflow: 'review.yml', subject: number, mode: 'review', head: sha, who: `The \`Agent review\` of ${sha.slice(0, 7)}`, commentOn: [number], run, workJob: MODEL_JOBS.review, timeCap: true });
      if (apiLimit.do === 'wait') return;
      if (apiLimit.do === 'escalate') limitWhy = apiLimit.why;
    }
  }
  let j = judge();
  const heads = await history();
  // #221: a red URL parity on a branch behind main's redirects is no fix round.
  let urlCommits: string[] = [];
  if (j.outcome === 'red-check' && agentPr && ticket && onlyUrlParityRed(j.reasons!)) {
    urlCommits = await urlCommitsBehind();
    const reviewsOnHead = heads.find((h) => h.sha === sha)?.reviews ?? [];
    if (behindMain({ outcome: j.outcome, reasons: j.reasons!, agentPr, urlCommits, reviewsOnHead })) j = { ...j, outcome: 'behind' };
  }
  // #793: an unchanged re-review always counts, even on a rebase head, so it can't wake uncounted forever.
  const rebaseHead = !unchanged && (heads.find((h) => h.sha === sha)?.rebase ?? false);
  const roundsBefore = roundsBeforeReview(heads, sha, unchanged);
  const action = nextAction({ outcome: j.outcome, agentPr: agentPr && !!ticket, rebaseHead, roundsBefore });
  const role = (action.do === 'wake' || action.do === 'rebase') && ticket ? prRole(labels(await api<Issue>(`/issues/${ticket}`))) : null;
  const p = posted({ ...j, urlCommits, action, run, role, unchanged });
  console.log(`#${number} ${sha.slice(0, 7)}: ${p.title}; rounds before ${roundsBefore}; rebase head ${rebaseHead}; unchanged ${unchanged}; next ${JSON.stringify(action)}`);

  await post('/check-runs', {
    name: AGENT_REVIEW,
    head_sha: sha,
    status: 'completed',
    conclusion: p.conclusion,
    output: { title: p.title, summary: p.summary.slice(0, 65_000) },
  });
  const review = await post<{ id: number; html_url: string; submitted_at: string | null }>(`/pulls/${number}/reviews`, { commit_id: sha, event: 'COMMENT', body: p.comment.slice(0, 65_000) });

  if (action.do === 'wake') {
    await dispatch({ kind: 'fix', ticket: ticket!, actor: BOT, message: String(number) });
  }
  if (action.do === 'rebase') {
    await dispatch({ kind: 'rebase', ticket: ticket!, actor: BOT, message: String(number) });
  }
  if (action.do === 'escalate') {
    const reason =
      j.outcome === 'run-failed'
        ? j.problem!
        : j.outcome === 'red-check'
          ? j.reasons!.join('; ')
          : j.outcome === 'blocked'
            ? j.verdict?.blocked
              ? `"${j.verdict.blocked.step}": ${j.verdict.blocked.error}` // #171 Q3
              : j.problem!
            : j.verdict!.summary;
    await post(`/issues/${ticket}/labels`, { labels: [NEEDS_HUMAN] });
    await post(`/issues/${number}/labels`, { labels: [NEEDS_HUMAN] });
    await post(`/issues/${ticket}/comments`, { body: escalation({ ticket: ticket!, pr: number, why: action.why, reason: quiet(reason), run }) });
    // Give the slot back, as #17's Report job does on a stop.
    await removeLabel(ticket!, IN_PROGRESS);
    await dispatch({ kind: 'freed', ticket: ticket!, actor: BOT, message: `#${ticket} stopped: needs-human (Agent review)` });
  }
  // #950 (Q1 on #19): a green review of a Slack request's pull request asks the Coordinator to check it.
  if (p.conclusion === 'success' && agentPr && ticket) await slackCheck();
  // #1225: and wakes the fill, which frees the ticket's slot if it now waits only for the Project Manager.
  if (p.conclusion === 'success' && agentPr && ticket) await wakeFill(p.conclusion);
  if (j.outcome === 'send-back' && ticket) await diary(j.verdict!, review);
  if (j.verdict) await cleanup(j.verdict);
}

/**
 * #789: the verdict's problems already on main go to one cleanup ticket,
 * never a send-back. Last, so a failed write never holds up the check or a
 * fix round; it still fails the job, so it shows.
 */
async function cleanup(verdict: Verdict) {
  if (!onMainFindings(verdict.findings).length) return;
  try {
    const open = (await all<Issue>(`/issues?state=open&labels=${CLEANUP_LABEL}`, 100)).filter(isCleanup);
    const oldest = open.sort((a, b) => a.number - b.number)[0];
    const known = oldest ? [oldest.body ?? '', ...(await all<{ body: string }>(`/issues/${oldest.number}/comments`, 1000)).map((c) => c.body)].join('\n') : '';
    const plan = cleanupPlan({ findings: verdict.findings, pr: number, open, known });
    if (plan.kind === 'none') return console.log('The problems already on main are all on the cleanup ticket already');
    if (plan.kind === 'comment') {
      await post(`/issues/${plan.number}/comments`, { body: plan.body });
      return console.log(`Listed the problems already on main on the cleanup ticket #${plan.number}`);
    }
    // As watch-apply.ts does for its label: create it first, a 422 meaning it exists.
    await post('/labels', { name: CLEANUP_LABEL, color: 'c5def5', description: 'Problems already on main the Reviewer found (#789)' }).catch((e: { status?: number }) => {
      if (e.status !== 422) throw e;
    });
    const issue = await post<{ number: number }>('/issues', { title: plan.title, body: plan.body, labels: plan.labels });
    console.log(`Opened the cleanup ticket #${issue.number} for the problems already on main`);
  } catch (e) {
    console.log(`::error::The cleanup ticket wasn't opened or commented on: ${(e as Error).message}`);
    process.exitCode = 1;
  }
}

/**
 * The send-back's Diary entries (#25). Last, after the check, the comment and
 * the wake-up, so a failed write never holds up a fix round; it still fails
 * the job, so it shows.
 */
async function diary(verdict: Verdict, review: { id: number; html_url: string; submitted_at: string | null }) {
  try {
    const issue = await api<Issue>(`/issues/${ticket}`);
    const workRole = diaryRole(labels(issue));
    if (!workRole) return console.log(`#${ticket} has no single role: label, so no Diary entry`);
    const blockers = (await all<Issue>(`/issues/${ticket}/dependencies/blocked_by`, 200)).map((b) => ({ number: b.number, labels: labels(b) }));
    for (const route of routeFindings({ findings: verdict.findings, workRole, workTicket: ticket!, blockers })) {
      await writeEntry({
        role: route.role,
        kind: 'review-send-back',
        ticket: route.ticket,
        pr: number,
        source: review.html_url,
        author: BOT,
        date: review.submitted_at ?? new Date().toISOString(),
        id: `pr${number}-r${review.id}`,
        feedback: reviewFeedback({ summary: verdict.summary, route, pr: number, workTicket: ticket! }),
      });
    }
  } catch (e) {
    console.log(`::error::The Diary entry wasn't written: ${(e as Error).message}`);
    process.exitCode = 1;
  }
}

/**
 * #950 (Q1 on #19): this head's `Agent review` passed (so `Build and test`,
 * `URL parity on Preview` and `Cloudflare Pages` are green), and the ticket is
 * a Slack request's: kind `slack-check`, so the dispatcher starts the
 * Coordinator's `pr-check`, which posts its Preview with Approve or sends it
 * back. REST's `/issues/{n}/parent` answers 404 only when there is none (#249).
 * A failed lookup fails the job, so it shows, after the check is posted.
 */
async function slackCheck() {
  try {
    const parent = await api<Issue>(`/issues/${ticket}/parent`).catch((e: { status?: number }) => {
      if (e.status === 404) return null;
      throw e;
    });
    if (!isSlackRequest(parent ? { labels: labels(parent), author: parent.user?.login ?? '' } : null)) return;
    await dispatch({ kind: 'slack-check', ticket: ticket!, actor: BOT, message: String(number) });
  } catch (e) {
    console.log(`::error::The Coordinator's check of this Slack request's pull request wasn't asked for: ${(e as Error).message}`);
    process.exitCode = 1;
  }
}

/**
 * #1225: a green review of an agent pull request whose ticket holds a slot
 * (`in-progress`) sends kind `freed`, so the dispatcher's fill reads its head
 * and moves it to `awaiting-pm` when it waits only for the Project Manager
 * (`waitsOnlyForPm()` in engine.ts). A failed lookup fails the job, so it
 * shows, after the check is posted; the next fill catches it up.
 */
async function wakeFill(conclusion: string) {
  try {
    const own = labels(await api<Issue>(`/issues/${ticket}`));
    if (!wakesFillAfterReview({ conclusion, agentPr, ticket, labels: own })) return;
    await dispatch({ kind: 'freed', ticket: ticket!, actor: BOT, message: `#${ticket}'s pull request #${number} got a green Agent review: the fill frees its slot if it waits only for the Project Manager (#1225)` });
  } catch (e) {
    console.log(`::error::The fill wasn't woken to free #${ticket}'s slot (#1225): ${(e as Error).message}`);
    process.exitCode = 1;
  }
}

await main();
