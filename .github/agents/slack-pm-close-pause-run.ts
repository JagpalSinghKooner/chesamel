// #web-pm: "close" an alert issue, and "pause" or "resume" the team (#1047,
// ADR-0018 decision 6): the `slack` job's side (chesamel-bot's token, Issues
// and Contents write), registered in slack-pm-receive.ts. The rules and words
// are in slack-pm-close-pause.ts. No side effects on import.
//
// - "close" in a `production-red` or `consolidation-failed` item's thread
//   closes that issue, with "Closed in Slack by <first name>". Being
//   chesamel-bot's, the close fires production-hold.yml as any close does, so
//   the hold follows productionHold() (#218) unchanged.
// - "pause" opens one `paused` issue unless one is open (engine.ts pausedBy()).
// - "resume" closes every open `paused` issue, and since #1290 every open
//   `breaker` issue (a failed canary's, ADR-0020), which holds only the fill. When the forwarder's rule
//   wouldn't turn chesamel-bot's close into kind `resume` (forwardsResume()),
//   this job sends `resume` itself. Since #1163 it never does (it forwards
//   only the Project Manager's own close), so this job always sends it, and
//   the dispatcher accepts it by GitHub's real sender, chesamel-bot, and
//   (#1240) only with chesamel-records' record below on each closed issue.
//
// #1249 (#1199 part 3): each press also leaves chesamel-records' record on
// the issue it acts on (pmPressRecord(), through postRecord() with
// RECORDS_TOKEN), for #1240's readers (pmPressBy()). "close" and "resume"
// post it before chesamel-bot closes the issue, so the close's event finds it,
// and with no records token they close nothing and fail. "pause" posts it
// after opening the issue (its number comes from GitHub), so a missing token
// still pauses, the safe side, and then fails, saying so.

import { BOT, BREAKER, PAUSED, pausedBy } from './engine.ts';
import { HttpError, all, api, dispatch, labels, post, type Issue } from './github.ts';
import { CLOSE_REPLY, PAUSE_REPLY, closeStep, closesItem, forwardsResume, isPauseCommand, isResumeCommand, pausedIssue, pmPressRecord } from './slack-pm-close-pause.ts';
import { postRecord, pressOf } from './slack-records.ts';
import { webPmResumeMessage } from './dispatch-sender.ts';
import type { PmCommand, PmContext, PmItemRef } from './slack-pm-receive.ts';

const openPaused = async () => (await all<Issue>(`/issues?state=open&labels=${PAUSED}`, 100)).filter((i) => !i.pull_request);
/** #1290: "resume" also closes an open `breaker` issue (ADR-0020), which holds only the fill. */
const openBreakers = async () => (await all<Issue>(`/issues?state=open&labels=${BREAKER}`, 100)).filter((i) => !i.pull_request);

/** slack-pm-receive.ts PM_THREAD_COMMANDS: "close" alone in a production-red or Consolidation alert's thread. */
export const CLOSE_THREAD_COMMANDS: PmCommand<PmContext & { item: PmItemRef }>[] = [
  {
    name: 'close',
    match: (text, item) => !!item && closesItem(text, item.kind),
    run: async (ctx) => {
      const { kind, number } = ctx.item;
      const issue = await api<Issue>(`/issues/${number}`).catch((e: HttpError) => {
        if (e.status === 404) return null;
        throw e;
      });
      const step = closeStep({ kind, number, issue: issue ? { pr: !!issue.pull_request, state: issue.state, labels: labels(issue) } : null });
      if (step.do === 'reply') {
        await ctx.say(step.text);
        return `#web-pm: "close" on #${number} (${kind}): nothing closed (${step.text})`;
      }
      // #1249: chesamel-records' record ("Closed in Slack by <first name>.") first; no token, no close.
      await postRecord(number, pmPressRecord({ press: 'close', issue: number, name: ctx.person.name }), pressOf(ctx.p));
      await post(`/issues/${number}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
      await ctx.say(CLOSE_REPLY.closed(number, kind));
      return `#web-pm: closed #${number} (${kind}) in Slack for ${ctx.person.name}`;
    },
  },
];

/** slack-pm-receive.ts PM_COMMANDS: a top-level "pause" or "resume". */
export const PAUSE_COMMANDS: PmCommand[] = [
  {
    name: 'pause',
    match: isPauseCommand,
    run: async (ctx) => {
      const already = pausedBy(await openPaused());
      if (already) {
        await ctx.say(PAUSE_REPLY.already(already));
        return `#web-pm: "pause": already paused by #${already}, nothing opened`;
      }
      const opened = await post<{ number: number }>('/issues', pausedIssue(ctx.person.name));
      await ctx.say(PAUSE_REPLY.paused(opened.number));
      // #1249: after the reply, so the team is paused and told so even when the record then fails.
      await postRecord(opened.number, pmPressRecord({ press: 'pause', issue: opened.number, name: ctx.person.name }), pressOf(ctx.p));
      return `#web-pm: paused by ${ctx.person.name}: opened #${opened.number} (\`${PAUSED}\`)`;
    },
  },
  {
    name: 'resume',
    match: isResumeCommand,
    run: async (ctx) => {
      const paused = await openPaused();
      const breakers = (await openBreakers()).filter((b) => !paused.some((p) => p.number === b.number));
      const open = [...paused, ...breakers].sort((a, b) => a.number - b.number);
      if (!open.length) {
        await ctx.say(PAUSE_REPLY.notPaused);
        return '#web-pm: "resume": not paused, nothing closed';
      }
      let last: Issue | null = null;
      // #1249: each issue gets chesamel-records' record of the press before its close; no token, nothing closed.
      for (const i of open) {
        await postRecord(i.number, pmPressRecord({ press: 'resume', issue: i.number, name: ctx.person.name }), pressOf(ctx.p));
        last = await post<Issue>(`/issues/${i.number}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
      }
      const ns = open.map((i) => i.number);
      // If the forwarder's rule drops chesamel-bot's close (since #1163 it always does), send `resume` here, once.
      const own = !forwardsResume({ number: last?.number ?? ns.at(-1)!, labels: last?.labels ?? [], user: last?.user ?? undefined });
      // #1240: the dispatcher counts it only with chesamel-records' "resume" record on each issue it names (webPmResumeProblem()).
      if (own) await dispatch({ kind: 'resume', ticket: null, actor: BOT, message: webPmResumeMessage(ns) });
      await ctx.say(PAUSE_REPLY.resumed(ns));
      return `#web-pm: resumed by ${ctx.person.name}: closed ${ns.map((n) => `#${n}`).join(', ')}; resume sent by ${own ? 'this job' : 'the forwarder'}`;
    },
  },
];
