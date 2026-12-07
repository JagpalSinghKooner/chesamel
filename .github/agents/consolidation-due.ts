// The daily check of .github/workflows/consolidation.yml (#26, Q95, Q98): is
// Consolidation due? Uses only GITHUB_TOKEN (Actions, Issues and Pull
// requests read). Writes due=, why=, batch=, entries=, diaries= (the `diaries`
// commit this run reads, so the model and the pull request see the same
// batch), start=, closed_hiccups=, today= (#476) and open_tickets= (#635: the
// open tickets a repeat can name as `existing`, as one line of JSON) to
// $GITHUB_OUTPUT.
//
// start (#246) is whether a due run starts the model: new Diary entries, or
// new hiccups alone (open hiccups on main no earlier Consolidation ticket
// cites, Q7), so hiccup tickets open even with no Lessons (#177's Q4).
// Only hiccups added to main since the last run count (#285), so one that
// repeats nothing doesn't start the model on every due run; a run started
// for them alone says so, naming them, in its summary (#285).
//
// The last run is the newest run of this workflow whose `Apply` job
// succeeded: a run that opened a pull request, or found nothing to learn. A
// red run (Q99) resets nothing, so the next daily check tries again.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo MANUAL=false node .github/agents/consolidation-due.ts

import { appendFileSync } from 'node:fs';
import { BOT } from './engine.ts';
import { LABEL, addedSince, due, findLastRun, finishedSince, hiccupsOnlyWhy, newHiccups, startsModel, type Closed, type RunInfo } from './consolidation-rules.ts';
import { batchAndHistory, diariesHead, runHiccups, todayUtc } from './consolidation-git.ts';
import { closedCitedOf, consolidationTickets } from './consolidation-earlier.ts';
import { openTickets } from './consolidation-earlier.ts';
import { hiccupFilesAddedSince } from './consolidation-added.ts';
import { all, api } from './github.ts';

const WORKFLOW = 'consolidation.yml';
const manual = process.env.MANUAL === 'true';
const thisRun = Number(process.env.GITHUB_RUN_ID ?? 0);
const now = new Date().toISOString();
// #476: the run's one date, worked out here once and written as today= (the
// batch's name too), so the model job and Apply count hiccups on the same day.
process.env.TODAY ||= now.slice(0, 10);
const today = todayUtc();

// Asked for by event: issue comments and relay runs also start this workflow (#168's review).
const lastRun = () =>
  findLastRun({
    thisRun,
    runs: async (event) => (await api<{ workflow_runs: RunInfo[] }>(`/actions/workflows/${WORKFLOW}/runs?event=${event}&per_page=60`)).workflow_runs,
    applied: async (id) => (await api<{ jobs: { name: string; conclusion: string | null }[] }>(`/actions/runs/${id}/jobs`)).jobs.some((j) => j.name === 'Apply' && j.conclusion === 'success'),
  });

const open = (await all<{ number: number; user: { login: string } | null; labels: { name: string }[] }>('/pulls?state=open', 300)).find(
  (p) => p.user?.login === BOT && p.labels.some((l) => l.name === LABEL),
);
const last = await lastRun();
const closed = last ? await all<Closed>(`/issues?state=closed&since=${encodeURIComponent(last)}&sort=updated&direction=desc`, 1000) : [];
const finished = finishedSince(closed, last);
const verdict = due({ now, lastRun: last, finished: finished.length, openPr: open?.number ?? null, manual });
const diaries = diariesHead();
const { batch } = batchAndHistory(diaries);
const name = today;
// Only a due run with no new Diary entries needs the count, so only it asks for the earlier tickets.
// Of those, only the ones added since the last run (#285).
// #356: one listing of the earlier tickets gives both what they cite and which are closed; the model job gets the closed ones' hiccups.
const tickets = verdict.due ? await consolidationTickets() : [];
const closedCited = closedCitedOf(tickets);
const freshIds = verdict.due && !batch.length ? addedSince(newHiccups(runHiccups('HEAD', { closedCited, today }), tickets.map((t) => t.cited)), await hiccupFilesAddedSince(last)).map((h) => h.id) : [];
const fresh = freshIds.length;
const start = verdict.due && startsModel({ entries: batch.length, newHiccups: fresh });

console.log(`Last run: ${last ?? 'none'}. Finished since: ${finished.map((n) => `#${n}`).join(', ') || 'none'}. New Diary entries: ${batch.length}.${verdict.due && !batch.length ? ` New hiccups: ${fresh}.` : ''}`);
console.log(`${verdict.due ? 'Due' : 'Not due'}: ${verdict.why}`);
if (verdict.due) console.log(start ? 'The model starts.' : 'Nothing new to read, so the model does not start.');
// #285: a run started for hiccups alone says why in its summary.
if (start && !batch.length) {
  const why = hiccupsOnlyWhy(freshIds, last);
  console.log(why);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${why}\n\n`);
}
// #635: the open tickets the model is shown, so a repeat can name one with the same cause.
// Read only when the model starts; one line of JSON, since the model job holds no token to read issues.
const shown = start ? await openTickets() : [];
if (start) console.log(`Open tickets shown to the model: ${shown.length}.`);
if (process.env.GITHUB_OUTPUT)
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `due=${verdict.due}\nwhy=${verdict.why.replace(/\n/g, ' ')}\nbatch=${name}\nentries=${batch.length}\ndiaries=${diaries}\nstart=${start}\nclosed_hiccups=${closedCited.join(' ')}\ntoday=${today}\nopen_tickets=${JSON.stringify(shown)}\n`,
  );
