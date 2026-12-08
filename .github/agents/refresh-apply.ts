// The apply job of the Coordinator's `refresh` (#633, role-coordinator.yml).
// It never runs the model's output: it reads it as data, validates it
// (stale-rules.ts) and checks it against the ticket and GitHub before acting.
// Writes as chesamel-bot (Issues write), so its `ready-for-agent` label
// reaches the forwarder and the dispatcher starts the refreshed ticket.
//
// The dispatcher gave the ticket `in-progress` (its slot) when it started the
// refresh. Every outcome but a usage-limit wait takes it off again:
// - edit: the facts fixed in the body, a comment listing them (or saying
//   nothing changed), `stale` off and `ready-for-agent` off and on;
// - done: closed as completed, naming what on `main` did the work;
// - duplicate: closed in favour of the other ticket by Q6's rule (the one
//   holding the Project Manager's answers, else the older), with what the
//   closed one adds copied onto the kept one; when the stale ticket is the one
//   kept, the other closes and this one starts;
// - contradiction: `needs-info`, quoting the Settled decision and what `main`
//   says now, @mentioning the Project Manager; the decision is never edited.
// A ticket closed as done or a duplicate that was its split parent's last open
// child closes the parent too, as after-merge.ts does (#680, parent-close.ts),
// and the parent goes out as the step's `request-done` output, for the
// workflow's `request-done` job to start the whole-request check.
// A cap, a failed run, an answer that doesn't validate or edits that don't
// apply add `needs-human`, keeping `stale`. #322: the usage limit waits and
// runs the refresh again, keeping the slot. #845: so does a model job that
// failed on GitHub's API limit (#569), or whose time cap cut off github.ts's
// wait for the reset (#739), through waitForApiLimit with `reason: github-api`,
// sharing the 3-wait cap, as coordinator-apply.ts does for the other modes.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo TICKET=123 RESULT=success OUTPUT_FILE=answer/answer.json node .github/agents/refresh-apply.ts

import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { BOT, IN_PROGRESS, NEEDS_HUMAN, NEEDS_INFO, PROJECT_MANAGER, READY, whichCap } from './engine.ts';
import { COORDINATOR_TIMEOUT_MINUTES } from './coordinator-rules.ts';
import { decode, render } from './run-summary.ts';
import { waitForApiLimit, waitForLimit, waitsSoFar } from './usage-limit-github.ts';
import { MODEL_JOBS } from './usage-limit.ts';
import { all, api, labels, post, removeLabel, type Issue } from './github.ts';
import { duplicateSkip, keeperOf, type IssueFacts } from './watch-rules.ts';
import { closeSplitParent, requestDoneOutput } from './parent-close.ts';
import { checkHeld } from './slack-late-check.ts';
import {
  STALE,
  applyEdits,
  bodyQuote,
  contradictionComment,
  contradictionProblem,
  doneComment,
  duplicateClosedComment,
  keptComment,
  parseRefresh,
  refreshedComment,
  stoppedComment,
} from './stale-rules.ts';

const env = (k: string) => process.env[k] ?? '';
const ticket = Number(env('TICKET'));
if (!ticket) throw new Error('TICKET is required');
const run = env('RUN_URL');
const sha = env('MAIN_SHA') || env('GITHUB_SHA');
const log: string[] = [];
const say = (line: string) => {
  console.log(line);
  log.push(line);
};

type Full = Issue & { created_at: string };
type Comment = { user: { login: string } | null; body: string | null };
const comment = (n: number, body: string) => post(`/issues/${n}/comments`, { body });
const closedParents: number[] = [];
/** Closes `n`, then its split parent if `n` was the last open child (#680). */
async function close(n: number, reason: 'completed' | 'duplicate') {
  await post(`/issues/${n}`, { state: 'closed', state_reason: reason }, 'PATCH');
  const parent = await closeSplitParent({ api, post, all }, n, say);
  if (parent && !(await checkHeld(parent, say))) closedParents.push(parent);
}

/**
 * The refresh is over: `stale` and the slot off, and `ready-for-agent` off and on, so the forwarder wakes the dispatcher.
 * The labels are read again first: if `ready-for-agent` was taken off, or a stop label arrived, while the
 * refresh ran, the ticket isn't queued again. Returns whether it was.
 */
async function restart(): Promise<boolean> {
  const now = (await api<{ name: string }[]>(`/issues/${ticket}/labels`)).map((l) => l.name);
  await removeLabel(ticket, STALE);
  await removeLabel(ticket, IN_PROGRESS);
  const held = !now.includes(READY) ? `\`${READY}\` was taken off` : [NEEDS_HUMAN, NEEDS_INFO].find((l) => now.includes(l));
  if (held) {
    say(`#${ticket}: not queued again, since ${held.startsWith('`') ? held : `\`${held}\` is on`} while the refresh ran`);
    return false;
  }
  await removeLabel(ticket, READY);
  await post(`/issues/${ticket}/labels`, { labels: [READY] });
  return true;
}

async function stop(why: string) {
  await post(`/issues/${ticket}/labels`, { labels: [NEEDS_HUMAN] });
  await removeLabel(ticket, IN_PROGRESS);
  await comment(ticket, stoppedComment({ why, summary: render(decode(process.env.SUMMARY)), run }));
  say(`#${ticket}: stopped (${why.split('\n')[0]})`);
}

async function factsOf(n: number, drop: string[] = []): Promise<IssueFacts | undefined> {
  try {
    const i = await api<Full>(`/issues/${n}`);
    const cs = await all<Comment>(`/issues/${n}/comments`, 1000);
    return {
      number: n,
      open: i.state === 'open',
      pull: !!i.pull_request,
      author: i.user?.login ?? '',
      labels: labels(i).filter((l) => !drop.includes(l)),
      createdAt: i.created_at,
      pmComments: cs.filter((c) => c.user?.login === PROJECT_MANAGER).length,
      botComments: cs.filter((c) => c.user?.login === BOT),
    };
  } catch {
    return undefined;
  }
}

async function main() {
  const issue = await api<Full>(`/issues/${ticket}`);
  if (issue.state !== 'open') {
    await removeLabel(ticket, IN_PROGRESS);
    return say(`#${ticket} closed meanwhile: nothing to refresh`);
  }
  const summary = decode(process.env.SUMMARY);
  // #322: the usage limit first, whatever else the run's result says. The ticket keeps its slot while it waits.
  const limit = await waitForLimit({ finalMessage: summary?.finalMessage, waits: waitsSoFar(env('WAITS')), workflow: 'role-coordinator.yml', subject: ticket, mode: 'refresh', who: `The Coordinator's refresh of #${ticket}`, commentOn: [ticket], run });
  if (limit.do === 'wait') return say(`#${ticket}: waits for the usage limit, keeping its slot`);
  if (limit.do === 'escalate') return stop(limit.why);
  const cap = whichCap(env('CAP'), env('RESULT'), Number(env('MINUTES') || 0), COORDINATOR_TIMEOUT_MINUTES);
  // #845: GitHub's API limit waits as the other Coordinator modes do (#569, #739), keeping the slot and `stale`.
  const apiLimitRun = { waits: waitsSoFar(env('WAITS')), workflow: 'role-coordinator.yml', subject: ticket, mode: 'refresh', who: `The Coordinator's refresh of #${ticket}`, commentOn: [ticket], run, workJob: MODEL_JOBS.coordinator };
  // A time cap that cut off github.ts's wait for the reset (#739).
  if (cap === 'time') {
    const apiLimit = await waitForApiLimit({ ...apiLimitRun, timeCap: true });
    if (apiLimit.do === 'wait') return say(`#${ticket}: waits for GitHub's API limit, keeping its slot`);
    if (apiLimit.do === 'escalate') return stop(apiLimit.why);
  }
  if (cap) return stop(cap === 'turns' ? 'it hit the turn cap (80, Q62).' : `it hit the time cap (${COORDINATOR_TIMEOUT_MINUTES} minutes, Q62).`);
  // A model job that failed on GitHub's API limit (#569, as a builder's does, #435).
  if (env('RESULT') === 'failure') {
    const apiLimit = await waitForApiLimit(apiLimitRun);
    if (apiLimit.do === 'wait') return say(`#${ticket}: waits for GitHub's API limit, keeping its slot`);
    if (apiLimit.do === 'escalate') return stop(apiLimit.why);
  }
  if (env('RESULT') !== 'success') return stop('it failed before it answered.');
  const file = env('OUTPUT_FILE');
  if (!file || !existsSync(file)) return stop('it gave no answer.');
  const parsed = parseRefresh(readFileSync(file, 'utf8'), ticket);
  if (!parsed.ok) return stop(`its answer didn't validate:\n\n${parsed.problems.map((p) => `- ${p}`).join('\n')}`);
  const { summary: words, refresh: r } = parsed.output;

  if (r.outcome === 'edit' || r.outcome === 'contradiction') {
    const edited = applyEdits(issue.body, r.edits);
    if (!edited.ok) return stop(`its edits didn't apply, so none was made:\n\n${edited.problems.map((p) => `- ${p}`).join('\n')}`);
    if (r.outcome === 'contradiction') {
      const why = contradictionProblem(issue.body, r.decision!);
      if (why) return stop(`it found a contradicted Settled decision, but ${why}.`);
    }
    if (r.edits.length) await post(`/issues/${ticket}`, { body: edited.body }, 'PATCH');
    if (r.outcome === 'edit') {
      await comment(ticket, refreshedComment({ edits: r.edits, summary: words, sha }));
      if (await restart()) say(`#${ticket}: refreshed (${r.edits.length} fact${r.edits.length === 1 ? '' : 's'} fixed); it starts at the next free slot`);
      return;
    }
    await post(`/issues/${ticket}/labels`, { labels: [NEEDS_INFO] });
    await comment(ticket, contradictionComment({ decision: r.decision!, main: r.main!, summary: words, edits: r.edits, sha }));
    await removeLabel(ticket, STALE);
    await removeLabel(ticket, IN_PROGRESS);
    return say(`#${ticket}: a Settled decision main contradicts, so needs-info`);
  }

  if (r.outcome === 'done') {
    await comment(ticket, doneComment({ evidence: r.evidence!, summary: words, sha }));
    await removeLabel(ticket, STALE);
    await removeLabel(ticket, IN_PROGRESS);
    await close(ticket, 'completed');
    return say(`#${ticket}: closed, its work is already on main`);
  }

  // duplicate: Q6's rule picks which one is kept. The stale ticket's own
  // `in-progress` and `stale` are the refresh's, so they don't count against closing it.
  const other = r.keep!;
  const me = await factsOf(ticket, [IN_PROGRESS, STALE]);
  const them = await factsOf(other);
  const keep = me && them ? keeperOf(me, them) : other;
  if (keep === other) {
    const why = duplicateSkip({ close: ticket, keep: other, adds: r.adds! }, me, them);
    if (why) return stop(`it found #${other} covers this work, but this one can't be closed in its favour: ${why}.`);
    await comment(other, keptComment({ closed: ticket, adds: r.adds!, restarts: false }));
    await comment(ticket, duplicateClosedComment({ keep: other, summary: words }));
    await removeLabel(ticket, STALE);
    await removeLabel(ticket, IN_PROGRESS);
    await close(ticket, 'duplicate');
    return say(`#${ticket}: closed as a duplicate of #${other}`);
  }
  const why = duplicateSkip({ close: other, keep: ticket, adds: r.adds! }, them, me);
  if (why) return stop(`it found #${other} covers this work, and this ticket is the one to keep (Q6's rule), but #${other} can't be closed: ${why}.`);
  await comment(other, duplicateClosedComment({ keep: ticket, summary: words }));
  await close(other, 'duplicate');
  await comment(ticket, keptComment({ closed: other, adds: bodyQuote((await api<Full>(`/issues/${other}`)).body), restarts: true }));
  if (await restart()) say(`#${ticket}: kept, #${other} closed as its duplicate; it starts at the next free slot`);
}

try {
  await main();
} finally {
  requestDoneOutput(closedParents);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Coordinator refresh #${ticket} (#633)\n\n${log.map((l) => `- ${l}`).join('\n') || '- Nothing done'}\n`);
}
