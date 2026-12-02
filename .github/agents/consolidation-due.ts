// The daily check of .github/workflows/consolidation.yml (#26, Q95, Q98): is
// Consolidation due? Uses only GITHUB_TOKEN (Actions, Issues and Pull
// requests read). Writes due=, why=, batch= and entries= to $GITHUB_OUTPUT.
//
// The last run is the newest run of this workflow whose `Apply` job
// succeeded: a run that opened a pull request, or found nothing to learn. A
// red run (Q99) resets nothing, so the next daily check tries again.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo MANUAL=false node .github/agents/consolidation-due.ts

import { appendFileSync } from 'node:fs';
import { BOT } from './engine.ts';
import { LABEL, due, finishedSince, type Closed } from './consolidation-rules.ts';
import { batchAndHistory } from './consolidation-git.ts';
import { all, api } from './github.ts';

const WORKFLOW = 'consolidation.yml';
const manual = process.env.MANUAL === 'true';
const thisRun = Number(process.env.GITHUB_RUN_ID ?? 0);
const now = new Date().toISOString();

type Run = { id: number; event: string; created_at: string };
async function lastRun(): Promise<string | null> {
  const { workflow_runs: runs } = await api<{ workflow_runs: Run[] }>(`/actions/workflows/${WORKFLOW}/runs?per_page=40`);
  for (const run of runs.filter((r) => r.id !== thisRun && ['schedule', 'workflow_dispatch'].includes(r.event))) {
    const { jobs } = await api<{ jobs: { name: string; conclusion: string | null }[] }>(`/actions/runs/${run.id}/jobs`);
    if (jobs.some((j) => j.name === 'Apply' && j.conclusion === 'success')) return run.created_at;
  }
  return null;
}

const open = (await all<{ number: number; user: { login: string } | null; labels: { name: string }[] }>('/pulls?state=open', 300)).find(
  (p) => p.user?.login === BOT && p.labels.some((l) => l.name === LABEL),
);
const last = await lastRun();
const closed = last ? await all<Closed>(`/issues?state=closed&since=${encodeURIComponent(last)}&sort=updated&direction=desc`, 1000) : [];
const finished = finishedSince(closed, last);
const verdict = due({ now, lastRun: last, finished: finished.length, openPr: open?.number ?? null, manual });
const { batch } = batchAndHistory();
const name = now.slice(0, 10);

console.log(`Last run: ${last ?? 'none'}. Finished since: ${finished.map((n) => `#${n}`).join(', ') || 'none'}. New Diary entries: ${batch.length}.`);
console.log(`${verdict.due ? 'Due' : 'Not due'}: ${verdict.why}`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${verdict.due}\nwhy=${verdict.why.replace(/\n/g, ' ')}\nbatch=${name}\nentries=${batch.length}\n`);
