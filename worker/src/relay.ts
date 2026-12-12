// The Slack relay (#863, ADR-0009 decision 12, ADR-0016 decisions 3 to 7
// and 13): a Cloudflare Worker that takes in Slack's messages and button
// clicks and passes them to GitHub as `repository_dispatch` kind `slack`.
// No Coordinator logic: the dispatcher's `slack` job records each one and
// answers a new request with "Received" (#18 replaces that with intake).
//
// For each request Slack sends:
//   1. Slack's signature is checked with SLACK_SIGNING_SECRET; anything else is refused (401).
//      #1170: each refusal is counted in SLACK_EVENTS, and more than 5 in 10 minutes
//      posts one alert in #web-pm (ALERT_CHANNEL), at most once a window.
//   2. Slack gets its answer at once (well inside its 3 seconds); the rest runs after, in waitUntil.
//   3. An event already handled (its `event_id`, a button's `trigger_id`, kept 1 hour in
//      the SLACK_EVENTS KV namespace) is skipped, so a resend never makes a second request.
//   4. The bot's own messages (anything with a `bot_id`) and other subtypes are ignored. Since
//      #968 an edit or a deletion of a top-level message (`message_changed`, `message_deleted`,
//      or the tombstone Slack leaves over a deleted message with replies) is passed on as
//      `change`, with no words and no 👀; edits and deletions of thread replies are ignored.
//   5. A direct message gets one reply pointing to the #web- channels; nothing is dispatched.
//   6. Someone not in .github/policy/people.json (read from main each time) gets one thread
//      reply asking them to ask the Project Manager; nothing is dispatched.
//   7. A new top-level message gets 👀; a reply in a thread and a button click get none,
//      and neither does #web-pm (ALERT_CHANNEL), the Project Manager's channel, which takes no requests (#865).
//   8. It is dispatched with chesamel-slack's token. If GitHub can't be reached (the people
//      list or the dispatch), the thread gets "Couldn't take this in, please post it again"
//      and #web-pm (ALERT_CHANNEL) gets an alert.
//   9. #1164 (ADR-0019 decision 3): the dispatch carries the request as Slack signed it
//      (`signed`: the raw body and the two headers), and the dispatcher's `slack` job checks
//      the signature again before acting (.github/agents/slack-signed.ts), so a stolen
//      chesamel-slack key or a changed Worker can't fake a message or a press.
//  10. #1179: each signed request is logged to Workers Logs by its ids only (pressLog()),
//      never its words, a file or a button's value; every other log line names no words either.
//
// #1297: a new top-level message in the Slack self-test's channel (SELF_TEST_CHANNEL)
// skips steps 6 and 7: no people list, no 👀 (isSelfTest()).
//
// #1295: Cloudflare's timer also calls scheduled() every 30 minutes, which sends kind `health`
// with chesamel-slack's token, starting the dispatcher's no-model watchdog check.

import { appJwt } from './github-app.ts';

export const SLACK_ACTOR = 'chesamel-slack[bot]';
export const EVENT_TYPE = 'site-agents';
export const PEOPLE_PATH = '.github/policy/people.json';
/** How long a handled event is remembered (the Project Manager, 7 Dec 2026). */
export const HANDLED_TTL_SECONDS = 3600;
/** Slack's own replay window for a signed request. */
export const MAX_AGE_SECONDS = 300;

export const REPLIES = {
  notListed: 'Please ask the Project Manager to add you',
  directMessage: 'Please post your request in one of the #web- channels',
  couldNotTakeIn: "Couldn't take this in, please post it again",
} as const;

export interface Kv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface Env {
  SLACK_SIGNING_SECRET: string;
  SLACK_BOT_TOKEN: string;
  CHESAMEL_SLACK_APP_ID: string;
  CHESAMEL_SLACK_PRIVATE_KEY: string;
  SLACK_EVENTS: Kv;
  /** `owner/repo`, from wrangler.toml's [vars]. */
  GITHUB_REPOSITORY: string;
  /** #web-pm's channel ID, from wrangler.toml's [vars]. */
  ALERT_CHANNEL: string;
  /** #1297: #web-selftest's channel ID, from wrangler.toml's [vars] (channels.json's `test` channel). */
  SELF_TEST_CHANNEL?: string;
}

export interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<Response>;

export interface Deps {
  fetch: Fetch;
  /** Seconds since the epoch. */
  now: () => number;
  log: (line: string) => void;
}

export interface Person {
  slack: string;
  name: string;
  kind: 'Requester' | 'Content Editor' | 'Project Manager';
}

// ---- 1. Slack's signature ----

const encoder = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Slack's v0 signature: HMAC-SHA256 of `v0:<timestamp>:<raw body>` with the
 * signing secret, as `v0=<hex>`. A timestamp more than `maxAge` seconds off
 * (5 minutes here; 30 on GitHub, #1164) is refused.
 */
export async function verifySlack(secret: string, timestamp: string | null, signature: string | null, raw: string, nowSeconds: number, maxAge = MAX_AGE_SECONDS): Promise<boolean> {
  if (!secret || !timestamp || !signature) return false;
  if (!/^\d+$/.test(timestamp) || Math.abs(nowSeconds - Number(timestamp)) > maxAge) return false;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(`v0:${timestamp}:${raw}`));
  return sameText(`v0=${hex(mac)}`, signature);
}

// ---- 4 and 5. What one event or click asks for ----

export interface SlackEvent {
  type?: string;
  subtype?: string;
  bot_id?: string;
  user?: string;
  text?: string;
  channel?: string;
  channel_type?: string;
  ts?: string;
  thread_ts?: string;
  files?: { id?: string }[];
  /** #968: `message_changed`'s message after and before, and `message_deleted`'s. */
  message?: SlackEvent & { edited?: { user?: string; ts?: string } };
  previous_message?: SlackEvent;
  deleted_ts?: string;
}

export interface BlockActions {
  type?: string;
  trigger_id?: string;
  user?: { id?: string };
  channel?: { id?: string };
  container?: { channel_id?: string; message_ts?: string; thread_ts?: string };
  message?: { ts?: string; thread_ts?: string; text?: string };
  actions?: { action_id?: string; value?: string }[];
}

export interface Take {
  do: 'take';
  channel: string;
  /** The request's thread: the message's own `ts` for a new request. */
  thread: string;
  /** The message itself, for the 👀. */
  ts: string;
  user: string;
  text: string;
  files: string[];
  /** A reply in a request's thread (Q25), or a button click: no 👀, no "Received". */
  reply: boolean;
  action?: { id: string; value: string };
  /** #968: the Requester edited or deleted this top-level message; `text` is then empty. */
  change?: 'edited' | 'deleted';
}

export type Step = { do: 'ignore'; why: string } | { do: 'direct'; channel: string; thread: string | null } | Take;

/** Subtypes that are still a person's own new message (a file posted with it). */
const PERSON_SUBTYPES = new Set([undefined, 'file_share']);

export function classifyEvent(e: SlackEvent | undefined): Step {
  if (!e || e.type !== 'message') return { do: 'ignore', why: `not a message (${e?.type ?? 'no event'})` };
  if (e.bot_id || e.subtype === 'bot_message') return { do: 'ignore', why: "a bot's message (the bot's own included)" };
  if (e.subtype === 'message_changed' || e.subtype === 'message_deleted') return classifyChange(e);
  if (!PERSON_SUBTYPES.has(e.subtype)) return { do: 'ignore', why: `subtype ${e.subtype}` };
  if (!e.user || !e.channel || !e.ts) return { do: 'ignore', why: 'no user, channel or ts' };
  if (e.channel_type === 'im') return { do: 'direct', channel: e.channel, thread: e.thread_ts ?? null };
  const reply = !!e.thread_ts && e.thread_ts !== e.ts;
  return {
    do: 'take',
    channel: e.channel,
    thread: reply ? e.thread_ts! : e.ts,
    ts: e.ts,
    user: e.user,
    text: e.text ?? '',
    files: (e.files ?? []).map((f) => f.id ?? '').filter(Boolean),
    reply,
  };
}

/**
 * #968 (ADR-0016 decision 40): an edit or a deletion. Only a person's own
 * top-level message counts (a request is one); its words are never passed on.
 * Slack sends `message_deleted`, or, for a message with thread replies,
 * `message_changed` whose message is a `tombstone`. A `message_changed` with
 * the same text (a link preview added, a reply counted) is no edit.
 */
function classifyChange(e: SlackEvent): Step {
  const before = e.previous_message;
  const after = e.message;
  const deleted = e.subtype === 'message_deleted' || after?.subtype === 'tombstone';
  const m = deleted ? before : after;
  if (!m || !e.channel) return { do: 'ignore', why: 'a change with no message' };
  if (m.bot_id || before?.bot_id || m.subtype === 'bot_message') return { do: 'ignore', why: "a bot's message changed" };
  if (e.channel_type === 'im') return { do: 'ignore', why: 'a direct message changed' };
  const ts = deleted ? (e.deleted_ts ?? m.ts) : m.ts;
  if (!m.user || !ts) return { do: 'ignore', why: 'a change with no user or ts' };
  if (m.thread_ts && m.thread_ts !== ts) return { do: 'ignore', why: 'a thread reply changed' };
  if (!deleted && (!after?.edited || after.text === before?.text)) return { do: 'ignore', why: 'a change that is not an edit' };
  return { do: 'take', channel: e.channel, thread: ts, ts, user: m.user, text: '', files: [], reply: false, change: deleted ? 'deleted' : 'edited' };
}

/** A button click: always a reply in its message's thread. */
export function classifyAction(p: BlockActions | undefined): Step {
  if (!p || p.type !== 'block_actions') return { do: 'ignore', why: `not a button click (${p?.type ?? 'no payload'})` };
  const action = p.actions?.[0];
  const channel = p.channel?.id ?? p.container?.channel_id;
  const ts = p.message?.ts ?? p.container?.message_ts;
  const user = p.user?.id;
  if (!action?.action_id || !channel || !ts || !user) return { do: 'ignore', why: 'no action, channel, message or user' };
  return {
    do: 'take',
    channel,
    thread: p.message?.thread_ts ?? p.container?.thread_ts ?? ts,
    ts,
    user,
    text: p.message?.text ?? '',
    files: [],
    reply: true,
    action: { id: action.action_id, value: action.value ?? '' },
  };
}

/**
 * #1164 (ADR-0019 decision 3): the request exactly as Slack signed it, so the
 * dispatcher's `slack` job checks the signature again (.github/agents/slack-signed.ts).
 */
export interface Signed {
  /** The raw body, byte for byte. */
  body: string;
  /** `X-Slack-Request-Timestamp`. */
  timestamp: string;
  /** `X-Slack-Signature`. */
  signature: string;
}

/**
 * The `repository_dispatch` body; .github/agents/slack-rules.ts checks the
 * same shape. `signed` (#1164) is left out only to build the payload the
 * dispatcher compares against its own reading of the signed request.
 */
export function dispatchBody(t: Take, signed?: Signed) {
  return {
    event_type: EVENT_TYPE,
    client_payload: {
      kind: 'slack',
      ticket: null,
      actor: SLACK_ACTOR,
      message: t.text,
      slack: {
        channel: t.channel,
        thread: t.thread,
        user: t.user,
        files: t.files,
        reply: t.reply,
        ...(t.action ? { action: t.action } : {}),
        ...(t.change ? { change: t.change } : {}),
      },
      ...(signed ? { signed } : {}),
    },
  };
}

/** What one signed body asks for: read the same way here and on GitHub (#1164). */
export type Reading =
  | { do: 'bad' }
  | { do: 'challenge'; challenge: string }
  | { do: 'other' }
  /** `key`: the event's `event_id`, or a button click's `trigger_id`. */
  | { do: 'step'; key: string | undefined; keyKind: 'event' | 'trigger'; step: Step };

/** A signed body: a button click when `form` (`payload=<JSON>`), else an Events API callback. */
export function readBody(raw: string, form: boolean): Reading {
  if (form) {
    let payload: BlockActions | undefined;
    try {
      payload = JSON.parse(new URLSearchParams(raw).get('payload') ?? 'null') ?? undefined;
    } catch {
      return { do: 'bad' };
    }
    return { do: 'step', key: payload?.trigger_id, keyKind: 'trigger', step: classifyAction(payload) };
  }
  let body: { type?: string; challenge?: string; event_id?: string; event?: SlackEvent };
  try {
    body = JSON.parse(raw);
  } catch {
    return { do: 'bad' };
  }
  // Slack's check of the URL, when #864 sets it.
  if (body?.type === 'url_verification') return { do: 'challenge', challenge: body.challenge ?? '' };
  if (body?.type !== 'event_callback') return { do: 'other' };
  return { do: 'step', key: body.event_id, keyKind: 'event', step: classifyEvent(body.event) };
}

/**
 * #1179 (finding M13 of #1134): the one Workers Logs line for what Slack sent,
 * ids only: the event or trigger id, the Slack user, channel, thread, message
 * and a button's action id. Never the words, a file or a button's value.
 */
export function pressLog(keyKind: 'event' | 'trigger', key: string | undefined, step: Step): string {
  const id = key ?? 'no-id';
  if (step.do === 'ignore') return `ignored ${id}: ${step.why}`;
  if (step.do === 'direct') return `direct ${JSON.stringify({ [keyKind]: id, channel: step.channel })}`;
  const ids = { [keyKind]: id, user: step.user, channel: step.channel, thread: step.thread, ts: step.ts };
  if (step.action) return `press ${JSON.stringify({ ...ids, action: step.action.id })}`;
  return `message ${JSON.stringify({ ...ids, ...(step.change ? { change: step.change } : {}) })}`;
}

// ---- 6. The people list ----

const KINDS = new Set(['Requester', 'Content Editor', 'Project Manager']);

/** people.json's `people`, each checked; anything malformed throws. */
export function parsePeople(text: string): Person[] {
  const data = JSON.parse(text) as { people?: unknown };
  if (!Array.isArray(data.people)) throw new Error('people.json has no people list');
  return data.people.map((p, i) => {
    const q = p as Partial<Person>;
    if (typeof q.slack !== 'string' || !/^[UW][A-Z0-9]{2,}$/.test(q.slack)) throw new Error(`people.json entry ${i + 1}: bad Slack member ID`);
    if (typeof q.name !== 'string' || !q.name.trim()) throw new Error(`people.json entry ${i + 1}: no first name`);
    if (typeof q.kind !== 'string' || !KINDS.has(q.kind)) throw new Error(`people.json entry ${i + 1}: bad kind`);
    return { slack: q.slack, name: q.name, kind: q.kind as Person['kind'] };
  });
}

// ---- Calls out ----

const GITHUB = 'https://api.github.com';

function githubHeaders(auth: string): Record<string, string> {
  return {
    accept: 'application/vnd.github+json',
    authorization: auth,
    'user-agent': 'chesamel-slack-relay',
    'x-github-api-version': '2022-11-28',
  };
}

async function github(deps: Deps, path: string, auth: string, init: { method?: string; body?: unknown; accept?: string } = {}): Promise<Response> {
  const headers = githubHeaders(auth);
  if (init.accept) headers.accept = init.accept;
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const res = await deps.fetch(`${GITHUB}${path}`, { method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
  if (!res.ok) throw new Error(`GitHub ${init.method ?? 'GET'} ${path}: HTTP ${res.status}`);
  return res;
}

/** chesamel-slack's installation token for the repo. */
export async function installationToken(env: Env, deps: Deps): Promise<string> {
  const jwt = await appJwt(env.CHESAMEL_SLACK_APP_ID, env.CHESAMEL_SLACK_PRIVATE_KEY, deps.now());
  const installation = (await (await github(deps, `/repos/${env.GITHUB_REPOSITORY}/installation`, `Bearer ${jwt}`)).json()) as { id: number };
  const token = (await (await github(deps, `/app/installations/${installation.id}/access_tokens`, `Bearer ${jwt}`, { method: 'POST', body: {} })).json()) as { token: string };
  return token.token;
}

export async function readPeople(env: Env, deps: Deps, token: string): Promise<Person[]> {
  const res = await github(deps, `/repos/${env.GITHUB_REPOSITORY}/contents/${PEOPLE_PATH}?ref=main`, `Bearer ${token}`, { accept: 'application/vnd.github.raw+json' });
  return parsePeople(await res.text());
}

async function slack(env: Env, deps: Deps, method: string, body: Record<string, unknown>): Promise<void> {
  const res = await deps.fetch(`https://slack.com/api/${method}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.SLACK_BOT_TOKEN}`, 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!data.ok) throw new Error(`Slack ${method}: ${data.error ?? `HTTP ${res.status}`}`);
}

const post = (env: Env, deps: Deps, channel: string, text: string, thread: string | null) =>
  slack(env, deps, 'chat.postMessage', { channel, text, unfurl_links: false, unfurl_media: false, ...(thread ? { thread_ts: thread } : {}) });

/** Never lets one failed Slack call stop the rest. */
async function quietly(deps: Deps, what: string, call: () => Promise<unknown>) {
  try {
    await call();
  } catch (err) {
    deps.log(`${what} failed: ${(err as Error).message}`);
  }
}

// ---- 3. Handled once ----

/** True the first time this key is seen within the hour; false for a resend. */
export async function firstTime(kv: Kv, key: string | undefined): Promise<boolean> {
  if (!key) return true;
  const k = `handled:${key}`;
  if ((await kv.get(k)) !== null) return false;
  await kv.put(k, '1', { expirationTtl: HANDLED_TTL_SECONDS });
  return true;
}

// ---- The work after Slack has its answer ----

/**
 * #1297 (the Project Manager's option (a)): a new top-level message in the
 * Slack self-test's channel skips the people list and the 👀. Its signature
 * is still checked here and again on GitHub, where the `slack` job only gives
 * it one fixed reply (.github/agents/slack-self-test.ts). A reply, a press, an
 * edit or a deletion there is checked as anywhere else.
 */
export const isSelfTest = (step: Take, env: Env) => !!env.SELF_TEST_CHANNEL && step.channel === env.SELF_TEST_CHANNEL && !step.reply && !step.change && !step.action;

export async function relay(step: Step, env: Env, deps: Deps, signed?: Signed): Promise<string> {
  if (step.do === 'ignore') return `ignored: ${step.why}`;
  if (step.do === 'direct') {
    await quietly(deps, 'Direct message reply', () => post(env, deps, step.channel, REPLIES.directMessage, step.thread));
    return 'direct message: pointed to the channels';
  }
  const selfTest = isSelfTest(step, env);
  let token: string;
  let people: Person[] = [];
  try {
    token = await installationToken(env, deps);
    if (!selfTest) people = await readPeople(env, deps, token);
  } catch (err) {
    return couldNotTakeIn(step, env, deps, err as Error);
  }
  if (selfTest) {
    try {
      await github(deps, `/repos/${env.GITHUB_REPOSITORY}/dispatches`, `Bearer ${token}`, { method: 'POST', body: dispatchBody(step, signed) });
    } catch (err) {
      return couldNotTakeIn(step, env, deps, err as Error);
    }
    return `dispatched: a self-test message in ${step.channel} (#1297)`;
  }
  if (!people.some((p) => p.slack === step.user)) {
    // #968: they were told when they posted; an edit or deletion gets nothing more.
    if (step.change) return `not listed: ${step.user} (a message ${step.change}, no reply)`;
    await quietly(deps, 'Not-listed reply', () => post(env, deps, step.channel, REPLIES.notListed, step.thread));
    return `not listed: ${step.user}`;
  }
  if (!step.reply && !step.change && step.channel !== env.ALERT_CHANNEL) await quietly(deps, '👀', () => slack(env, deps, 'reactions.add', { channel: step.channel, timestamp: step.ts, name: 'eyes' }));
  try {
    await github(deps, `/repos/${env.GITHUB_REPOSITORY}/dispatches`, `Bearer ${token}`, { method: 'POST', body: dispatchBody(step, signed) });
  } catch (err) {
    return couldNotTakeIn(step, env, deps, err as Error);
  }
  return `dispatched: ${step.change ? `a message ${step.change}` : step.reply ? 'a reply' : 'a new request'} in ${step.channel} thread ${step.thread}`;
}

async function couldNotTakeIn(step: Take, env: Env, deps: Deps, err: Error): Promise<string> {
  // #968: an edit or a deletion can't be "posted again"; only #web-pm hears.
  if (!step.change) await quietly(deps, 'Retry reply', () => post(env, deps, step.channel, REPLIES.couldNotTakeIn, step.thread));
  await quietly(deps, 'Alert', () =>
    post(env, deps, env.ALERT_CHANNEL, `Slack relay: couldn't reach GitHub for a message in <#${step.channel}> (thread ${step.thread}). ${err.message}`, null),
  );
  return `could not take in: ${err.message}`;
}

// ---- A burst of failed signature checks (#1170, ADR-0019 decision 10) ----

/** More than this many failed signature checks inside the window alert #web-pm. */
export const BAD_SIGNATURE_LIMIT = 5;
export const BAD_SIGNATURE_WINDOW_SECONDS = 600;
/** The failures' times (seconds), and the mark that the burst was already posted, in SLACK_EVENTS. */
export const BAD_SIGNATURE_KEY = 'security:bad-signatures';
export const BAD_SIGNATURE_ALERTED_KEY = 'security:bad-signatures-alerted';
/** At most this many times are kept, so the stored list stays small under a flood. */
const BAD_SIGNATURE_KEPT = 50;

/**
 * One more failed check at `now`: the times still inside the window plus this
 * one, and whether to post. It posts once, the first time the window holds
 * more than BAD_SIGNATURE_LIMIT, then not again while `alerted` (the mark
 * lasts one window), so a long burst posts once every 10 minutes at most.
 */
export function badSignatureStep(times: number[], now: number, alerted: boolean): { times: number[]; alert: boolean } {
  const kept = [...times.filter((t) => Number.isFinite(t) && now - t < BAD_SIGNATURE_WINDOW_SECONDS && t <= now), now].slice(-BAD_SIGNATURE_KEPT);
  return { times: kept, alert: kept.length > BAD_SIGNATURE_LIMIT && !alerted };
}

/** The #web-pm message: a count and a link, nothing from the refused requests. */
export function badSignatureMessage(count: number, repo: string): string {
  return `Security: the Slack relay refused ${count} requests with a bad Slack signature in the last 10 minutes, and passed none of them on. If you don't expect this, see <https://github.com/${repo}/blob/main/docs/agents/incident.md|the incident runbook>.`;
}

/** Counts a failed check in KV and posts the burst once. Never throws: a KV or Slack error is logged. */
export async function noteBadSignature(env: Env, deps: Deps): Promise<string> {
  try {
    const now = deps.now();
    let times: number[] = [];
    try {
      const stored = JSON.parse((await env.SLACK_EVENTS.get(BAD_SIGNATURE_KEY)) ?? '[]');
      if (Array.isArray(stored)) times = stored.map(Number);
    } catch {
      times = [];
    }
    const alerted = (await env.SLACK_EVENTS.get(BAD_SIGNATURE_ALERTED_KEY)) !== null;
    const step = badSignatureStep(times, now, alerted);
    await env.SLACK_EVENTS.put(BAD_SIGNATURE_KEY, JSON.stringify(step.times), { expirationTtl: BAD_SIGNATURE_WINDOW_SECONDS });
    if (!step.alert) return `bad signature: ${step.times.length} in the last 10 minutes`;
    await env.SLACK_EVENTS.put(BAD_SIGNATURE_ALERTED_KEY, String(now), { expirationTtl: BAD_SIGNATURE_WINDOW_SECONDS });
    await post(env, deps, env.ALERT_CHANNEL, badSignatureMessage(step.times.length, env.GITHUB_REPOSITORY), null);
    return `bad signature: ${step.times.length} in the last 10 minutes, posted in #web-pm`;
  } catch (err) {
    return `bad signature count failed: ${(err as Error).message}`;
  }
}

// ---- The watchdog's timer (#1295, ADR-0020) ----

/** The Cloudflare cron trigger in wrangler.toml's [triggers]: every 30 minutes. */
export const HEALTH_CRON = '*/30 * * * *';
/** The kind the dispatcher's `health` job runs on (.github/agents/health-rules.ts HEALTH_KIND). */
export const HEALTH_KIND = 'health';

/** The `repository_dispatch` body the timer sends: no Slack words, nothing the health job reads but its kind. */
export function healthBody() {
  return { event_type: EVENT_TYPE, client_payload: { kind: HEALTH_KIND, ticket: null, actor: SLACK_ACTOR, message: 'watchdog' } };
}

/**
 * #1295: Cloudflare's timer (never GitHub's `schedule`, which drops most runs,
 * #265) starts the dispatcher's no-model health check with chesamel-slack's
 * token, as the relay sends its messages. A failure is logged, never thrown:
 * the next tick tries again.
 */
export async function sendHealth(env: Env, deps: Deps): Promise<string> {
  try {
    const token = await installationToken(env, deps);
    await github(deps, `/repos/${env.GITHUB_REPOSITORY}/dispatches`, `Bearer ${token}`, { method: 'POST', body: healthBody() });
    return 'health: dispatched';
  } catch (err) {
    return `health: dispatch failed: ${(err as Error).message}`;
  }
}

/** The Worker's `scheduled` handler: one health dispatch per tick, after Cloudflare's answer. */
export function scheduled(_controller: { cron: string; scheduledTime: number }, env: Env, ctx: Ctx, deps: Deps): void {
  ctx.waitUntil(sendHealth(env, deps).then(deps.log));
}

// ---- The Worker's fetch handler ----

const ok = (body = '', type = 'text/plain') => new Response(body, { status: 200, headers: { 'content-type': type } });

export async function handle(request: Request, env: Env, ctx: Ctx, deps: Deps): Promise<Response> {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const raw = await request.text();
  const timestamp = request.headers.get('x-slack-request-timestamp');
  const signature = request.headers.get('x-slack-signature');
  if (!(await verifySlack(env.SLACK_SIGNING_SECRET, timestamp, signature, raw, deps.now()))) {
    // #1170: counted, and a burst is posted in #web-pm once.
    ctx.waitUntil(noteBadSignature(env, deps).then(deps.log));
    return new Response('Bad signature', { status: 401 });
  }
  // #1164: passed on as signed, so GitHub checks the signature again.
  const signed: Signed = { body: raw, timestamp: timestamp!, signature: signature! };

  // A button click comes form-encoded (`payload=<JSON>`).
  const reading = readBody(raw, (request.headers.get('content-type') ?? '').includes('application/x-www-form-urlencoded'));
  if (reading.do === 'bad') return new Response('Bad payload', { status: 400 });
  if (reading.do === 'challenge') return ok(JSON.stringify({ challenge: reading.challenge }), 'application/json');
  if (reading.do === 'other') return ok();
  const { key, keyKind, step } = reading;
  // #1179: Workers Logs (wrangler.toml [observability]) keep this line, ids only.
  deps.log(pressLog(keyKind, key, step));

  ctx.waitUntil(
    (async () => {
      try {
        let first = true;
        try {
          first = await firstTime(env.SLACK_EVENTS, key);
        } catch (err) {
          // KV itself failing never drops a request: it goes on, unremembered.
          deps.log(`handled-events store failed, carrying on: ${(err as Error).message}`);
        }
        if (!first) return deps.log(`skipped: ${key} already handled`);
        deps.log(await relay(step, env, deps, signed));
      } catch (err) {
        deps.log(`failed: ${(err as Error).message}`);
      }
    })(),
  );
  return ok();
}
