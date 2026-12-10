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
import { AGENT_PR, AWAITING_PM, IN_PROGRESS, NEEDS_HUMAN, NEEDS_INFO, PARKED, PROJECT_MANAGER, READY, isTrusted, ticketOf } from './engine.ts';
import { AGENT_REVIEW, BOT_APP, REBASE, fromPolicySource, roundsUsed, type Head } from './review-rules.ts';
import {
  FAILED_WINDOW_HOURS,
  WAIT_SECONDS,
  LABEL,
  TITLE,
  awaitsApproval,
  carryForward,
  codeOwnerWait,
  isAgentWorkflow,
  knownSince,
  nextBody,
  pickIssue,
  pushToMerge,
  sinceKey,
  slackPmRequest,
  slackPmWait,
  storedOf,
  type CheckRun,
  type Flight,
  type OpsBudget,
  type PrComment,
  type ReadyTicket,
  type Run,
  type Speed,
  type StatusInput,
  type Trigger,
  type Waiting,
  waitsBeforeReading,
} from './status-rules.ts';
import { all, api, labels, openBlockers, post, repo, type Issue } from './github.ts';
// #637: the label on the ticket the Coordinator's watch merged a possible circle into.
import { CIRCLE } from './watch-rules.ts';
// #458: the run lookups (and the production hold, ../policy/hold.ts) and the blockers query.
import { readBlockers, readRunLookups, readSeen } from './status-reads.ts';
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
  labels?: { name: string }[];
  updated_at: string;
  merged_at?: string | null;
}

/** A pull request's label names (#636: Needs you sorts by priority). */
const pullLabels = (p: Pull) => (p.labels ?? []).map((l) => l.name);

interface Review {
  reviewDecision: string | null;
  codeOwnerRequested: boolean;
}

/** Each open pull request's review decision and whether a code-owner review is still requested (#642), in one query. */
async function readReviews(): Promise<Map<number, Review>> {
  const [owner, name] = repo.split('/');
  type Node = { number: number; reviewDecision: string | null; reviewRequests: { nodes: { asCodeOwner: boolean }[] } };
  const { repository } = await graphql<{ repository: { pullRequests: { nodes: Node[] } } }>(
    `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){
      pullRequests(first:100,states:OPEN,orderBy:{field:CREATED_AT,direction:DESC}){nodes{number reviewDecision reviewRequests(first:20){nodes{asCodeOwner}}}}}}`,
    { owner, name },
  );
  return new Map(repository.pullRequests.nodes.map((n) => [n.number, { reviewDecision: n.reviewDecision, codeOwnerRequested: n.reviewRequests.nodes.some((r) => r.asCodeOwner) }]));
}
/**
 * #957: a pull request's newest 100 comments, in one GraphQL query, shaped as
 * REST gives them (a Bot's login ends `[bot]`), for slackPmWait().
 */
async function readComments(pr: number): Promise<PrComment[]> {
  const [owner, name] = repo.split('/');
  type Node = { author: { __typename: string; login: string } | null; body: string; createdAt: string };
  const { repository } = await graphql<{ repository: { pullRequest: { comments: { nodes: Node[] } } | null } }>(
    `query($owner:String!,$name:String!,$pr:Int!){repository(owner:$owner,name:$name){
      pullRequest(number:$pr){comments(last:100){nodes{author{__typename login} body createdAt}}}}}`,
    { owner, name, pr },
  );
  return (repository.pullRequest?.comments.nodes ?? []).map((n) => ({
    user: n.author ? { login: n.author.__typename === 'Bot' ? `${n.author.login}[bot]` : n.author.login } : null,
    body: n.body,
    created_at: n.createdAt,
  }));
}
/**
 * #794: the median push-to-merge time of the last 20 merged `agent-pr` pull
 * requests, in one GraphQL query: the 50 most recently updated merged ones
 * (a comment after the merge can reorder them), each head commit's date as
 * its last push. pushToMerge keeps the newest 20 by merge time.
 */
async function readSpeed(): Promise<Speed | null> {
  const [owner, name] = repo.split('/');
  type Node = { number: number; mergedAt: string | null; commits: { nodes: { commit: { committedDate: string } }[] } };
  const { repository } = await graphql<{ repository: { pullRequests: { nodes: Node[] } } }>(
    `query($owner:String!,$name:String!,$label:String!){repository(owner:$owner,name:$name){
      pullRequests(first:50,states:MERGED,labels:[$label],orderBy:{field:UPDATED_AT,direction:DESC}){nodes{number mergedAt commits(last:1){nodes{commit{committedDate}}}}}}}`,
    { owner, name, label: AGENT_PR },
  );
  return pushToMerge(
    repository.pullRequests.nodes
      .filter((n) => n.mergedAt && n.commits.nodes[0])
      .map((n) => ({ number: n.number, pushedAt: n.commits.nodes[0].commit.committedDate, mergedAt: n.mergedAt! })),
  );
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

  // Needs you: `needs-info` and `needs-human` on tickets and pull requests, a merged circle's `circle` (#637), risky-path pull requests awaiting approval, the Project Manager's Approve press in Slack (#957), and code-owner waits (#642).
  // #434: "waiting since" comes from the old body; a ticket new to the list
  // takes its `updated_at`, which the label just set (the issue runs at most a
  // few minutes behind). Never "now", and no paging of each ticket's events.
  const known = knownSince(oldBody, now);
  const waiting: Waiting[] = [];
  for (const label of [NEEDS_INFO, NEEDS_HUMAN, CIRCLE] as const) {
    for (const i of await all<Issue & { updated_at: string }>(`/issues?state=open&labels=${label}`, 200)) {
      // #636: its labels, so Needs you sorts by priority.
      waiting.push({ number: i.number, title: i.title, why: label, pr: !!i.pull_request, labels: labels(i), since: known.get(sinceKey(i.number, label)) ?? i.updated_at });
    }
  }
  // #1225 decision 6: a ticket that gave its slot back while its pull request waits for the Project Manager, with that pull request.
  for (const i of (await all<Issue & { updated_at: string }>(`/issues?state=open&labels=${AWAITING_PM}`, 200)).filter((i) => !i.pull_request)) {
    const p = openPulls.find((p) => ticketOf(p.body, p.head.ref) === i.number);
    waiting.push({ number: i.number, title: i.title, why: 'awaiting-pm', ...(p ? { pull: p.number } : {}), pr: false, labels: labels(i), since: known.get(sinceKey(i.number, AWAITING_PM)) ?? i.updated_at });
  }
  for (const p of openPulls.filter((p) => p.user?.login !== PROJECT_MANAGER)) {
    const runs = await checks(p.head.sha);
    if (!awaitsApproval(runs)) continue;
    const policy = runs.filter((r) => r.name === 'Policy check').sort((a, b) => b.id - a.id)[0];
    waiting.push({ number: p.number, title: p.title, why: 'approval', pr: true, labels: pullLabels(p), since: policy.completed_at ?? policy.started_at });
  }
  // #957: a pull request waiting for the Project Manager's own Approve press
  // in Slack (#951). Its check runs are already read (cached), so only a pull
  // request whose Policy check names that wait costs one comments read.
  for (const p of openPulls) {
    const runs = await checks(p.head.sha);
    if (!slackPmRequest(runs)) continue;
    // A failed read never stops the rewrite: the pull request is then left out this run.
    const comments = await readComments(p.number).catch((e: Error) => {
      console.log(`::warning::Couldn't read #${p.number}'s comments for its Slack Approve (#957): ${e.message}`);
      return [];
    });
    const wait = slackPmWait({ runs, sha: p.head.sha, comments });
    if (wait) waiting.push({ number: p.number, title: p.title, why: 'slack-approve', request: wait.request, pr: true, labels: pullLabels(p), since: wait.since });
  }
  // #642: a pull request GitHub holds for a code-owner review the Policy check
  // doesn't ask for, read in one GraphQL query. A failed read never stops the
  // rewrite: the section then shows the rest, as before.
  const reviews = await readReviews().catch((e: Error) => {
    console.log(`::warning::Couldn't read the pull requests' code-owner reviews (#642): ${e.message}`);
    return new Map<number, Review>();
  });
  for (const p of openPulls) {
    const r = reviews.get(p.number);
    if (!r) continue;
    const listed = waiting.some((w) => w.number === p.number && w.why === 'approval');
    if (!codeOwnerWait({ ...r, author: p.user?.login ?? '', listed })) continue;
    waiting.push({ number: p.number, title: p.title, why: 'code-owner', pr: true, labels: pullLabels(p), since: known.get(sinceKey(p.number, 'code-owner')) ?? p.updated_at });
  }

  // In flight: tickets carrying `in-progress`, each with its open pull request,
  // and its labels for its lane (#636).
  const inFlight: Flight[] = [];
  for (const i of (await all<Issue>(`/issues?state=open&labels=${IN_PROGRESS}`, 100)).filter((i) => !i.pull_request)) {
    const p = openPulls.find((p) => ticketOf(p.body, p.head.ref) === i.number);
    inFlight.push({ number: i.number, title: i.title, labels: labels(i), pr: p ? { number: p.number, checks: await checks(p.head.sha), rounds: await rounds(p.number) } : null });
  }

  // Next up and Blocked: every open `ready-for-agent` ticket with its open
  // blockers, read in one GraphQL query (#458), not one call a ticket.
  const readyIssues = (await all<Issue>(`/issues?state=open&labels=${READY}`, 500)).filter((i) => !i.pull_request);
  const { blockers, via } = await readBlockers({ tickets: readyIssues.map((i) => i.number), repo, graphql, perTicket: openBlockers });
  console.log(`Blockers of ${readyIssues.length} ready tickets read ${via === 'graphql' ? 'in one query' : 'one ticket at a time'} (#458).`);
  const ready: ReadyTicket[] = readyIssues.map((i) => ({ number: i.number, title: i.title, open: true, author: i.user?.login ?? '', labels: labels(i), openBlockers: blockers.get(i.number) ?? [] }));

  // Parked (#636): every open `parked` issue, with its labels for its priority.
  const parked = (await all<Issue>(`/issues?state=open&labels=${PARKED}`, 300))
    .filter((i) => !i.pull_request)
    .map((i) => ({ number: i.number, title: i.title, labels: labels(i) }));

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

  // Consolidation's last run (#26) and Production (#175, Q115): red while the
  // hold holds (#218, hold.ts: an open production-red issue, or a closed one
  // whose fix hasn't passed the check on main's head yet); the last good
  // deploy is the newest successful push run of the production check whose
  // page step passed (#292: a run superseded by a newer merge is green but
  // loaded no page), from 50 runs as the rollback reads (#309). #458: both
  // come from the old body's stored line, read again only when a finished
  // Production check or Consolidation run woke this one (status-reads.ts).
  // #528: a run that replaced a dropped pending one carries its refresh
  // forward: each source's newest finished runs, listed first (3 calls), read
  // a value again when one of them is new to the stored line.
  const stored = storedOf(oldBody);
  const carry = carryForward({ stored, trigger: trigger(), latest: await readSeen((path) => api(path)) });
  const looked = await readRunLookups({ get: (path) => api(path), trigger: trigger(), stored, carry });
  console.log(
    `Run lookups (#458, #528): production ${looked.read.production ? 'read' : 'stored'}, Consolidation ${looked.read.consolidation ? 'read' : 'stored'}.`,
  );
  const consolidation = looked.consolidation ? { name: 'Consolidation', url: `https://github.com/${repo}/actions/runs/${looked.consolidation.id}`, at: looked.consolidation.at } : null;
  const hold = looked.hold;
  const production = {
    redIssue: hold?.issue ?? null,
    waitsFor: hold && !hold.open ? hold.sha : null,
    lastGood: looked.lastGood,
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

  // #794: a failed read never stops the rewrite; the line then says none was read.
  const speed = await readSpeed().catch((e: Error) => {
    console.log(`::warning::Couldn't read the merged agent pull requests' push-to-merge times (#794): ${e.message}`);
    return null;
  });

  return { now, api: budget, ...(opsApi === undefined ? {} : { opsApi }), speed, waiting, inFlight, ready, parked, merged, failedRuns, consolidation, production, stored: looked.stored };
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
