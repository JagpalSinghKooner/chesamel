// Each run counts its own GitHub calls (#466, ADR-0012 decision 4): #433's
// "n left" reads the App's shared counter, which concurrent jobs blur.
// Every request the shared clients send goes through countedFetch(), REST or
// GraphQL, a retried attempt (#435's limit wait, #371's 5xx retry) counted
// again, and at exit the step's summary gets one line:
//
//   This run: n GitHub calls (REST r, GraphQL g)
//
// The clients: .github/agents/github.ts (and fetchWithLimit() in
// rate-limit.ts, which it sends through), .github/policy/run.ts and
// .github/policy/hold-run.ts. Each calls printCallCountAtExit() when it loads,
// so a run that made no call still says 0. Nothing is written when
// GITHUB_STEP_SUMMARY is unset. A `gh` call made directly in a workflow step
// isn't counted.
//
// .github/policy/call-count.ts is a byte-for-byte copy, because the policy
// workflows check out only .github/policy and the agents' only .github/agents;
// tests/site-agents-call-count.spec.ts keeps the two the same. The tally lives
// on globalThis, so a script that loads both copies (status.ts reads
// ../policy/hold.ts) still counts once and prints one line.

import { appendFileSync } from 'node:fs';

export interface CallCount {
  rest: number;
  graphql: number;
  printing: boolean;
}

const KEY = Symbol.for('chesamel.github-call-count');
const shared = globalThis as unknown as Record<symbol, CallCount | undefined>;
/** This process's tally, shared by both copies of this file. */
export const calls: CallCount = (shared[KEY] ??= { rest: 0, graphql: 0, printing: false });

const urlOf = (input: string | URL | Request) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

/** Whether a request goes to GitHub's GraphQL endpoint (anything else counts as REST). */
export const isGraphql = (url: string) => /^https:\/\/api\.github\.com\/graphql(?:[?#]|$)/.test(url);

/** Counts one request to GitHub. */
export function countCall(url: string) {
  if (isGraphql(url)) calls.graphql++;
  else calls.rest++;
}

/** fetch(), counted. Reads globalThis.fetch at each call, so a test's stub still answers. */
export const countedFetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  countCall(urlOf(input));
  return fetch(input, init);
};

/** The summary line. */
export function callLine(c: { rest: number; graphql: number } = calls): string {
  const n = c.rest + c.graphql;
  return `This run: ${n} GitHub ${n === 1 ? 'call' : 'calls'} (REST ${c.rest}, GraphQL ${c.graphql})`;
}

/** Appends callLine() to $GITHUB_STEP_SUMMARY when the process exits, a failed run included. Once per process. */
export function printCallCountAtExit() {
  if (calls.printing) return;
  calls.printing = true;
  process.on('exit', () => {
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (!summary) return;
    try {
      appendFileSync(summary, `${callLine()}\n\n`);
    } catch {
      // A summary that can't be written never fails the run.
    }
  });
}
