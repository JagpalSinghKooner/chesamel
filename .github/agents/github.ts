// A small GitHub REST client for the engine's scripts (#17). No dependencies:
// the workflows check out only .github/agents and run it with Node.

import { EVENT_TYPE, type Payload } from './engine.ts';
import { fetchWithLimit } from './rate-limit.ts';
import { isRead, withRetry } from './retry.ts';
import { printCallCountAtExit } from './call-count.ts';
import { redactBody } from './redact.ts';
import { noteLabels, writeOutcomeAtExit } from './breaker-outcome.ts';

export const repo = process.env.GITHUB_REPOSITORY ?? '';
const token = process.env.GITHUB_TOKEN ?? '';
if (!repo || !token) throw new Error('GITHUB_REPOSITORY and GITHUB_TOKEN are required');
// #466: the step's summary says how many GitHub calls this run made.
printCallCountAtExit();
// #1292: a close-out step (BREAKER_OUTCOME=1) says how its run ended, for the circuit breaker.
writeOutcomeAtExit();

const API = 'https://api.github.com';
const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };

// No parameter properties: Node runs these files by stripping types only.
export class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const url = path.startsWith('http') ? path : `${API}${path.startsWith('/repos/') || path.startsWith('/search') ? '' : `/repos/${repo}`}${path}`;
  // #435: a call refused for GitHub's API limit waits for the reset and is tried once more.
  // #1254: a read (a GET or a GraphQL query) GitHub answers 5xx is tried again with #371's
  // rule (3 tries, 2 and 6 seconds apart); a write is sent once, as GitHub may have applied it (#474).
  // #1222: every body sent (a comment, review, check run, ticket or pull request) is scrubbed of secrets.
  const req = { ...init, body: redactBody(init.body), headers: { ...headers, ...(init.headers ?? {}) } };
  const res = isRead(url, init) ? await withRetry(() => fetchWithLimit(url, req)) : await fetchWithLimit(url, req);
  if (!res.ok) throw new HttpError(`${init.method ?? 'GET'} ${path}: ${res.status} ${await res.text()}`, res.status);
  if (res.status === 204) return undefined as T;
  return (res.headers.get('content-type') ?? '').includes('json') ? ((await res.json()) as T) : ((await res.text()) as T);
}

export const post = <T = unknown>(path: string, body: unknown, method = 'POST') => {
  // #1292: a label added here tells the circuit breaker how a close-out ended (breaker-outcome.ts).
  if (method === 'POST') noteLabels(path, body);
  return api<T>(path, { method, body: JSON.stringify(body) });
};

export async function all<T>(path: string, cap = 1000): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; out.length < cap; page++) {
    const batch = await api<T[]>(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

export interface Issue {
  number: number;
  title: string;
  state: 'open' | 'closed';
  user: { login: string } | null;
  labels: { name: string }[];
  body: string | null;
  pull_request?: unknown;
}

export const labels = (i: Issue) => i.labels.map((l) => l.name);

export async function removeLabel(n: number, label: string) {
  await api(`/issues/${n}/labels/${encodeURIComponent(label)}`, { method: 'DELETE' }).catch((e: HttpError) => {
    if (e.status !== 404) throw e; // already gone
  });
}

/** Open issues that block `n` (GitHub's native issue dependencies). */
export async function openBlockers(n: number): Promise<number[]> {
  const blockers = await all<Issue>(`/issues/${n}/dependencies/blocked_by`, 200);
  return blockers.filter((b) => b.state === 'open').map((b) => b.number);
}

export async function dispatch(payload: Payload) {
  await post('/dispatches', { event_type: EVENT_TYPE, client_payload: payload });
  console.log(`repository_dispatch ${EVENT_TYPE}: ${JSON.stringify(payload)}`);
}
