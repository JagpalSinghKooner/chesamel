// The status issue's writer (#77), run by .github/workflows/status.yml as
// chesamel-ops (#465; chesamel-bot until that App exists). It reads GitHub's own data (issues, labels, pull requests,
// check runs, issue dependencies and Actions runs), builds the body with
// status-rules.ts, and edits the body of the one open issue labelled `status`,
// creating and pinning it first if there is none. It never comments, so it
// sends no notification (decision 10), and it skips the edit when nothing
// changed (Q116).
//
//   DRY_RUN=1 GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo node .github/agents/status.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { IN_PROGRESS, NEEDS_HUMAN, NEEDS_INFO, PROJECT_MANAGER, READY, isTrusted, ticketOf } from './engine.ts';
import { AGENT_REVIEW, BOT_APP, REBASE, fromPolicySource, roundsUsed, type Head } from './review-rules.ts';
import { findLastRun, type RunInfo } from './consolidation-rules.ts';
import {
  FAILED_WINDOW_HOURS,
  WAIT_SECONDS,
  LABEL,
  TITLE,
  awaitsApproval,
  isAgentWorkflow,
  knownSince,
  nextBody,
  pickIssue,
  sinceKey,
  type CheckRun,
  type Flight,
  type OpsBudget,
  type ReadyTicket,
  type Run,
  type StatusInput,
  type Trigger,
  type Waiting,
  waitsBeforeReading,
} from './status-rules.ts';
import { all, api, labels, openBlockers, post, repo, type Issue } from './github.ts';
import { CHECK_WORKFLOW, findLastGood, jobsPath, pagesChecked, type Job } from './production-rules.ts';
// The one hold rule (#218), shared with the Policy check: status.yml checks out .github/policy too.
import { readHold } from '../policy/hold.ts';
// #433: chesamel-bot's allowance, read as the action reads it (free: no call counted).
import { readBudget } from '../actions/api-budget/budget.mjs';
import { BOT_SLUG, OPS_SLUG } from './apps.ts';

const dryRun = !!process.env.DRY_RUN;
const now = new Date().toISOString();

interface Pull {
  number: number;
  title: string;
  body: string | null;
  user: { login: string } | null;
  head: { ref: string; sha: string };
  merged_at?: string | null;
}
type Check = CheckRun & { started_at: string; completed_at: string | null; app: { slug: string } | null; output: { title: string | null; summary: string | null } | null };

const checksCache = new Map<string, Check[]>();
async function checks(sha: string): Promise<Check[]> {
  // #377: `Policy check` only from chesamel-bot.
  if (!checksCache.has(sha)) checksCache.set(sha, (await api<{ check_runs: Check[] }>(`/commits/${sha}/check-runs?filter=all&per_page=100`)).check_runs.filter(fromPolicySource));
  return checksCache.get(sha)!;
}

/** Fix rounds used, counted from the `Agent review` history as verdict.ts does (#24). */
async function rounds(pr: number): Promise<number> {
  const heads: Head[] = [];
  for (const c of await all<{ sha: string }>(`/pulls/${pr}/commits`, 250)) {
    const ours = (await checks(c.sha)).filter((r) => r.app?.slug === BOT_APP);
    heads.push({ sha: c.sha, reviews: ours.filter((r) => r.name === AGENT_REVIEW).map((r) => r.output?.title ?? ''), rebase: ours.some((r) => r.name === REBASE) });
  }
  return roundsUsed(heads);
}

async function gather(oldBody: string | undefined): Promise<StatusInput> {
  const openPulls = (await all<Pull>('/pulls?state=open', 300)).filter((p) => isTrusted(p.user?.login));

  // Needs you: `needs-info` and `needs-human` on tickets and pull requests, and risky-path pull requests awaiting approval.
  // #434: "waiting since" comes from the old body; a ticket new to the list
  // takes its `updated_at`, which the label just set (the issue runs at most a
  // few minutes behind). Never "now", and no paging of each ticket's events.
  const known = knownSince(oldBody, now);
  const waiting: Waiting[] = [];
  for (const label of [NEEDS_INFO, NEEDS_HUMAN] as const) {
    for (const i of await all<Issue & { updated_at: string }>(`/issues?state=open&labels=${label}`, 200)) {
      waiting.push({ number: i.number, title: i.title, why: label, pr: !!i.pull_request, since: known.get(sinceKey(i.number, label)) ?? i.updated_at });
    }
  }
  for (const p of openPulls.filter((p) => p.user?.login !== PROJECT_MANAGER)) {
    const runs = await checks(p.head.sha);
    if (!awaitsApproval(runs)) continue;
    const policy = runs.filter((r) => r.name === 'Policy check').sort((a, b) => b.id - a.id)[0];
    waiting.push({ number: p.number, title: p.title, why: 'approval', pr: true, since: policy.completed_at ?? policy.started_at });
  }

  // In flight: tickets carrying `in-progress`, each with its open pull request.
  const inFlight: Flight[] = [];
  for (const i of (await all<Issue>(`/issues?state=open&labels=${IN_PROGRESS}`, 100)).filter((i) => !i.pull_request)) {
    const p = openPulls.find((p) => ticketOf(p.body, p.head.ref) === i.number);
    inFlight.push({ number: i.number, title: i.title, pr: p ? { number: p.number, checks: await checks(p.head.sha), rounds: await rounds(p.number) } : null });
  }

  // Next up and Blocked: every open `ready-for-agent` ticket with its open blockers.
  const ready: ReadyTicket[] = [];
  for (const i of (await all<Issue>(`/issues?state=open&labels=${READY}`, 500)).filter((i) => !i.pull_request)) {
    ready.push({ number: i.number, title: i.title, open: true, author: i.user?.login ?? '', labels: labels(i), openBlockers: await openBlockers(i.number) });
  }

  const merged = (await api<Pull[]>('/pulls?state=closed&sort=updated&direction=desc&per_page=100'))
    .filter((p) => p.merged_at)
    .map((p) => ({ number: p.number, title: p.title, mergedAt: p.merged_at! }));

  // Harness (Q117): Site Agent runs that failed in the window.
  type ActionsRun = { id: number; name: string; display_title: string; path: string; html_url: string; updated_at: string };
  const from = new Date(Date.parse(now) - FAILED_WINDOW_HOURS * 3600_000).toISOString();
  const failedRuns: Run[] = [];
  for (const status of ['failure', 'timed_out']) {
    const res = await api<{ workflow_runs: ActionsRun[] }>(`/actions/runs?status=${status}&created=${encodeURIComponent(`>=${from}`)}&per_page=100`);
    for (const r of res.workflow_runs.filter((r) => isAgentWorkflow(r.path))) {
      failedRuns.push({ name: r.display_title.startsWith(r.name) ? r.display_title : `${r.name}: ${r.display_title}`, url: r.html_url, at: r.updated_at });
    }
  }

  // Consolidation's last run, found as consolidation-due.ts finds it (#26).
  let lastId = 0;
  const lastAt = await findLastRun({
    thisRun: 0,
    runs: async (event) => (await api<{ workflow_runs: RunInfo[] }>(`/actions/workflows/consolidation.yml/runs?event=${event}&per_page=60`)).workflow_runs,
    applied: async (id) => {
      const ok = (await api<{ jobs: { name: string; conclusion: string | null }[] }>(`/actions/runs/${id}/jobs`)).jobs.some((j) => j.name === 'Apply' && j.conclusion === 'success');
      if (ok) lastId = id;
      return ok;
    },
  });
  const consolidation = lastAt ? { name: 'Consolidation', url: `https://github.com/${repo}/actions/runs/${lastId}`, at: lastAt } : null;

  // Production (#175, Q115): red while the hold holds (#218, hold.ts: an open
  // production-red issue, or a closed one whose fix hasn't passed the check on
  // main's head yet); the last good deploy is the newest successful push run
  // of the production check whose page step passed (#292: a run superseded by
  // a newer merge is green but loaded no page). It reads 50 runs, as the
  // rollback does (#309), so a long row of superseded runs still finds one.
  const hold = await readHold((path) => api(path));
  const good = await findLastGood(
    (
      await api<{ workflow_runs: { id: number; head_sha: string; conclusion: string | null; event: string; created_at: string; updated_at: string }[] }>(
        `/actions/workflows/${CHECK_WORKFLOW}/runs?branch=main&event=push&status=success&per_page=50`,
      )
    ).workflow_runs,
    '',
    async (r) => pagesChecked((await api<{ jobs: Job[] }>(jobsPath(r.id))).jobs),
  );
  const production = {
    redIssue: hold?.issue ?? null,
    waitsFor: hold && !hold.open ? hold.sha : null,
    lastGood: good ? { sha: good.head_sha, at: good.updated_at } : null,
  };

  // #433: a failed reading never stops the rewrite; the line then says so.
  // #465: GITHUB_TOKEN is chesamel-ops's (APP_SLUG names it), BOT_TOKEN a
  // read-only chesamel-bot token. Before chesamel-ops exists, GITHUB_TOKEN is
  // chesamel-bot's too and chesamel-ops shows as not set up. Run by hand with
  // GITHUB_TOKEN alone, chesamel-bot's line is read from it, as before.
  const read = (token: string, app: string) =>
    readBudget(token).catch((e: Error) => {
      console.log(`::warning::Couldn't read ${app}'s API allowance: ${e.message}`);
      return null;
    });
  const slug = process.env.APP_SLUG;
  const budget = await read(process.env.BOT_TOKEN || process.env.GITHUB_TOKEN || '', BOT_SLUG);
  const opsApi: OpsBudget | undefined = !slug ? undefined : slug === OPS_SLUG ? await read(process.env.GITHUB_TOKEN ?? '', OPS_SLUG) : 'missing';

  return { now, api: budget, ...(opsApi === undefined ? {} : { opsApi }), waiting, inFlight, ready, merged, failedRuns, consolidation, production };
}

async function graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await api<{ data: T; errors?: { message: string }[] }>('https://api.github.com/graphql', { method: 'POST', body: JSON.stringify({ query, variables }) });
  if (res.errors?.length) throw new Error(res.errors.map((e) => e.message).join('; '));
  return res.data;
}

/** Pins issue `n` by its node id. Only called when findIssue saw it unpinned (#434), so a pinned issue costs no query. */
async function pin(n: number, id: string) {
  // GitHub allows 3 pinned issues: a full list warns instead of failing every run.
  await graphql('mutation($id:ID!){pinIssue(input:{issueId:$id}){issue{number}}}', { id })
    .then(() => console.log(`Pinned #${n}`))
    .catch((e: Error) => console.log(`::warning::Couldn't pin #${n}: ${e.message}`));
}

/**
 * The open status issue, through GraphQL: the REST issue list lags minutes
 * behind a new issue, so a run just after creating it found nothing and made
 * another, whose `opened` event started the next run (#77, after merge).
 * Pinned issues are checked too, in case the label search lags as well.
 */
async function findIssue(): Promise<{ number: number; body: string; id: string; pinned: boolean } | null> {
  const [owner, name] = repo.split('/');
  type Node = { number: number; id: string; isPinned: boolean; body: string; author: { login: string } | null; labels?: { nodes: { name: string }[] } };
  const { repository } = await graphql<{ repository: { issues: { nodes: Node[] }; pinnedIssues: { nodes: { issue: Node & { state: string } }[] } } }>(
    `query($owner:String!,$name:String!,$label:String!){repository(owner:$owner,name:$name){
      issues(first:20,states:OPEN,labels:[$label],orderBy:{field:CREATED_AT,direction:ASC}){nodes{number id isPinned body author{login}}}
      pinnedIssues(first:3){nodes{issue{number id isPinned body state author{login} labels(first:20){nodes{name}}}}}}}`,
    { owner, name, label: LABEL },
  );
  const pinned = repository.pinnedIssues.nodes.map((n) => n.issue).filter((i) => i.state === 'OPEN' && i.labels?.nodes.some((l) => l.name === LABEL));
  const found = pickIssue([...repository.issues.nodes, ...pinned].map((i) => ({ number: i.number, id: i.id, pinned: i.isPinned, body: i.body, author: i.author?.login ?? '' })));
  return found ? { number: found.number, body: found.body, id: found.id, pinned: found.pinned } : null;
}

/** The event that started this run, from the runner's environment. */
function trigger(): Trigger {
  const path = process.env.GITHUB_EVENT_PATH;
  return { name: process.env.GITHUB_EVENT_NAME, event: path ? JSON.parse(readFileSync(path, 'utf8')) : null };
}

async function main() {
  // #434: wait before reading, so a burst of events queued behind this run collapses into one.
  if (waitsBeforeReading(trigger())) {
    console.log(`Waiting ${WAIT_SECONDS} seconds before reading (#434).`);
    await sleep(WAIT_SECONDS * 1000);
  }
  const issue = await findIssue();
  const input = await gather(issue?.body);
  const next = nextBody(issue?.body, input);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Status issue\n\n${next ? 'Rewritten.' : 'Unchanged: no edit.'}\n\n${next ?? ''}\n`);
  if (dryRun) return console.log(next ?? `Unchanged (#${issue?.number})`);

  if (!issue) {
    await post('/labels', { name: LABEL, color: '0e8a16', description: 'The pinned Site Agent status issue (#77)' }).catch((e: { status?: number }) => {
      if (e.status !== 422) throw e; // already there
    });
    const created = await post<Issue & { node_id: string }>('/issues', { title: TITLE, body: next, labels: [LABEL] });
    console.log(`Created #${created.number}`);
    return pin(created.number, created.node_id);
  }
  if (next) {
    await post(`/issues/${issue.number}`, { body: next }, 'PATCH');
    console.log(`Rewrote #${issue.number}`);
  } else console.log(`#${issue.number} unchanged: no edit`);
  if (!issue.pinned) await pin(issue.number, issue.id);
}

await main();
