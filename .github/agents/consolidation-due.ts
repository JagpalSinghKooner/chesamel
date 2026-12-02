// The daily check of .github/workflows/consolidation.yml (#26, Q95, Q98): is
// Consolidation due? Uses only GITHUB_TOKEN (Actions, Issues and Pull
// requests read). Writes due=, why=, batch=, entries= and diaries= (the `diaries`
// commit this run reads, so the model and the pull request see the same
// batch) to $GITHUB_OUTPUT, and for #177 main= (the main commit whose
// hiccups every job reads), last= (the last run's start, '' with none) and
// hiccups= (how many open hiccups are new since it).
//
// The last run is the newest run of this workflow whose `Apply` job
// succeeded: a run that opened a pull request, or found nothing to learn. A
// red run (Q99) resets nothing, so the next daily check tries again.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo MANUAL=false node .github/agents/consolidation-due.ts

import { appendFileSync } from 'node:fs';
import { BOT } from './engine.ts';
import { LABEL, due, findLastRun, finishedSince, type Closed, type RunInfo } from './consolidation-rules.ts';
import { batchAndHistory, diariesHead, mainHead, runHiccups } from './consolidation-git.ts';
import { all, api } from './github.ts';

const WORKFLOW = 'consolidation.yml';
const manual = process.env.MANUAL === 'true';
const thisRun = Number(process.env.GITHUB_RUN_ID ?? 0);
const now = new Date().toISOString();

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
const name = now.slice(0, 10);
const main = mainHead();
const hiccups = runHiccups(main, last ?? '');
const fresh = hiccups.filter((h) => h.isNew).length;

console.log(`Last run: ${last ?? 'none'}. Finished since: ${finished.map((n) => `#${n}`).join(', ') || 'none'}. New Diary entries: ${batch.length}. Open hiccups: ${hiccups.length}, ${fresh} new since the last run.`);
console.log(`${verdict.due ? 'Due' : 'Not due'}: ${verdict.why}`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${verdict.due}\nwhy=${verdict.why.replace(/\n/g, ' ')}\nbatch=${name}\nentries=${batch.length}\ndiaries=${diaries}\nmain=${main}\nlast=${last ?? ''}\nhiccups=${fresh}\n`);
