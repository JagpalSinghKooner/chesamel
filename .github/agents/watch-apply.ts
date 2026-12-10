// The apply job of the Coordinator's `watch` (#632, role-coordinator.yml).
// It never runs the model's output: it reads it as data, validates it
// (watch-rules.ts) and checks each item against GitHub before acting. Writes
// as chesamel-bot (GITHUB_TOKEN: Issues write, Pull requests read), so its
// `ready-for-agent` label reaches the forwarder. JOB_TOKEN is the job's own
// token (actions: read), for the Role runs a stall is read from.
//
// 1. Stalls (Q16): each `in-progress` ticket with no Role run for 2 hours is
//    restarted once (`in-progress` off, `ready-for-agent` put back on); a
//    second stall adds `needs-human` and frees the slot. Never while paused.
// 2. Tickets whose pull request merged but stayed open are closed, and a
//    split parent with its last child, as after-merge.ts does (#680,
//    parent-close.ts): this job can't fire `request-done` (no Contents
//    write), so the parent goes out as the step's `request-done` output and
//    the workflow's `request-done` job starts the whole-request check.
// 3. Promotions (#637, Q17): each open `parked` issue with `priority:high`
//    becomes `needs-triage` (`parked` off), for a Decider sitting.
// 4. The model's answer: duplicates closed, priorities suggested, gate tickets
//    given `role:harness-developer`, and circles (#637, Q21) merged into one
//    ticket labelled `circle`. A cap, a failed run or an answer that
//    doesn't validate adds `needs-human` to one `watch-failed` issue instead;
//    the Claude usage limit only skips this part (the next event runs again).
//
//   GITHUB_TOKEN=… JOB_TOKEN=… GITHUB_REPOSITORY=owner/repo RESULT=success OUTPUT_FILE=answer/answer.json node .github/agents/watch-apply.ts

import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { AGENT_PR, BOT, IN_PROGRESS, NEEDS_HUMAN, PARKED, PAUSED, PROJECT_MANAGER, READY, alsoTicketsOf, holdsParent, isTrusted, pausedBy, roleTitle, roleWorkflow, ticketOf, whichCap } from './engine.ts';
import { alsoRefusal } from './also-close.ts';
import { COORDINATOR_TIMEOUT_MINUTES } from './coordinator-rules.ts';
import { decode } from './run-summary.ts';
import { WAIT_WORKFLOW, limitHit } from './usage-limit.ts';
import { fetchWithLimit } from './rate-limit.ts';
import { HttpError, all, api, labels, post, removeLabel, repo, type Issue } from './github.ts';
import { childState, closeSplitParent, requestDoneOutput } from './parent-close.ts';
import { checkHeld } from './slack-late-check.ts';
import {
  CIRCLE,
  HARNESS_ROLE,
  NEEDS_TRIAGE,
  PROMOTE_PRIORITY,
  SLOT_ROLES,
  WATCH_FAILED,
  circleClosedComment,
  circleKeptComment,
  circleSkip,
  closeMerged,
  duplicateComment,
  duplicateSkip,
  gateComment,
  gateSkip,
  keptComment,
  latestRun,
  limitWait,
  mergedComment,
  mergedTicketsOf,
  parseWatch,
  priorityComment,
  prioritySkip,
  promoteSkip,
  promotedComment,
  restartComment,
  stallAction,
  stallVerdict,
  stalledComment,
  watchAlertPlan,
  type IssueFacts,
  type RoleRun,
} from './watch-rules.ts';

const env = (k: string) => process.env[k] ?? '';
const run = env('RUN_URL');
const log: string[] = [];
const say = (line: string) => {
  console.log(line);
  log.push(line);
};
const closedParents: number[] = [];

type Full = Issue & { created_at: string };
type Comment = { user: { login: string } | null; created_at: string; body: string | null };
type Event = { event: string; label?: { name: string }; created_at: string };
type Pull = { number: number; body: string | null; head: { ref: string }; user: { login: string } | null; merged_at: string | null; labels?: { name: string }[] };
/** A merged pull request naming a ticket; `via` is its Ticket: one when only its Also: line names this ticket (#1056). */
type Merged = { number: number; mergedAt: string; via?: number };

const comment = (n: number, body: string) => post(`/issues/${n}/comments`, { body });
const comments = (n: number) => all<Comment>(`/issues/${n}/comments`, 1000);
const events = (n: number) => all<Event>(`/issues/${n}/events`, 1000);
const lastEvent = (es: Event[], pred: (e: Event) => boolean) =>
  es
    .filter(pred)
    .map((e) => e.created_at)
    .sort()
    .pop() ?? null;

/** The job's own token reads the Role runs; chesamel-bot's App has no Actions permission. */
async function roleRuns(): Promise<RoleRun[]> {
  const runs: RoleRun[] = [];
  // #322: the usage-limit waits too, so a ticket waiting out the limit isn't called stalled (limitWait).
  // #633: and the Coordinator's, since a refresh holds its stale ticket's slot (REFRESH_RUN).
  for (const file of [...SLOT_ROLES.map(roleWorkflow), roleWorkflow('coordinator'), WAIT_WORKFLOW]) {
    const res = await fetchWithLimit(`https://api.github.com/repos/${repo}/actions/workflows/${file}/runs?per_page=100`, {
      headers: { authorization: `Bearer ${env('JOB_TOKEN')}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
    });
    if (res.status === 404) continue; // no such workflow yet
    if (!res.ok) throw new Error(`GET runs of ${file}: ${res.status} ${await res.text()}`);
    const body = (await res.json()) as { workflow_runs: { display_title: string; status: string; conclusion: string | null; created_at: string; updated_at: string; html_url: string }[] };
    for (const r of body.workflow_runs) runs.push({ title: r.display_title, status: r.status, conclusion: r.conclusion, createdAt: r.created_at, updatedAt: r.updated_at, url: r.html_url });
  }
  say(`Read ${runs.length} runs of ${SLOT_ROLES.map(roleTitle).join(', ')}, the Coordinator and the usage-limit wait`);
  return runs;
}

/** Tickets named by an open agent pull request, and by merged pull requests from the Project Manager or chesamel-bot (#681: `agent-pr` or a `Ticket:` line). */
async function pulls() {
  const openPulls = new Set<number>();
  for (const i of (await all<Issue>(`/issues?state=open&labels=${AGENT_PR}`, 200)).filter((i) => i.pull_request)) {
    const p = await api<Pull>(`/pulls/${i.number}`);
    const t = ticketOf(p.body, p.head.ref);
    if (t) openPulls.add(t);
    // #1056: a ticket an open pull request names on its Also: line isn't closed early either.
    for (const n of alsoTicketsOf(p.body)) openPulls.add(n);
  }
  const merged = new Map<number, Merged[]>();
  for (const p of await all<Pull>('/pulls?state=closed&sort=updated&direction=desc', 300)) {
    if (!p.merged_at || !isTrusted(p.user?.login)) continue;
    // #681: agent-pr or a Ticket: line, never a branch name alone; #1056: and each ticket its Also: line names.
    for (const { ticket, via } of mergedTicketsOf(p)) merged.set(ticket, [...(merged.get(ticket) ?? []), { number: p.number, mergedAt: p.merged_at, via }]);
  }
  return { openPulls, merged };
}

/**
 * #1056: a ticket only Also: lines named closes only when one of them passes
 * #1174's checks (an open Role ticket under the same parent as that pull
 * request's Ticket: one, none of REFUSED_LABELS); null when it may close.
 */
async function alsoBlocked(n: number, list: Merged[]): Promise<string | null> {
  if (list.some((m) => m.via === undefined)) return null; // a Ticket: line names it too
  const whys: string[] = [];
  for (const via of [...new Set(list.map((m) => m.via!))]) {
    const why = await alsoRefusal({ api, post, all }, n, via);
    if (!why) return null;
    whys.push(`on #${via}'s Also: line it ${why}`);
  }
  return whys.join('; ');
}

async function stalls(paused: number | null, runs: RoleRun[], openPulls: Set<number>, merged: Map<number, unknown[]>) {
  const flying = (await all<Full>(`/issues?state=open&labels=${IN_PROGRESS}`, 100)).filter((i) => !i.pull_request);
  for (const i of flying) {
    const since = lastEvent(await events(i.number), (e) => e.event === 'labeled' && e.label?.name === IN_PROGRESS);
    const v = stallVerdict(
      { number: i.number, labels: labels(i), openPull: openPulls.has(i.number), mergedPull: merged.has(i.number), inProgressSince: since, lastRun: latestRun(runs, i.number), limitWait: limitWait(runs, i.number) },
      new Date(),
    );
    if (!v.stalled) {
      say(`#${i.number}: not stalled (${v.why})`);
      continue;
    }
    if (stallAction(await comments(i.number)) === 'needs-human') {
      await post(`/issues/${i.number}/labels`, { labels: [NEEDS_HUMAN] });
      await removeLabel(i.number, IN_PROGRESS);
      await comment(i.number, stalledComment(v.what));
      say(`#${i.number}: stalled again, so needs-human (${v.what})`);
      continue;
    }
    if (paused) {
      say(`#${i.number}: stalled, but the queue is paused by #${paused}, so no restart`);
      continue;
    }
    await comment(i.number, restartComment(v.what));
    await removeLabel(i.number, IN_PROGRESS);
    // Off and on again, so the labelled event reaches the forwarder and the dispatcher fills.
    await removeLabel(i.number, READY);
    await post(`/issues/${i.number}/labels`, { labels: [READY] });
    say(`#${i.number}: stalled, restarted once (${v.what})`);
  }
}

async function mergedTickets(runs: RoleRun[], openPulls: Set<number>, merged: Map<number, Merged[]>) {
  // One listing of the open tickets, so only those named by a merged pull request cost more calls.
  const open = new Map((await all<Full>('/issues?state=open', 1000)).filter((i) => !i.pull_request).map((i) => [i.number, i]));
  for (const [n, list] of [...merged.entries()].sort((a, b) => a[0] - b[0])) {
    const issue = open.get(n);
    if (!issue) continue;
    const r = latestRun(runs, n);
    const verdict = closeMerged({
      number: n,
      labels: labels(issue),
      body: issue.body,
      merged: list,
      openPull: openPulls.has(n),
      // #948: a `parked` follow-up never holds its parent open.
      openChildren: (await all<Issue>(`/issues/${n}/sub_issues`, 100)).map(childState).filter(holdsParent).length,
      reopenedAt: lastEvent(await events(n), (e) => e.event === 'reopened'),
      runActive: !!r && r.status !== 'completed',
    });
    if (!verdict.close) {
      say(`#${n}: left open (${verdict.why})`);
      continue;
    }
    const blocked = await alsoBlocked(n, list);
    if (blocked) {
      say(`#${n}: left open (${blocked})`);
      continue;
    }
    await comment(n, mergedComment(verdict.pull));
    await removeLabel(n, IN_PROGRESS);
    await post(`/issues/${n}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
    say(`#${n}: closed, #${verdict.pull} merged`);
    const parent = await closeSplitParent({ api, post, all }, n, say);
    if (parent && !(await checkHeld(parent, say))) closedParents.push(parent);
  }
}

/** #637 (Q17): `parked` and `priority:high` become `needs-triage`, needing no judgement, so even a failed model run promotes. */
async function promotions() {
  for (const i of await all<Full>(`/issues?state=open&labels=${PARKED},${PROMOTE_PRIORITY}`, 100)) {
    const why = promoteSkip({ number: i.number, open: i.state === 'open', pull: !!i.pull_request, author: i.user?.login ?? '', labels: labels(i), createdAt: i.created_at, pmComments: 0, botComments: [] });
    if (why) {
      say(`#${i.number}: not promoted (${why})`);
      continue;
    }
    // needs-triage first, so a failure between the two never leaves it with neither.
    await post(`/issues/${i.number}/labels`, { labels: [NEEDS_TRIAGE] });
    await removeLabel(i.number, PARKED);
    await comment(i.number, promotedComment());
    say(`#${i.number}: promoted from ${PARKED} to ${NEEDS_TRIAGE}`);
  }
}

const facts = new Map<number, IssueFacts | undefined>();
async function factsOf(n: number): Promise<IssueFacts | undefined> {
  if (facts.has(n)) return facts.get(n);
  let f: IssueFacts | undefined;
  try {
    const i = await api<Full>(`/issues/${n}`);
    const cs = await comments(n);
    f = {
      number: n,
      open: i.state === 'open',
      pull: !!i.pull_request,
      author: i.user?.login ?? '',
      labels: labels(i),
      createdAt: i.created_at,
      pmComments: cs.filter((c) => c.user?.login === PROJECT_MANAGER).length,
      botComments: cs.filter((c) => c.user?.login === BOT),
    };
  } catch {
    f = undefined;
  }
  facts.set(n, f);
  return f;
}

async function alert(why: string) {
  const open = await all<Issue>(`/issues?state=open&labels=${WATCH_FAILED}`, 100);
  const plan = watchAlertPlan(open, why, run);
  if (plan.kind === 'comment') {
    await comment(plan.number, plan.body);
    await post(`/issues/${plan.number}/labels`, { labels: [NEEDS_HUMAN] });
    return say(`Watch failed: commented on #${plan.number} (${why})`);
  }
  await post('/labels', { name: WATCH_FAILED, color: 'b60205', description: "The Coordinator's watch failed (#632)" }).catch((e: HttpError) => {
    if (e.status !== 422) throw e; // it exists
  });
  const issue = await post<{ number: number }>('/issues', { title: plan.title, body: plan.body, labels: plan.labels });
  say(`Watch failed: opened #${issue.number} (${why})`);
}

async function modelPart() {
  const summary = decode(process.env.SUMMARY);
  const cap = whichCap(env('CAP'), env('RESULT'), Number(env('MINUTES') || 0), COORDINATOR_TIMEOUT_MINUTES);
  // The next event starts another watch, so the usage limit waits for nothing.
  if (limitHit(summary?.finalMessage)) return say('The model hit the Claude usage limit: its part is skipped this run');
  if (cap) return alert(cap === 'turns' ? 'it hit the turn cap (80).' : `it hit the time cap (${COORDINATOR_TIMEOUT_MINUTES} minutes).`);
  if (env('RESULT') !== 'success') return alert(`the model's job ended ${env('RESULT') || 'without a result'} before it answered.`);
  const file = env('OUTPUT_FILE');
  if (!file || !existsSync(file)) return alert('it gave no answer.');
  const parsed = parseWatch(readFileSync(file, 'utf8'));
  if (!parsed.ok) return alert(`its answer didn't validate:\n\n${parsed.problems.map((p) => `- ${p}`).join('\n')}`);
  const { duplicates, priorities, gates, circles } = parsed.output.watch;

  for (const d of duplicates) {
    const why = duplicateSkip(d, await factsOf(d.close), await factsOf(d.keep));
    if (why) {
      say(`Duplicate #${d.close} of #${d.keep}: skipped (${why})`);
      continue;
    }
    await comment(d.keep, keptComment(d.close, d.adds));
    await comment(d.close, duplicateComment(d.keep));
    await post(`/issues/${d.close}`, { state: 'closed', state_reason: 'duplicate' }, 'PATCH');
    facts.get(d.close)!.open = false;
    say(`#${d.close}: closed as a duplicate of #${d.keep}`);
  }
  for (const s of priorities) {
    const why = prioritySkip(s, await factsOf(s.ticket));
    if (why) {
      say(`Priority for #${s.ticket}: skipped (${why})`);
      continue;
    }
    await comment(s.ticket, priorityComment(s));
    say(`#${s.ticket}: suggested priority:${s.priority}`);
  }
  for (const g of gates) {
    const why = gateSkip(g, await factsOf(g.ticket));
    if (why) {
      say(`Gate ticket #${g.ticket}: skipped (${why})`);
      continue;
    }
    await post(`/issues/${g.ticket}/labels`, { labels: [HARNESS_ROLE] });
    await comment(g.ticket, gateComment(g.why));
    say(`#${g.ticket}: given ${HARNESS_ROLE}`);
  }
  for (const c of circles) {
    const ns = [c.keep, ...c.merge.map((m) => m.ticket)];
    for (const n of ns) await factsOf(n);
    const why = circleSkip(c, (n) => facts.get(n));
    if (why) {
      say(`Circle on ${c.area} (#${ns.join(', #')}): skipped (${why})`);
      continue;
    }
    await post(`/issues/${c.keep}/labels`, { labels: [CIRCLE] });
    await comment(c.keep, circleKeptComment(c));
    for (const m of c.merge) {
      await comment(m.ticket, circleClosedComment(c.keep, c.area));
      await post(`/issues/${m.ticket}`, { state: 'closed', state_reason: 'duplicate' }, 'PATCH');
      facts.get(m.ticket)!.open = false;
    }
    say(`#${c.keep}: a possible circle on ${c.area}, #${c.merge.map((m) => m.ticket).join(', #')} merged into it and closed, labelled ${CIRCLE}`);
  }
}

try {
  const paused = pausedBy(await all<Issue>(`/issues?state=open&labels=${PAUSED}`, 100));
  if (paused) say(`Paused by #${paused}: no stall is restarted`);
  const runs = await roleRuns();
  const { openPulls, merged } = await pulls();
  await stalls(paused, runs, openPulls, merged);
  await mergedTickets(runs, openPulls, merged);
  await promotions();
  await modelPart();
} finally {
  requestDoneOutput(closedParents);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Coordinator watch\n\n${log.map((l) => `- ${l}`).join('\n') || '- Nothing to do'}\n`);
}
