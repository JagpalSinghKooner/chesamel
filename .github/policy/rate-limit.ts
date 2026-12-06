// A call GitHub refuses for its API limit waits for the reset and is tried
// once more (#435 decision 1), instead of failing a run or stalling a ticket.
// Used by every client: .github/agents/github.ts (chesamel-bot's App token and
// the Actions job token alike, REST and GraphQL) and the Policy check's and
// production hold's own clients. .github/policy/rate-limit.ts is a byte-for-byte
// copy, because those workflows check out only .github/policy;
// tests/site-agents-api-limit.spec.ts keeps the two the same.
//
// - Refused for the limit: 403 or 429 with `x-ratelimit-remaining: 0`, or
//   with `retry-after` (GitHub's secondary limit).
// - The wait: `retry-after` seconds, else until `x-ratelimit-reset`, plus a
//   few seconds. At most MAX_LIMIT_WAIT_MINUTES (the limit resets hourly);
//   further away, or no reset given, the call fails as before.
// - One retry only: a second refusal fails as before.
// - Each attempt is counted for the run's summary line (#466, call-count.ts).

import { countedFetch } from './call-count.ts';

export const MAX_LIMIT_WAIT_MINUTES = 60;
const MARGIN_SECONDS = 5;

type HeaderBag = { get(name: string): string | null };

/** Whether GitHub refused the call for its API limit. */
export function rateLimited(status: number, headers: HeaderBag): boolean {
  if (status !== 403 && status !== 429) return false;
  return headers.get('x-ratelimit-remaining') === '0' || headers.get('retry-after') !== null;
}

/** Milliseconds to wait before the one retry, or null when the reset is unknown or over an hour away. */
export function limitWaitMs(headers: HeaderBag, now: number): number | null {
  const after = headers.get('retry-after');
  const reset = headers.get('x-ratelimit-reset');
  let ms: number | null = null;
  if (after !== null && /^\d+$/.test(after.trim())) ms = Number(after) * 1000;
  else if (reset !== null && /^\d+$/.test(reset.trim())) ms = Number(reset) * 1000 - now;
  if (ms === null) return null;
  ms = Math.max(0, ms) + MARGIN_SECONDS * 1000;
  return ms > MAX_LIMIT_WAIT_MINUTES * 60_000 ? null : ms;
}

export interface LimitDeps {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  log: (line: string) => void;
}

const realDeps: LimitDeps = {
  fetch: (...a) => countedFetch(...a),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => Date.now(),
  log: (line) => console.log(line),
};

/** fetch(), but a call refused for the API limit waits for the reset and is tried once more. */
export async function fetchWithLimit(url: string, init: RequestInit = {}, deps: LimitDeps = realDeps): Promise<Response> {
  const res = await deps.fetch(url, init);
  if (!rateLimited(res.status, res.headers)) return res;
  const ms = limitWaitMs(res.headers, deps.now());
  if (ms === null) {
    deps.log(`::warning::${init.method ?? 'GET'} ${url}: refused for GitHub's API limit, and the reset is unknown or over ${MAX_LIMIT_WAIT_MINUTES} minutes away: not waiting (#435)`);
    return res;
  }
  deps.log(`::notice::${init.method ?? 'GET'} ${url}: refused for GitHub's API limit (${res.status}); waiting ${Math.ceil(ms / 1000)} seconds for the reset, then trying once more (#435)`);
  await res.body?.cancel().catch(() => undefined);
  await deps.sleep(ms);
  return deps.fetch(url, init);
}
