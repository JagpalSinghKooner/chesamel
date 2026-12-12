// Closes out one Role run (#17 items 3 and 4, Q1, Q5). A separate job in the
// Role's workflow, so it runs even when the work job hit its time cap:
//
// - a cap hit or a failed run: `needs-human` and a comment naming the cap or the run;
// - a `needs-info` or `needs-human` stop: the slot is freed;
// - a `needs-info` stop: its question comment opens with its audience (#176,
//   audience.ts), relabelled to the Project Manager when a rule says so;
// - a build that opened its pull request: `agent-pr` is made sure of;
// - a build that ended with neither: `needs-human`, and a comment unless the
//   Role's push job failed and posted its own (#652; every builder's since #1161);
// - #171 Q2: a Required step whose command was refused and never ran
//   afterwards (the run summary's `blocked`): `needs-human` on the ticket and
//   each of its open pull requests, naming the step and quoting the refusal,
//   even when a pull request opened.
// - #337: a fix run that lost a `## Follow-ups` item from its pull request's
//   body (BODY_BEFORE, from the context step): `needs-human` on the ticket and
//   the pull request, naming each lost item (follow-ups-kept.ts). #977: a
//   loss the Project Manager already answered on the ticket passes
//   (unansweredLosses(): lostFollowUps() less those, from the ticket's comments).
//
// - #322: a run that ended on the Claude usage limit waits for the reset and
//   runs again (usage-limit-github.ts): no `needs-human`, the slot kept.
// - #793: a fix run that left its pull request's head unchanged (no commit
//   pushed: a description-only fix, or a no-op merge of `main`) writes
//   `review_again=<pull request>` to $GITHUB_OUTPUT, and the workflow's
//   `review-again` job starts `Agent review` on that same head (reviewAgain in
//   report-rules.ts), so CI isn't re-run on an unchanged tree.
// - #435: a failed work job that both chesamel-bot's `rate_limit` reading and
//   its log say hit GitHub's API limit waits the same way (reason
//   `github-api`, the 3-wait cap shared).
// - #844: a work job its 120-minute time cap stopped while github.ts waited
//   for GitHub's API reset (the reading spent, and rate-limit.ts's "waiting …
//   seconds for the reset" notice in its log) waits the same way, checked
//   before the cap stops it, as #739 does for the model jobs.
//
// Freeing a slot removes `in-progress` and fires `freed`, so the dispatcher
// starts the next frontier ticket. It never checks out the pull request.

import { AGENT_PR, BOT, IN_PROGRESS, NEEDS_HUMAN, NEEDS_INFO, PROJECT_MANAGER, roleTitle, whichCap } from './engine.ts';
import { labelStopQuestion } from './audience-github.ts';
import { all, api, dispatch, labels, post, removeLabel, type Issue } from './github.ts';
import { decode, render } from './run-summary.ts';
import { blockedReason } from './required-steps.ts';
import { lostComment, lostFollowUps, unansweredLosses, type TicketComment } from './follow-ups-kept.ts';
import { waitForApiLimit, waitForLimit, waitsSoFar, workflowFile } from './usage-limit-github.ts';
import { appendFileSync } from 'node:fs';
import { pushJobStopped, reviewAgain } from './report-rules.ts';
import { noteStopLabels } from './breaker-outcome.ts';

const ticket = Number(process.env.TICKET);
const mode = process.env.MODE ?? 'build';
const result = process.env.RESULT ?? ''; // needs.work.result
const cap = process.env.CAP ?? ''; // 'turns' when the execution file says so
const minutes = Number(process.env.MINUTES ?? 0); // how long the work job ran
const skipped = process.env.SKIPPED ?? '';
const run = process.env.RUN_URL ?? '';
// #156: why the run ended, quoted in a stop comment.
const summary = render(decode(process.env.SUMMARY));
// #171 Q2: Required steps the run was refused and never did.
const blocked = decode(process.env.SUMMARY)?.blocked ?? [];
// #337: the body a fix run started from, base64, empty on any other run.
const bodyBefore = process.env.BODY_BEFORE ? Buffer.from(process.env.BODY_BEFORE, 'base64').toString('utf8') : '';
if (!ticket) throw new Error('TICKET is required');

const CAPS = { turns: 'the turn cap (`--max-turns 300`)', time: 'the time cap (`timeout-minutes: 120`)' } as const;

async function freeSlot(why: string) {
  await removeLabel(ticket, IN_PROGRESS);
  await dispatch({ kind: 'freed', ticket, actor: BOT, message: why });
}

async function stop(text: string) {
  await post(`/issues/${ticket}/labels`, { labels: [NEEDS_HUMAN] });
  // #171 Q2: a skipped Required step holds the pull request too, so it can't merge as if done.
  if (blocked.length) for (const p of await ownPulls()) await post(`/issues/${p.number}/labels`, { labels: [NEEDS_HUMAN] });
  await post(`/issues/${ticket}/comments`, { body: `@${PROJECT_MANAGER}, ${text}\n\n${summary ? `${summary}\n\n` : ''}Run: ${run}\n\nTake \`${NEEDS_HUMAN}\` off, or comment here, to restart it from the latest \`main\` (Q14).` });
  await freeSlot(`#${ticket} stopped: needs-human`);
}

async function ownPulls() {
  const pulls = await all<{ number: number; html_url: string; head: { ref: string }; labels: { name: string }[] }>(`/pulls?state=open`, 500);
  return pulls.filter((p) => p.head.ref.startsWith(`${ticket}-`));
}

/** #793: a fix run that pushed nothing gets its review again on the same head; one that pushed is left to CI. */
async function fixFinished(ticketLabels: string[]) {
  const pr = Number(process.env.PR_NUMBER);
  const headBefore = process.env.HEAD_BEFORE ?? '';
  const now = pr ? await api<{ head: { sha: string }; labels: { name: string }[] }>(`/pulls/${pr}`).catch(() => null) : null;
  const again = reviewAgain({ mode, pr, headBefore, headNow: now?.head.sha, labels: [...ticketLabels, ...(now?.labels.map((l) => l.name) ?? [])] });
  if (!again) return console.log(`#${ticket}: fix run finished${now && now.head.sha !== headBefore ? `; #${pr} moved to ${now.head.sha.slice(0, 7)}, so CI runs and then its review` : ''}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `review_again=${again}\n`);
  console.log(`#${ticket}: fix run left #${again} at ${headBefore.slice(0, 7)}, so its review starts again on that head without a CI re-run (#793)`);
}

async function main() {
  const issue = await api<Issue>(`/issues/${ticket}`);
  // #322: the usage limit first, whatever else the run's result says.
  const role = roleTitle(workflowFile().replace(/^role-|\.yml$/g, ''));
  const limit = await waitForLimit({ finalMessage: decode(process.env.SUMMARY)?.finalMessage, waits: waitsSoFar(process.env.WAITS), workflow: workflowFile(), subject: ticket, mode, who: `The ${role}'s ${mode} run on #${ticket}`, commentOn: [ticket], run });
  if (limit.do === 'wait') return;
  if (limit.do === 'escalate') return stop(`the ${mode} run on #${ticket} stopped: ${limit.why}`);

  const capHit = whichCap(cap, result, minutes);

  // #844 (as #739 for the model jobs): a time cap that cut off github.ts's wait for GitHub's API reset waits as the API limit.
  if (capHit === 'time') {
    const apiLimit = await waitForApiLimit({ waits: waitsSoFar(process.env.WAITS), workflow: workflowFile(), subject: ticket, mode, who: `The ${role}'s ${mode} run on #${ticket}`, commentOn: [ticket], run, timeCap: true });
    if (apiLimit.do === 'wait') return;
    if (apiLimit.do === 'escalate') return stop(`the ${mode} run on #${ticket} stopped: ${apiLimit.why}`);
  }
  if (capHit) return stop(`the ${mode} run on #${ticket} stopped at ${CAPS[capHit]} (Q5).`);
  if (result === 'failure') {
    const apiLimit = await waitForApiLimit({ waits: waitsSoFar(process.env.WAITS), workflow: workflowFile(), subject: ticket, mode, who: `The ${role}'s ${mode} run on #${ticket}`, commentOn: [ticket], run });
    if (apiLimit.do === 'wait') return;
    if (apiLimit.do === 'escalate') return stop(`the ${mode} run on #${ticket} stopped: ${apiLimit.why}`);
  }
  if (result !== 'success') return stop(`the ${mode} run on #${ticket} failed before it finished.`);

  if (skipped) {
    // The guard found work already there. A pull request means the ticket is in hand.
    if ((await ownPulls()).length) return console.log(`#${ticket}: ${skipped}; its pull request is open`);
    return stop(`#${ticket} wasn't started: ${skipped}, but no pull request is open for it. Delete the leftover branch, then restart.`);
  }

  if (blocked.length) return stop(`the ${mode} run on #${ticket} stopped: ${blockedReason(blocked)}`);

  if (mode === 'fix' && bodyBefore) {
    let ticketComments: TicketComment[] | null = null;
    for (const p of await ownPulls()) {
      const after = (await api<{ body: string | null }>(`/pulls/${p.number}`)).body;
      if (!lostFollowUps(bodyBefore, after).length) continue; // read the ticket's comments only for a loss
      ticketComments ??= await all<TicketComment>(`/issues/${ticket}/comments`, 1000);
      const lost = unansweredLosses(bodyBefore, after, ticketComments);
      if (!lost.length) continue;
      await post(`/issues/${p.number}/labels`, { labels: [NEEDS_HUMAN] });
      return stop(lostComment(p.number, lost));
    }
  }

  if (labels(issue).some((l) => l === NEEDS_INFO || l === NEEDS_HUMAN)) {
    // #1292: the run's own stop, labelled by the push job from stop.txt, tells the circuit breaker how it ended.
    noteStopLabels(labels(issue));
    if (labels(issue).includes(NEEDS_INFO)) await labelStopQuestion(ticket);
    return freeSlot(`#${ticket} stopped to ask`);
  }
  if (mode === 'fix') return fixFinished(labels(issue));
  if (mode !== 'build') return console.log(`#${ticket}: ${mode} run finished`);

  const pulls = await ownPulls();
  if (!pulls.length && pushJobStopped(process.env.PUSH_RESULT)) {
    // #652: the push job already commented why; `needs-human` once, no second comment.
    await post(`/issues/${ticket}/labels`, { labels: [NEEDS_HUMAN] });
    return freeSlot(`#${ticket} stopped: the push job failed`);
  }
  if (!pulls.length) return stop(`the build run on #${ticket} ended without a pull request or a question.`);
  for (const p of pulls) {
    if (!p.labels.some((l) => l.name === AGENT_PR)) await post(`/issues/${p.number}/labels`, { labels: [AGENT_PR] });
    console.log(`#${ticket}: ${p.html_url}`);
  }
}

await main();
