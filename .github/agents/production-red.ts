// Tells the Project Manager what the production check found (#175), as
// chesamel-bot. Run by .github/workflows/production-check.yml:
//
// - MODE=red: opens a `production-red` issue with `needs-human` and an
//   @mention, naming the failing pages, the rollback and the merge that broke
//   it. With one already open, it comments there instead (once per commit).
//   Opening it wakes production-hold.yml, which re-runs every Policy check.
// - MODE=green: comments on an open production-red issue that production
//   passed again (not from a run superseded by a newer merge, SUPERSEDED=true,
//   #292). It never closes it: closing lifts the hold, so that is the
//   Project Manager's call.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo MODE=red SHA=… RUN_URL=… CHECK_URL=…
//   FAILURES_FILE=failures.json ROLLBACK_FILE=rollback.json node .github/agents/production-red.ts

import { existsSync, readFileSync } from 'node:fs';
import { NEEDS_HUMAN } from './engine.ts';
import { all, api, post, type Issue } from './github.ts';
import { PRODUCTION_RED, RED_MARKER, actsOnProduction, failedPages, greenComment, redReport, type JsonReport, type Rollback } from './production-rules.ts';

const mode = process.env.MODE;
const sha = process.env.SHA ?? '';
const runUrl = process.env.RUN_URL ?? '';
if (!sha || !runUrl || (mode !== 'red' && mode !== 'green')) throw new Error('MODE (red or green), SHA and RUN_URL are required');

const readJson = <T>(path: string | undefined, fallback: T): T => (path && existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : fallback);

async function openRed(): Promise<Issue | null> {
  const open = (await all<Issue>(`/issues?state=open&labels=${PRODUCTION_RED}`, 100)).filter((i) => !i.pull_request);
  return open.sort((a, b) => a.number - b.number)[0] ?? null;
}

async function commentOnce(n: number, body: string) {
  const comments = await all<{ body: string }>(`/issues/${n}/comments`, 1000);
  if (comments.some((c) => c.body.includes(RED_MARKER(sha)))) return console.log(`#${n} already has this commit's result`);
  await post(`/issues/${n}/comments`, { body });
  console.log(`Commented on #${n}`);
}

async function main() {
  // #256: a manual run only reports. production-check.yml never runs this then; this is the second guard.
  if (!actsOnProduction(process.env.GITHUB_EVENT_NAME)) return console.log(`A ${process.env.GITHUB_EVENT_NAME} run only reports: no production-red issue or comment`);
  // #292: a superseded run loaded no page, so it never tells an issue production passed.
  if (mode === 'green' && process.env.SUPERSEDED === 'true') return console.log('This run was superseded by a newer merge and loaded no page: no comment');
  const open = await openRed();
  if (mode === 'green') {
    if (!open) return console.log('Production is green and no production-red issue is open');
    return commentOnce(open.number, greenComment(sha, runUrl));
  }
  const pulls = await api<{ number: number; title: string; merged_at: string | null }[]>(`/commits/${sha}/pulls`).catch(() => []);
  const pull = pulls.find((p) => p.merged_at) ?? null;
  const report = redReport({
    sha,
    pull: pull && { number: pull.number, title: pull.title },
    failures: failedPages(readJson<JsonReport>(process.env.FAILURES_FILE, { suites: [], errors: [{ message: 'the check left no report' }] })),
    rollback: readJson<Rollback>(process.env.ROLLBACK_FILE, { rolledBack: false, reason: 'the rollback step left no result' }),
    runUrl,
    url: process.env.CHECK_URL ?? '',
  });
  console.log(report.body);
  if (open) return commentOnce(open.number, report.body);
  const issue = await post<{ number: number }>('/issues', { title: report.title, body: report.body, labels: [PRODUCTION_RED, NEEDS_HUMAN] });
  console.log(`Opened #${issue.number}`);
}

await main();
