// How one agent run's close-out ended, for the circuit breaker (#1292,
// ADR-0020 decision 4). Each Role's close-out step (report.ts, verdict.ts,
// designer-apply.ts and the Coordinator's apply scripts) runs with
// BREAKER_OUTCOME=1; at exit it writes `breaker=<outcome>` to $GITHUB_OUTPUT,
// and the job's two marker steps (BREAKER_STEPS in breaker-rules.ts) record it
// where breaker.ts reads it back, the run's own jobs.
//
// - `failed`: the step failed, or it added `needs-human` (any issue), or the
//   ticket already carried `needs-human` from the run's own stop (report.ts
//   notes that, since the push job, not report.ts, adds it from stop.txt);
// - `none`: it started a usage-limit or GitHub API-limit wait (#322, #435),
//   or the run stopped to ask (`needs-info` on its own ticket): neither
//   counts nor resets;
// - `ok`: anything else, the run ended well, which resets the count.
//
// github.ts notes every label it adds (noteLabels()), usage-limit-github.ts
// every wait it starts (noteWait()). No network and nothing at import but the
// exit hook, and that only with BREAKER_OUTCOME=1.

import { appendFileSync } from 'node:fs';
import { NEEDS_HUMAN, NEEDS_INFO } from './engine.ts';

export type Outcome = 'failed' | 'ok' | 'none';

export interface Seen {
  needsHuman: boolean;
  asked: boolean;
  waited: boolean;
}

const seen: Seen = { needsHuman: false, asked: false, waited: false };

/** The outcome from what the close-out did and how it exited. A wait wins: the run runs again. */
export function outcomeOf(o: Seen & { exitCode: number }): Outcome {
  if (o.waited) return 'none';
  if (o.exitCode !== 0 || o.needsHuman) return 'failed';
  if (o.asked) return 'none';
  return 'ok';
}

/** The issue a `POST /issues/<n>/labels` call labels, or null for any other call. */
export function labelledIssue(path: string): number | null {
  const m = path.match(/^\/issues\/(\d+)\/labels$/);
  return m ? Number(m[1]) : null;
}

/**
 * github.ts's post() calls this for every write. `needs-human` on any issue
 * counts; `needs-info` only on the run's own subject (TICKET), so the
 * Coordinator's go-ahead questions on a split's new tickets aren't a stop.
 */
export function noteLabels(path: string, body: unknown, subject = Number(process.env.TICKET) || 0) {
  const n = labelledIssue(path);
  if (n === null) return;
  const added = ((body as { labels?: unknown } | null)?.labels ?? []) as unknown[];
  if (added.includes(NEEDS_HUMAN)) seen.needsHuman = true;
  if (added.includes(NEEDS_INFO) && n === subject) seen.asked = true;
}

/** report.ts: the run's own stop, which the push job labelled from stop.txt. */
export function noteStopLabels(labels: string[]) {
  if (labels.includes(NEEDS_HUMAN)) seen.needsHuman = true;
  else if (labels.includes(NEEDS_INFO)) seen.asked = true;
}

/** usage-limit-github.ts: the run waits for a limit and runs again. */
export function noteWait() {
  seen.waited = true;
}

let installed = false;

/** With BREAKER_OUTCOME=1, writes `breaker=<outcome>` to $GITHUB_OUTPUT when the process exits. */
export function writeOutcomeAtExit(env: NodeJS.ProcessEnv = process.env) {
  if (installed || env.BREAKER_OUTCOME !== '1' || !env.GITHUB_OUTPUT) return;
  installed = true;
  const file = env.GITHUB_OUTPUT;
  process.on('exit', (code) => {
    const outcome = outcomeOf({ ...seen, exitCode: code || Number(process.exitCode ?? 0) || 0 });
    appendFileSync(file, `breaker=${outcome}\n`);
    console.log(`Circuit breaker (#1292): this run counts as ${outcome}`);
  });
}
