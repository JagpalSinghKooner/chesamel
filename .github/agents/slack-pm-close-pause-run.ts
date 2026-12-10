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
// - "resume" closes every open `paused` issue. When the forwarder's rule
//   wouldn't turn chesamel-bot's close into kind `resume` (forwardsResume()),
//   this job sends `resume` itself. Since #1163 it never does (it forwards
//   only the Project Manager's own close), so this job always sends it, and
//   the dispatcher accepts it by GitHub's real sender, chesamel-bot.

import { BOT, PAUSED, pausedBy } from './engine.ts';
import { HttpError, all, api, dispatch, labels, post, type Issue } from './github.ts';
import { CLOSE_REPLY, PAUSE_REPLY, closeStep, closedInSlack, closesItem, forwardsResume, isPauseCommand, isResumeCommand, pausedIssue } from './slack-pm-close-pause.ts';
import type { PmCommand, PmContext, PmItemRef } from './slack-pm-receive.ts';

const openPaused = async () => (await all<Issue>(`/issues?state=open&labels=${PAUSED}`, 100)).filter((i) => !i.pull_request);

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
      await post(`/issues/${number}/comments`, { body: closedInSlack(ctx.person.name) });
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
      return `#web-pm: paused by ${ctx.person.name}: opened #${opened.number} (\`${PAUSED}\`)`;
    },
  },
  {
    name: 'resume',
    match: isResumeCommand,
    run: async (ctx) => {
      const open = (await openPaused()).sort((a, b) => a.number - b.number);
      if (!open.length) {
        await ctx.say(PAUSE_REPLY.notPaused);
        return '#web-pm: "resume": not paused, nothing closed';
      }
      let last: Issue | null = null;
      for (const i of open) last = await post<Issue>(`/issues/${i.number}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
      const ns = open.map((i) => i.number);
      // If the forwarder's rule drops chesamel-bot's close (since #1163 it always does), send `resume` here, once.
      const own = !forwardsResume({ number: last?.number ?? ns.at(-1)!, labels: last?.labels ?? [], user: last?.user ?? undefined });
      if (own) await dispatch({ kind: 'resume', ticket: null, actor: BOT, message: `${ns.map((n) => `#${n}`).join(', ')} closed from #web-pm (#1047)` });
      await ctx.say(PAUSE_REPLY.resumed(ns));
      return `#web-pm: resumed by ${ctx.person.name}: closed ${ns.map((n) => `#${n}`).join(', ')}; resume sent by ${own ? 'this job' : 'the forwarder'}`;
    },
  },
];
