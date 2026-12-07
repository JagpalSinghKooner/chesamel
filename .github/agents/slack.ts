// Posting to Slack (#863, ADR-0016 decision 5): the one way a workflow posts
// a message, or a reply in a thread, with the Slack bot token kept in the
// `agents` environment (`SLACK_BOT_TOKEN`). Every later Slack ticket uses it.
//
// As a module: `postToSlack({ channel, text, thread }, token)`.
// As a script, from a job in the `agents` environment:
//
//   SLACK_BOT_TOKEN=… SLACK_CHANNEL=C… SLACK_THREAD=1733600000.000100 SLACK_TEXT='Received' node .github/agents/slack.ts
//
// SLACK_THREAD is optional: without it the message starts a new thread.
// Slack answers HTTP 200 with `ok: false` on most errors, so `ok` is what
// counts; a 429 waits for its `retry-after` (at most 60 seconds) and tries
// once more.

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SLACK_API = 'https://slack.com/api';

export interface SlackMessage {
  channel: string;
  text: string;
  /** The thread's `ts`: set, the message is a reply in that thread. */
  thread?: string | null;
}

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}>;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Calls one Slack Web API method with a JSON body; throws unless Slack says `ok`. */
export async function slackApi<T = Record<string, unknown>>(
  method: string,
  body: Record<string, unknown>,
  token: string,
  fetchImpl: Fetch = fetch as unknown as Fetch,
  sleep: (ms: number) => Promise<unknown> = wait,
): Promise<T> {
  if (!token) throw new Error('No Slack bot token (SLACK_BOT_TOKEN)');
  for (let attempt = 1; ; attempt++) {
    const res = await fetchImpl(`${SLACK_API}/${method}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
    });
    if (res.status === 429 && attempt === 1) {
      const seconds = Math.min(Number(res.headers.get('retry-after')) || 1, 60);
      await sleep(seconds * 1000);
      continue;
    }
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (res.status !== 200 || !data.ok) throw new Error(`Slack ${method} failed: ${data.error ?? `HTTP ${res.status}`}`);
    return data as T;
  }
}

/** Posts a message, or a reply in `thread`. Returns the new message's `ts`. */
export async function postToSlack(message: SlackMessage, token: string, fetchImpl?: Fetch, sleep?: (ms: number) => Promise<unknown>): Promise<string> {
  const body: Record<string, unknown> = { channel: message.channel, text: message.text, unfurl_links: false, unfurl_media: false };
  if (message.thread) body.thread_ts = message.thread;
  const data = await slackApi<{ ts?: string }>('chat.postMessage', body, token, fetchImpl, sleep);
  return data.ts ?? '';
}

const isMain = (() => {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  const { SLACK_BOT_TOKEN = '', SLACK_CHANNEL = '', SLACK_THREAD = '', SLACK_TEXT = '' } = process.env;
  if (!SLACK_CHANNEL || !SLACK_TEXT) throw new Error('SLACK_CHANNEL and SLACK_TEXT are needed');
  const ts = await postToSlack({ channel: SLACK_CHANNEL, text: SLACK_TEXT, thread: SLACK_THREAD || null }, SLACK_BOT_TOKEN);
  console.log(`Posted to ${SLACK_CHANNEL}${SLACK_THREAD ? ` in thread ${SLACK_THREAD}` : ''}: ${ts}`);
}
