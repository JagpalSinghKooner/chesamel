// #1164 (ADR-0019 decision 3): GitHub re-checks Slack's signature. The Worker
// (worker/src/relay.ts) passes on each request exactly as Slack signed it
// (`client_payload.signed`: the raw body, `X-Slack-Request-Timestamp` and
// `X-Slack-Signature`). Before the dispatcher's `slack` job acts on anything,
// slack-signed-run.ts:
//
//   1. `signature`: checks the HMAC with SLACK_SIGNING_SECRET from `agents`,
//      allowing 30 minutes' age (GitHub queues; the Worker allows 5), reads
//      the signed body the Worker's own way (readBody, dispatchBody) and
//      refuses a payload that differs from it in any field, so a stolen
//      chesamel-slack key or a changed Worker can't fake a message or a press;
//   2. `seen`: refuses an `event_id` or `trigger_id` already acted on by
//      another run, recorded on GitHub on the `slack-seen` branch.
//
// A failed check posts one line to #web-pm and does nothing else (the
// Project Manager, 9 Dec 2026). The rules are here; the script runs them.

import { dispatchBody, readBody, verifySlack } from '../../worker/src/relay.ts';

/** How old a signed request may be when the `slack` job checks it (the Project Manager, 9 Dec 2026). */
export const GITHUB_MAX_AGE_SECONDS = 30 * 60;
/** How long a key is kept on `slack-seen`: past the age window, nothing older can pass anyway. */
export const SEEN_KEEP_SECONDS = GITHUB_MAX_AGE_SECONDS + 5 * 60;
export const SEEN_BRANCH = 'slack-seen';
export const SEEN_FILE = 'seen.json';

export type Checked = { ok: true; key: string; at: number } | { ok: false; why: string };

const ID = /^[A-Za-z0-9._-]{1,200}$/;

/** The same JSON whatever the key order (GitHub's payload may reorder keys). */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    return `{${entries
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Whether a `slack` dispatch's payload is a request Slack signed, and its
 * replay key (`event:<event_id>` or `trigger:<trigger_id>`) and signed time.
 */
export async function checkSigned(payload: unknown, secret: string, nowSeconds: number): Promise<Checked> {
  const p = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const s = p.signed as Record<string, unknown> | undefined;
  if (!s || typeof s !== 'object' || typeof s.body !== 'string' || typeof s.timestamp !== 'string' || typeof s.signature !== 'string') {
    return { ok: false, why: 'the dispatch carries no signed Slack request' };
  }
  if (!secret) return { ok: false, why: 'SLACK_SIGNING_SECRET is not set in the agents environment' };
  if (!/^\d+$/.test(s.timestamp)) return { ok: false, why: "Slack's timestamp isn't a number" };
  const age = nowSeconds - Number(s.timestamp);
  if (age > GITHUB_MAX_AGE_SECONDS) return { ok: false, why: `Slack signed it ${Math.floor(age / 60)} minutes ago, more than ${GITHUB_MAX_AGE_SECONDS / 60}` };
  if (-age > GITHUB_MAX_AGE_SECONDS) return { ok: false, why: `Slack's timestamp is ${Math.floor(-age / 60)} minutes ahead` };
  if (!(await verifySlack(secret, s.timestamp, s.signature, s.body, nowSeconds, GITHUB_MAX_AGE_SECONDS))) return { ok: false, why: "Slack's signature doesn't match" };

  // A button click is form-encoded (`payload=…`); an Events API callback is JSON.
  const reading = readBody(s.body, !s.body.trimStart().startsWith('{'));
  if (reading.do !== 'step' || reading.step.do !== 'take') return { ok: false, why: "the signed request isn't a message or a press the relay passes on" };
  if (!reading.key || !ID.test(reading.key)) return { ok: false, why: 'the signed request has no event_id or trigger_id' };
  const { signed: _signed, ...rest } = p;
  if (canonical(rest) !== canonical(dispatchBody(reading.step).client_payload)) return { ok: false, why: "the dispatch doesn't match the request Slack signed" };
  return { ok: true, key: `${reading.keyKind}:${reading.key}`, at: Number(s.timestamp) };
}

/** The one line a failed check posts to #web-pm: the reason and the run, never the message's words. */
export function refusedLine(why: string, runUrl: string): string {
  return `Slack check refused a dispatch, nothing was done: ${why.replace(/\s+/g, ' ')}. ${runUrl}`;
}

// ---- Acted on once (`slack-seen`) ----

export interface Seen {
  key: string;
  /** The run that acted on it (GITHUB_RUN_ID; a re-run keeps it). */
  run: string;
  /** Slack's signed timestamp, seconds. */
  at: number;
}

/** `seen.json` on `slack-seen`; none yet is empty. Anything malformed throws, so the job stops rather than lets a replay through. */
export function parseSeen(text: string | null): Seen[] {
  if (text === null) return [];
  const data = JSON.parse(text) as unknown;
  if (!Array.isArray(data)) throw new Error(`${SEEN_FILE} is not a list`);
  return data.map((e, i) => {
    const q = e as Partial<Seen>;
    if (typeof q.key !== 'string' || typeof q.run !== 'string' || typeof q.at !== 'number') throw new Error(`${SEEN_FILE} entry ${i + 1} is malformed`);
    return { key: q.key, run: q.run, at: q.at };
  });
}

export type SeenStep =
  /** Another run already acted on this key. */
  | { do: 'replay'; seen: Seen }
  /** This run recorded it before (a re-run of the same run): act, write nothing. */
  | { do: 'again' }
  /** First time: write `next` (older keys dropped), then act. */
  | { do: 'record'; next: Seen[] };

export function seenStep(seen: Seen[], key: string, run: string, at: number, nowSeconds: number): SeenStep {
  const prior = seen.find((s) => s.key === key);
  if (prior) return prior.run === run ? { do: 'again' } : { do: 'replay', seen: prior };
  return { do: 'record', next: [...seen.filter((s) => nowSeconds - s.at <= SEEN_KEEP_SECONDS), { key, run, at }] };
}
