// The dispatcher (#17 item 2): a plain script, no model call. Run by
// .github/workflows/dispatcher.yml on every repository_dispatch, with the
// workflow's own GITHUB_TOKEN: issues write for labels, actions write to start
// Role jobs. Two steps:
//
// - STEP=event: what this one payload asks for (a restart's label, a
//   `request` or `request-done` for the Coordinator (#79), a `fix` round
//   (#24), a `rebase` run for a branch behind main's redirects (#221), conflicted agent and chesamel-bot pull requests after a merge, #1008). Outside the
//   concurrency group, since GitHub keeps only one pending run per group and
//   would drop an event.
// Both first check GitHub's sender (#1163, dispatch-sender.ts): a payload's
// actor is never trusted, and a refusal fails the step and does nothing else.
//
// - STEP=fill: fills free slots from the frontier. In the `dispatcher` group,
//   one at a time, so two events never start the same ticket. It reads all
//   state afresh, so a pending fill GitHub replaces loses nothing.
//
//   DRY_RUN=1 STEP=fill GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo GITHUB_EVENT_PATH=event.json node .github/agents/dispatch.ts

import { appendFileSync, readFileSync } from 'node:fs';
import {
  AGENT_PR,
  AWAITING_PM,
  BREAKER,
  IN_PROGRESS,
  NEEDS_HUMAN,
  NEEDS_INFO,
  PAUSED,
  PROJECT_MANAGER,
  READY,
  RESTART_WAITING,
  SLACK_REQUEST,
  SLACK_REQUEST_AUTHOR,
  STALE,
  fixRoundTakesSlot,
  pausedBy,
  pausedRestartComment,
  payloadProblem,
  plan,
  pullEnded,
  restartsOnResume,
  prRole,
  roleTitle,
  roleWorkflow,
  ticketOf,
  waitsOnlyForPm,
  type ClosedPull,
  type HeadCheck,
  type Payload,
  type Ticket,
} from './engine.ts';
import { coordinatorMode, type Mode } from './coordinator-rules.ts';
import { lateWaiting } from './slack-remind.ts';
import { childState } from './parent-close.ts';
import { listedRequester, parsePeople } from './slack-intake.ts';
import { parseState } from './slack-summary.ts';
import { restartReleasesPulls } from './slack-approval.ts';
import { RECORDS_LOGIN } from './slack-approved.ts';
import { HttpError, all, api, labels, openBlockers, post, removeLabel, type Issue } from './github.ts';
// The one hold rule (#218), shared with the Policy check: dispatcher.yml checks out .github/policy too.
import { readHold, type Hold } from '../policy/hold.ts';
// #962: nothing outside the Slack chain starts; the rule is shared with the Policy check.
import { CHAIN_MARK, chainComment, chainProblem, isSlackParent } from '../policy/slack-chain.ts';
import { planInChain } from './slack-chain-start.ts';
import { clashCandidate, clashRebase, type ClashPull } from './clash-rules.ts';
import { breakerCloseProblem, commentProblem, pmReplyProblem, proofNeeded, resumeProblem, senderProblem, unlabelProblem, webPmResumeProblem, type IssueEvent } from './dispatch-sender.ts';
import { openCircuitBreaker, waitsForBreaker } from './breaker-rules.ts';
import { canaryStarts, type CanaryRequest } from './canary-request.ts';
import { canaryHold, readCanaryState } from './canary-hold.ts';

const dryRun = !!process.env.DRY_RUN;
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as { client_payload?: Payload; sender?: { login?: string } };
const payload = event.client_payload ?? null;
// #1163: who GitHub says sent the repository_dispatch, never the payload's actor.
const sender = event.sender?.login ?? '';
const log: string[] = [];
const say = (line: string) => {
  console.log(line);
  log.push(line);
};

async function roleWorkflows(): Promise<Set<string>> {
  const res = await api<{ workflows: { path: string; state: string }[] }>('/actions/workflows?per_page=100');
  return new Set(res.workflows.filter((w) => w.state === 'active').map((w) => w.path.split('/').pop()!));
}

async function startJob(file: string, inputs: Record<string, string>) {
  if (dryRun) return say(`(dry run) would start ${file} ${JSON.stringify(inputs)}`);
  await post(`/actions/workflows/${file}/dispatches`, { ref: 'main', inputs });
  say(`Started ${file} ${JSON.stringify(inputs)}`);
}

/** The ticket's open agent pull request, found by its `<n>-` branch. */
async function agentPull(n: number) {
  const open = (await all<Issue>(`/issues?state=open&labels=${AGENT_PR}`, 200)).filter((i) => i.pull_request);
  for (const i of open) {
    const p = await api<{ number: number; head: { ref: string }; body: string | null }>(`/pulls/${i.number}`);
    if (ticketOf(p.body, p.head.ref) === n) return p.number;
  }
  return null;
}

/**
 * Q1 and decision 15: the Project Manager's answer takes the stop label off,
 * so the ticket rejoins the frontier. A ticket whose agent pull request is
 * open (a `needs-human` after review, #24 Q3) gets one more fix round on that
 * pull request instead, with the Project Manager's comment as input.
 */
async function restart(n: number, workflows: Set<string>) {
  // #632: while paused, the Project Manager's restart waits for resume ("No, it waits for resume", #595).
  const paused = await pausedIssue();
  if (paused) {
    if (!dryRun) {
      await post(`/issues/${n}/comments`, { body: pausedRestartComment(paused) });
      // A restart by taking needs-human off leaves no stop label: this label is how resume finds it.
      await post(`/issues/${n}/labels`, { labels: [RESTART_WAITING] });
    }
    return say(`Restart #${n}: waits, the queue is paused by #${paused}`);
  }
  const issue = await api<Issue>(`/issues/${n}`);
  const stops = labels(issue).filter((l) => l === NEEDS_INFO || l === NEEDS_HUMAN);
  if (!dryRun) for (const l of stops) await removeLabel(n, l);
  // #1292: a restart, by the Project Manager or a resume, ends any wait, so a later resume never restarts it again.
  if (labels(issue).includes(RESTART_WAITING) && !dryRun) await removeLabel(n, RESTART_WAITING);
  say(`Restart #${n}: removed ${stops.join(', ') || 'nothing (already cleared)'}`);
  // #974: a Slack request whose last Needs changes went to the Project Manager put `needs-human` on its open pull
  // requests too; their restart takes it off them, so the extra round's fix run turns auto-merge back on (#577).
  if (labels(issue).includes(SLACK_REQUEST) && issue.user?.login === SLACK_REQUEST_AUTHOR) {
    const own = await all<{ user: { login: string } | null; body: string | null }>(`/issues/${n}/comments`, 1000);
    // #1131: the presses are chesamel-records' records; chesamel-bot's copies never count.
    if (restartReleasesPulls(own.filter((c) => c.user?.login === RECORDS_LOGIN).map((c) => c.body ?? ''))) {
      if (!dryRun) for (const x of await requestPulls(n)) await removeLabel(x, NEEDS_HUMAN);
      say(`#${n}: its last Needs changes went to the Project Manager, so ${NEEDS_HUMAN} is off its open pull requests too (#974)`);
    }
  }
  // #79: a request or a split parent restarts the Coordinator, never the Developer.
  const mode = await coordinatorFor(issue);
  if (mode) return startCoordinator(n, mode, workflows);
  // #80 Q67: the fix round is the ticket's own Role's.
  const role = prRole(labels(issue));
  const pr = await agentPull(n);
  if (!pr || !role || !workflows.has(roleWorkflow(role))) return;
  // The Project Manager may both comment and take the label off: two
  // restarts, but only one fix round.
  if (await fixRunning(n, role)) return say(`#${n}: a fix run is already queued or running`);
  // #1225 decision 3: an `awaiting-pm` ticket's fix round takes no slot.
  const takesSlot = fixRoundTakesSlot(labels(issue));
  if (!dryRun) {
    await removeLabel(pr, NEEDS_HUMAN);
    if (takesSlot) await post(`/issues/${n}/labels`, { labels: [IN_PROGRESS] });
  }
  say(`#${n} has pull request #${pr} open: one more fix round (#24 Q3)${takesSlot ? '' : `, taking no slot (${AWAITING_PM}, #1225)`}`);
  await startJob(roleWorkflow(role), { ticket: String(n), mode: 'fix' });
}

/** #974: a Slack request's open pull requests, those whose ticket is one of its sub-issues (as slack-receive.ts's escalation found them). */
async function requestPulls(request: number): Promise<number[]> {
  const children = new Set((await all<Issue>(`/issues/${request}/sub_issues`, 100)).map((c) => c.number));
  const pulls = await all<{ number: number; body: string | null; head: { ref: string } }>('/pulls?state=open', 1000);
  return pulls.filter((x) => children.has(ticketOf(x.body, x.head.ref) ?? 0)).map((x) => x.number);
}

/** A fix run for ticket `n` already queued or running (its run-name is `<Role>: fix #<n>`, e.g. `Developer: fix #12`). */
async function fixRunning(n: number, role: string) {
  for (const status of ['queued', 'in_progress', 'waiting', 'pending']) {
    const res = await api<{ workflow_runs: { display_title: string }[] }>(`/actions/workflows/${roleWorkflow(role)}/runs?status=${status}&per_page=100`);
    if (res.workflow_runs.some((r) => r.display_title === `${roleTitle(role)}: fix #${n}`)) return true;
  }
  return false;
}

/** The ticket's Role that opens pull requests (#80 Q67), or null. */
async function ticketRole(n: number) {
  return prRole(labels(await api<Issue>(`/issues/${n}`)));
}

/** #24: `Agent review` sent the pull request back or found a red check. The ticket's own Role fixes it (#80 Q67). */
async function fix(n: number, workflows: Set<string>) {
  const role = await ticketRole(n);
  if (!role) return say(`#${n} has no role: label for a Role that opens pull requests: its fix round can't start`);
  const file = roleWorkflow(role);
  if (!workflows.has(file)) return say(`No ${file}: #${n}'s fix round can't start`);
  await startJob(file, { ticket: String(n), mode: 'fix' });
}

/** #221: `Agent review` found the pull request only behind `main`'s redirects. The ticket's own Role merges `main` in (mode `rebase`), never a fix round. */
async function rebase(n: number, workflows: Set<string>) {
  const role = await ticketRole(n);
  if (!role) return say(`#${n} has no role: label for a Role that opens pull requests: its rebase run can't start`);
  const file = roleWorkflow(role);
  if (!workflows.has(file)) return say(`No ${file}: #${n}'s rebase run can't start`);
  await startJob(file, { ticket: String(n), mode: 'rebase' });
}

/**
 * #920 (Q1 on #18): a `slack-request` counts only when chesamel-records opened
 * it (#1247, SLACK_REQUEST_AUTHOR: chesamel-bot's starts no intake) and its
 * marker's Slack user is in people.json (main's, checked out with .github/policy).
 */
function slackRequester(issue: Issue): boolean {
  if (!labels(issue).includes(SLACK_REQUEST)) return false;
  const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
  return !!listedRequester({ author: issue.user?.login ?? '', labels: labels(issue), body: issue.body }, people, SLACK_REQUEST_AUTHOR);
}

/** What the Coordinator should do on this issue now (#79), from its sub-issues. */
async function coordinatorFor(issue: Issue): Promise<Mode | null> {
  const children = await all<Issue>(`/issues/${issue.number}/sub_issues`, 100);
  const state = parseState(issue.body);
  return coordinatorMode(
    // #922: a confirmed Request Summary is split; the stage lives in the request's body (slack-summary.ts).
    // #924: a later reply to judge, or a late change, runs it again though it has Role tickets.
    {
      author: issue.user?.login ?? '',
      labels: labels(issue),
      open: issue.state === 'open',
      slackRequester: slackRequester(issue),
      slackStage: state?.stage ?? null,
      slackJudge: !!state?.judge,
      slackLate: !!state?.late,
      // #945: a late change still waiting in Slack holds back the whole-request check.
      slackLateWaiting: lateWaiting(state),
    },
    // #948: an open `parked` follow-up doesn't keep the whole-request check waiting.
    children.map(childState),
  );
}

/** #79, Q61: a Coordinator run takes no in-flight slot, so it gets no `in-progress`. */
async function startCoordinator(n: number, mode: Mode, workflows: Set<string>) {
  const file = roleWorkflow('coordinator');
  if (!workflows.has(file)) return say(`No ${file}: #${n}'s ${mode} can't start`);
  await startJob(file, { ticket: String(n), mode });
}

/**
 * #79: a `change-request` the Project Manager wrote was labelled. Split it, unless it already is.
 * #920: or the `slack` job opened a `slack-request` for a listed person: take it in (`intake`).
 * #922: or its Request Summary was confirmed (the `slack` job sends `request` again): split it.
 */
async function request(n: number, workflows: Set<string>) {
  const issue = await api<Issue>(`/issues/${n}`);
  const mode = await coordinatorFor(issue);
  if (mode !== 'split' && mode !== 'intake')
    return say(`#${n}: not started (it isn't an open change-request by the Project Manager, or a slack-request by ${SLACK_REQUEST_AUTHOR} for someone in people.json, without sub-issues)`);
  if (labels(issue).some((l) => l === NEEDS_INFO || l === NEEDS_HUMAN)) return say(`#${n}: waiting on the Project Manager`);
  await startCoordinator(n, mode, workflows);
}

/**
 * #921 (Q2 on #18): the `slack` job copied the Requester's answer onto their
 * request and sent kind `slack-restart` (chesamel-bot only, payloadProblem).
 * Only a listed person's open `slack-request` with no sub-issues runs its
 * intake again, or (#924) one with Role tickets whose later reply is to be
 * judged or whose late change is under way; `needs-info` (the question) comes off first. Never
 * `needs-human`: that waits for the Project Manager. Like every Coordinator
 * run on open work, it isn't held by the pause switch (#632).
 * #936 (decision 14 on #18): or a Slack request's Role ticket whose question
 * the Requester answered in the thread (slackRoleTicket): restarted exactly
 * as the Project Manager's answer restarts it (`restart`), pause switch included.
 */
async function slackRestart(n: number, workflows: Set<string>) {
  const issue = await api<Issue>(`/issues/${n}`);
  // #936 (decision 14 on #18): the Requester answered a Role ticket's question in its request's thread.
  if (await slackRoleTicket(issue)) {
    say(`#${n}: the Requester answered its question in Slack, so it restarts as the Project Manager's answer would (#936)`);
    return restart(n, workflows);
  }
  if ((await coordinatorFor(issue)) !== 'intake')
    return say(`#${n}: not restarted (it isn't an open slack-request by ${SLACK_REQUEST_AUTHOR} for someone in people.json, without sub-issues, or with a later reply to judge or a late change, #924)`);
  if (labels(issue).includes(NEEDS_HUMAN)) return say(`#${n}: waiting on the Project Manager (${NEEDS_HUMAN})`);
  if (labels(issue).includes(NEEDS_INFO) && !dryRun) await removeLabel(n, NEEDS_INFO);
  say(`#${n}: the Requester answered in Slack, so its intake runs again (#921)`);
  await startCoordinator(n, 'intake', workflows);
}

/**
 * #936: an open Role ticket waiting with `needs-info` (never `needs-human`,
 * which waits for the Project Manager) under an open `slack-request` that
 * chesamel-bot wrote. slack-receive.ts sends `slack-restart` for one only
 * when its question was the Requester's and the Requester answered it.
 */
async function slackRoleTicket(issue: Issue): Promise<boolean> {
  const own = labels(issue);
  if (issue.state !== 'open' || own.includes(SLACK_REQUEST) || !own.includes(NEEDS_INFO) || own.includes(NEEDS_HUMAN)) return false;
  const parent = await api<Issue>(`/issues/${issue.number}/parent`).catch((e: HttpError) => {
    if (e.status === 404) return null; // no parent
    throw e;
  });
  return !!parent && parent.state === 'open' && parent.user?.login === SLACK_REQUEST_AUTHOR && labels(parent).includes(SLACK_REQUEST);
}

/**
 * #950 (Q1 on #19): a Slack request's pull request got a green `Agent review`
 * (verdict.ts, chesamel-bot only, payloadProblem). The Coordinator checks that
 * one pull request against the confirmed Request Summary and the words (mode
 * `pr-check`, named by the pull request's number), then posts its Preview in
 * the thread or sends it back. Like every Coordinator run on open work, it
 * takes no slot and isn't held by the pause switch (#632).
 */
async function slackCheck(ticket: number, pr: number, workflows: Set<string>) {
  const pull = await api<{ state: string; body: string | null; head: { ref: string } }>(`/pulls/${pr}`);
  if (pull.state !== 'open') return say(`#${pr} is ${pull.state}: no check (#950)`);
  if (ticketOf(pull.body, pull.head.ref) !== ticket) return say(`#${pr} isn't ticket #${ticket}'s pull request: no check (#950)`);
  await startCoordinator(pr, 'pr-check', workflows);
}

/**
 * #1289 (ADR-0020 decisions 1 and 3): chesamel-bot asked for canaries on the
 * commit a merge left on main (payloadProblem checked the request). Each named
 * workflow starts once on main by workflow_dispatch; a canary records its
 * result on the commit it ran on, which is main's head when it starts, so a
 * main that moved on since is said here.
 */
async function canary(c: CanaryRequest, workflows: Set<string>) {
  const head = await api<{ sha: string }>('/commits/main');
  if (head.sha !== c.sha) say(`Canary for ${c.sha.slice(0, 7)}: main is at ${head.sha.slice(0, 7)} now, so the canaries run on that commit and record there`);
  for (const s of canaryStarts(c)) {
    if (!workflows.has(s.file)) {
      say(`No active ${s.file}: its canary can't start`);
      continue;
    }
    await startJob(s.file, s.inputs);
  }
}

/** Q11, decision 35: the Coordinator's whole-request check on a split parent that closed with its last child. */
async function requestDone(parent: number, workflows: Set<string>) {
  const issue = await api<Issue>(`/issues/${parent}`);
  if ((await coordinatorFor(issue)) !== 'check') return say(`#${parent}: some sub-issues are still open, or a late change in its Slack thread still waits (#945), so no whole-request check yet`);
  await startCoordinator(parent, 'check', workflows);
}

/**
 * Q7 and Q9: after a merge, an open pull request that now conflicts gets main
 * merged in (mode `rebase`, never force-pushed), by its ticket's Role (#80
 * Q67). #1008: not only `agent-pr` ones but every one by chesamel-bot whose
 * ticket has one `role:` label (rules in clash-rules.ts).
 */
async function conflicts(workflows: Set<string>) {
  const open = (await all<ClashPull>('/pulls?state=open', 200)).filter(clashCandidate);
  for (const pr of open) {
    let state = 'unknown';
    let ref = pr.head.ref;
    // GitHub computes mergeability lazily after a merge: ask a few times.
    for (let i = 0; i < 6; i++) {
      const p = await api<{ mergeable: boolean | null; mergeable_state: string; head: { ref: string } }>(`/pulls/${pr.number}`);
      ref = p.head.ref;
      state = p.mergeable_state;
      if (p.mergeable !== null) break;
      await new Promise((r) => setTimeout(r, 10_000));
    }
    if (state !== 'dirty') continue;
    const ticket = ticketOf(pr.body, ref);
    const plan = clashRebase({ number: pr.number, body: pr.body, head: { ref } }, ticket ? labels(await api<Issue>(`/issues/${ticket}`)) : null);
    if (!plan.start) {
      say(plan.why);
      continue;
    }
    const file = roleWorkflow(plan.role);
    if (!workflows.has(file)) {
      say(`#${pr.number} conflicts, but #${plan.ticket}'s Role has no workflow that opens pull requests; left for the Project Manager`);
      continue;
    }
    await startJob(file, { ticket: String(plan.ticket), mode: 'rebase' });
  }
}

/**
 * Whether production holds the frontier (#175, #218): an open `production-red`
 * issue, or a closed one whose fix hasn't passed the production check on
 * main's head yet. The same rule as the Policy check and the status issue.
 */
async function productionRed(): Promise<Hold | null> {
  return readHold((path) => api(path));
}

/** The open `paused` issue (#632), or null. */
async function pausedIssue(): Promise<number | null> {
  return pausedBy(await all<Issue>(`/issues?state=open&labels=${PAUSED}`, 100));
}

/**
 * #1290 (ADR-0020): why the canary hold holds the fill, or null: the oldest
 * open `breaker` issue, else main's newest change to how agents run without
 * passing `Canary (developer)` and `Canary (reviewer)` (canary-hold.ts). Read
 * by the fill alone, so fix rounds, rebases, Coordinator runs and merges carry on.
 */
async function canaryHeld(open: Issue[]): Promise<string | null> {
  // The fill's one listing of open issues already holds any breaker.
  const breakers = open.filter((i) => !i.pull_request && labels(i).includes(BREAKER)).map((i) => i.number);
  if (breakers.length) return canaryHold({ state: 'none' }, breakers);
  return canaryHold(await readCanaryState(api, new Date()), []);
}

/**
 * #632: the queue resumed. Each stopped ticket whose restart waited for resume restarts now.
 * #1292: so does each ticket the circuit breaker stopped (waitsForBreaker()), once no circuit
 * breaker issue is open: until then it keeps `restart-waiting` and waits.
 */
async function resume(workflows: Set<string>) {
  const paused = await pausedIssue();
  if (paused) return say(`Still paused by #${paused}: nothing resumes`);
  // Read only when a ticket waits for the breaker, so a pause's resume spends no call on it.
  let breaker: number | null | undefined;
  const openBreaker = async () => {
    if (breaker === undefined) breaker = openCircuitBreaker(await all<Issue>(`/issues?state=open&labels=${BREAKER}`, 100));
    return breaker;
  };
  const stopped = new Map<number, Issue>();
  // RESTART_WAITING finds a restart made by taking needs-human off, which leaves no stop label.
  for (const l of [NEEDS_INFO, NEEDS_HUMAN, RESTART_WAITING]) for (const i of await all<Issue>(`/issues?state=open&labels=${l}`, 200)) if (!i.pull_request) stopped.set(i.number, i);
  let waited = 0;
  for (const [n, issue] of [...stopped.entries()].sort((a, b) => a[0] - b[0])) {
    const comments = await all<{ user: { login: string } | null; created_at: string; body: string | null }>(`/issues/${n}/comments`, 1000);
    if (waitsForBreaker(labels(issue), comments)) {
      const open = await openBreaker();
      if (open) {
        say(`Resume: #${n} waits for the circuit breaker #${open} (#1292)`);
        continue;
      }
      waited++;
      say(`Resume: #${n} stopped while the circuit breaker held the queue (#1292)`);
      await restart(n, workflows);
      continue;
    }
    // The label has done its job either way: the restart runs now (restart() takes it off), or a later stop asked again.
    if (!restartsOnResume(comments)) {
      if (labels(issue).includes(RESTART_WAITING) && !dryRun) await removeLabel(n, RESTART_WAITING);
      continue;
    }
    waited++;
    say(`Resume: #${n}'s restart waited while paused`);
    await restart(n, workflows);
  }
  if (!waited) say('Resume: no restart waited');
}

/**
 * #962 (ADR-0016 decision 30, Q21): the ticket's parent is labelled
 * `slack-request` and isn't confirmed with That's everything, start
 * (.github/policy/slack-chain.ts), or null. REST's `/issues/{n}/parent`
 * answers 404 only when there is no parent (#249); any other error fails the
 * fill, so nothing starts unchecked.
 */
async function outsideChain(n: number): Promise<{ request: number; problem: string } | null> {
  const parent = await api<Issue>(`/issues/${n}/parent`).catch((e: HttpError) => {
    if (e.status === 404) return null;
    throw e;
  });
  if (!parent || !isSlackParent(labels(parent))) return null;
  const problem = chainProblem({ labels: labels(parent), author: parent.user?.login ?? '', body: parent.body });
  return problem ? { request: parent.number, problem } : null;
}

/** #962: `needs-human` and a comment @mentioning the Project Manager (unless it is already the newest), so the ticket waits for them. */
async function holdOutsideChain(n: number, request: number, problem: string) {
  say(`#${n} is outside the Slack chain (#${request}: ${problem}): ${NEEDS_HUMAN}, for the Project Manager (#962)`);
  if (dryRun) return;
  await post(`/issues/${n}/labels`, { labels: [NEEDS_HUMAN] });
  const comments = await all<{ body: string | null }>(`/issues/${n}/comments`, 1000);
  // Once per hold: again after the Project Manager took it off while the request was still outside the chain.
  if (!(comments.at(-1)?.body ?? '').includes(CHAIN_MARK)) await post(`/issues/${n}/comments`, { body: chainComment({ request, problem, pm: PROJECT_MANAGER, where: 'start' }) });
}

/**
 * #1225: each `in-progress` or `awaiting-pm` ticket's open agent pull request,
 * found in the open listing the fill already holds (a pull request's `Ticket:`
 * line). Only an `in-progress` ticket's head checks are read (its pull request
 * and check runs, 2 calls), for `waitsOnlyForPm()`. An `awaiting-pm` ticket
 * with none in the listing is looked for once more among the open pull
 * requests, by body or `<n>-` branch. With none open, it counts as gone
 * (`none`) only when its agent pull request closed unmerged: one that merged
 * is left for its after-merge job, which may not have run yet (it isn't in the
 * fill's concurrency group), so the fill never rebuilds merged work
 * (`pullEnded()`, one listing of the 100 most recently updated closed pull requests).
 */
async function readPulls(tickets: Ticket[], listing: Issue[]) {
  const agentPulls = listing.filter((i) => i.pull_request && labels(i).includes(AGENT_PR));
  let listed: { number: number; body: string | null; head: { ref: string }; labels: { name: string }[] }[] | null = null;
  let closed: ClosedPull[] | null = null;
  for (const t of tickets) {
    const flying = t.labels.includes(IN_PROGRESS);
    if (!t.open || !prRole(t.labels) || !(flying || t.labels.includes(AWAITING_PM))) continue;
    let pr = agentPulls.find((i) => ticketOf(i.body) === t.number)?.number ?? null;
    if (!pr && !flying) {
      listed ??= await all('/pulls?state=open', 1000);
      pr = listed.find((p) => p.labels.some((l) => l.name === AGENT_PR) && ticketOf(p.body, p.head.ref) === t.number)?.number ?? null;
    }
    if (!pr) {
      if (flying) continue;
      closed ??= await all<ClosedPull>('/pulls?state=closed&sort=updated&direction=desc', 100);
      const ended = pullEnded(t.number, closed);
      if (ended === 'unmerged') t.pull = 'none';
      else {
        t.pull = 'open';
        say(
          ended === 'merged'
            ? `#${t.number}: its pull request merged, so ${AWAITING_PM} stays until its after-merge closes it (#1225)`
            : `#${t.number}: no open or recently closed agent pull request found, so ${AWAITING_PM} stays (#1225)`,
        );
      }
      continue;
    }
    if (!flying) {
      t.pull = 'open';
      continue;
    }
    const head = await api<{ head: { sha: string } }>(`/pulls/${pr}`);
    const runs = (await api<{ check_runs: HeadCheck[] }>(`/commits/${head.head.sha}/check-runs?filter=all&per_page=100`)).check_runs;
    t.pull = waitsOnlyForPm(runs) ? 'awaits-pm' : 'open';
  }
}

async function fill(workflows: Set<string>, preferred: number | null) {
  const red = await productionRed();
  if (red) {
    const p = plan([], workflows, preferred, red.issue, red.open ? null : red.sha);
    return say(`Held: ${p.held}`);
  }
  const paused = await pausedIssue();
  if (paused) return say(`Held: ${plan([], workflows, preferred, null, null, paused).held}`);
  // #677: one listing of every open issue, labels included, gives the frontier
  // and the in-flight slots (it was one listing for each label).
  // #1225: its pull requests too, for each in-flight ticket's agent pull request.
  const listing = await all<Issue>('/issues?state=open', 1000);
  const open = listing.filter((i) => !i.pull_request);
  const ready = open.filter((i) => labels(i).includes(READY));
  const flying = open.filter((i) => labels(i).includes(IN_PROGRESS));
  const awaiting = open.filter((i) => labels(i).includes(AWAITING_PM));
  const byNumber = new Map<number, Issue>([...ready, ...flying, ...awaiting].map((i) => [i.number, i]));
  const tickets: Ticket[] = [...byNumber.values()].map((i) => ({ number: i.number, open: i.state === 'open', author: i.user?.login ?? '', body: i.body, labels: labels(i), openBlockers: [] }));
  // #1225: whose pull request waits only for the Project Manager (its slot comes free), and whose is gone.
  await readPulls(tickets, listing);
  // #677: blockers only for frontier candidates whose lane still has a slot, stopping once the slots are full.
  // #962: a Slack request's ticket outside the chain goes to the Project Manager, and its slot to the next.
  const { plan: chained, outside } = await planInChain({ tickets, workflows, preferred, blockersOf: openBlockers, outsideChain });
  // #1290: an open `breaker` issue, or main's newest change to how agents run
  // without two passing canaries, holds every start. Read only when something
  // would start (as #677 reads blockers), so a full queue spends no call on it.
  const canary = chained.start.length || outside.length ? await canaryHeld(open) : null;
  const p = canary ? { ...plan(tickets, workflows, preferred, null, null, null, canary), release: chained.release, unawait: chained.unawait } : chained;
  if (canary) say(`Held: ${canary}`);
  else for (const o of outside) await holdOutsideChain(o.ticket, o.request, o.problem);
  // #1225: `awaiting-pm` goes on before `in-progress` comes off, so the ticket never looks unstarted in between.
  for (const n of p.release ?? []) {
    say(`#${n}: its pull request waits only for the Project Manager, so its slot is free (${AWAITING_PM}, #1225)`);
    if (dryRun) continue;
    await post(`/issues/${n}/labels`, { labels: [AWAITING_PM] });
    await removeLabel(n, IN_PROGRESS);
  }
  for (const n of p.unawait ?? []) {
    say(`#${n}: no open pull request any more, so ${AWAITING_PM} comes off and it is a ready ticket again (#1225)`);
    if (!dryRun) await removeLabel(n, AWAITING_PM);
  }
  say(`In flight: ${p.inFlight.map((n) => `#${n}`).join(', ') || 'none'}`);
  for (const s of p.skipped) say(`Skipped #${s.ticket}: ${s.reason}`);
  if (!p.start.length) say('Nothing to start');
  for (const s of p.start) {
    if (!dryRun) await post(`/issues/${s.ticket}/labels`, { labels: [IN_PROGRESS] });
    try {
      // #633: a `stale` ticket is refreshed against main first, holding its slot; the
      // refresh takes `stale` off and puts `ready-for-agent` back, so the next fill starts it.
      if (s.refresh && workflows.has(roleWorkflow('coordinator'))) {
        say(`#${s.ticket} is ${STALE}: the Coordinator refreshes it before it starts (#633)`);
        await startJob(roleWorkflow('coordinator'), { ticket: String(s.ticket), mode: 'refresh' });
        continue;
      }
      await startJob(roleWorkflow(s.role), { ticket: String(s.ticket), mode: 'build' });
    } catch (err) {
      if (!dryRun) await removeLabel(s.ticket, IN_PROGRESS);
      throw err;
    }
  }
}

/** A 404 is "not on GitHub" (null); any other error fails the run, so nothing acts unchecked. */
const orNull = <T>(e: HttpError): T | null => {
  if (e.status === 404) return null;
  throw e;
};

/**
 * #1163 (ADR-0019 decision 6): why GitHub's sender may not cause this payload,
 * or null. For `restart`, and a `resume` not sent by chesamel-bot's #web-pm
 * resume, the Project Manager's own event is read again from GitHub; for
 * chesamel-bot's #web-pm `resume` and `slack-pm-restart`, chesamel-records'
 * record of their press (#1240).
 */
async function refusal(p: Payload): Promise<string | null> {
  const bad = senderProblem(p.kind, sender);
  if (bad) return bad;
  const need = proofNeeded(p, sender);
  const events = (n: number) => all<IssueEvent>(`/issues/${n}/events`, 5000);
  const comments = (n: number) => all<{ user: { login: string } | null; body: string | null; created_at: string }>(`/issues/${n}/comments`, 1000);
  switch (need.read) {
    case 'none':
      return null;
    case 'impossible':
      return need.problem;
    case 'comment': {
      type Comment = { user: { login: string } | null; issue_url: string; created_at: string };
      const comment = await api<Comment>(`/issues/comments/${need.comment}`).catch((e: HttpError) => orNull<Comment>(e));
      return commentProblem(comment, need.ticket, await events(need.ticket));
    }
    case 'unlabel':
      return unlabelProblem(need.ticket, await events(need.ticket));
    case 'resume': {
      const issue = await api<Issue>(`/issues/${need.issue}`).catch((e: HttpError) => orNull<Issue>(e));
      return resumeProblem(issue, issue ? await events(need.issue) : []);
    }
    // #1292: the Project Manager's own close of a `breaker` issue.
    case 'breaker-close': {
      const issue = await api<Issue>(`/issues/${need.issue}`).catch((e: HttpError) => orNull<Issue>(e));
      return breakerCloseProblem(issue, issue ? await events(need.issue) : []);
    }
    // #1240: chesamel-bot's #web-pm kinds count only with chesamel-records' record of the Project Manager's press.
    case 'web-pm-resume': {
      for (const n of need.issues) {
        const issue = await api<Issue & { created_at?: string }>(`/issues/${n}`).catch((e: HttpError) => orNull<Issue & { created_at?: string }>(e));
        const problem = webPmResumeProblem(issue, issue ? await events(n) : [], issue ? await comments(n) : []);
        if (problem) return problem;
      }
      return null;
    }
    case 'pm-reply':
      return pmReplyProblem(need.ticket, await events(need.ticket), await comments(need.ticket));
  }
}

async function main() {
  const problem = payloadProblem(payload);
  if (problem) {
    say(`Ignored: ${problem}`);
    return;
  }
  const p = payload!;
  // #1163: a refused dispatch fails loudly in the run summary and does nothing else.
  const refused = await refusal(p);
  if (refused) {
    say(`Refused (#1163): ${p.kind} sent by ${sender || 'nobody'}, payload actor ${JSON.stringify(p.actor)}: ${refused}`);
    console.log(`::error::Refused (#1163): ${refused}`);
    process.exitCode = 1;
    return;
  }
  say(`Payload: ${JSON.stringify(p)} (sent by ${sender})`);
  const workflows = await roleWorkflows();
  if (process.env.STEP === 'event') {
    if (p.kind === 'restart') await restart(p.ticket!, workflows);
    if (p.kind === 'fix') await fix(p.ticket!, workflows);
    if (p.kind === 'rebase') await rebase(p.ticket!, workflows);
    if (p.kind === 'request') await request(p.ticket!, workflows);
    if (p.kind === 'request-done') await requestDone(p.ticket!, workflows);
    if (p.kind === 'slack-restart') await slackRestart(p.ticket!, workflows);
    if (p.kind === 'slack-check') await slackCheck(p.ticket!, Number(p.message), workflows);
    // #865 (decision 14): the Project Manager's answer in #web-pm restarts the ticket as their GitHub comment does.
    if (p.kind === 'slack-pm-restart') await restart(p.ticket!, workflows);
    if (p.kind === 'merged') {
      await conflicts(workflows);
      // #632: the Coordinator's watch runs after every merged pull request.
      if (workflows.has(roleWorkflow('coordinator'))) await startJob(roleWorkflow('coordinator'), { mode: 'watch' });
    }
    if (p.kind === 'resume') await resume(workflows);
    if (p.kind === 'canary') await canary(p.canary!, workflows);
    return;
  }
  if (process.env.STEP !== 'fill') throw new Error('STEP must be event or fill');
  await fill(workflows, p.kind === 'manual' ? p.ticket : null);
}

try {
  await main();
} finally {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Dispatcher (${process.env.STEP})\n\n${log.map((l) => `- ${l}`).join('\n')}\n`);
}
