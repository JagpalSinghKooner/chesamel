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
  /** #921: Block Kit blocks (the Request Summary's buttons); `text` is then the notification's fallback. */
  blocks?: unknown[];
  /** #865: Slack message metadata (`event_type`, `event_payload`), read back from the thread later (slack-pm.ts). */
  metadata?: { event_type: string; event_payload: Record<string, unknown> };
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
  if (message.blocks) body.blocks = message.blocks;
  if (message.metadata) body.metadata = message.metadata;
  const data = await slackApi<{ ts?: string }>('chat.postMessage', body, token, fetchImpl, sleep);
  return data.ts ?? '';
}

/**
 * #950 (decision 15): a note only `user` sees, in the thread (chat.postEphemeral),
 * such as "only <first name> can approve this".
 */
export async function postPrivately(message: SlackMessage & { user: string }, token: string, fetchImpl?: Fetch, sleep?: (ms: number) => Promise<unknown>): Promise<void> {
  const body: Record<string, unknown> = { channel: message.channel, user: message.user, text: message.text };
  if (message.thread) body.thread_ts = message.thread;
  await slackApi('chat.postEphemeral', body, token, fetchImpl, sleep);
}

/**
 * #932: edits a message the bot posted, in place (chat.update), such as a
 * Request Summary with its buttons taken off once it is replaced, confirmed
 * or cancelled.
 */
export async function updateSlack(message: { channel: string; ts: string; text: string; blocks?: unknown[] }, token: string, fetchImpl?: Fetch, sleep?: (ms: number) => Promise<unknown>): Promise<void> {
  const body: Record<string, unknown> = { channel: message.channel, ts: message.ts, text: message.text };
  if (message.blocks) body.blocks = message.blocks;
  await slackApi('chat.update', body, token, fetchImpl, sleep);
}

/**
 * #920: the Web API methods that read their arguments as a form (files.info,
 * files.getUploadURLExternal, files.completeUploadExternal, chat.getPermalink)
 * get one; throws unless Slack says `ok`.
 */
type RawFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string | Uint8Array }) => Promise<Response>;

export async function slackForm<T = Record<string, unknown>>(method: string, params: Record<string, string>, token: string, fetchImpl: RawFetch = fetch as unknown as RawFetch): Promise<T> {
  if (!token) throw new Error('No Slack bot token (SLACK_BOT_TOKEN)');
  const res = await fetchImpl(`${SLACK_API}/${method}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (res.status !== 200 || !data.ok) throw new Error(`Slack ${method} failed: ${data.error ?? `HTTP ${res.status}`}`);
  return data as T;
}

/** A message's link, for "Moved to #web-design, carry on there" (#920). */
export async function permalinkOf(channel: string, ts: string, token: string, fetchImpl?: RawFetch): Promise<string> {
  const data = await slackForm<{ permalink?: string }>('chat.getPermalink', { channel, message_ts: ts }, token, fetchImpl);
  if (!data.permalink) throw new Error('Slack chat.getPermalink gave no permalink');
  return data.permalink;
}

/**
 * #920 (ADR-0016 decision 8, "attachments included"): copies each Slack file
 * into a thread, downloading it with the bot token and uploading it again
 * (files.info, the file's private download URL, files.getUploadURLExternal,
 * the upload, files.completeUploadExternal). Each file on its own: one that
 * fails is listed with why, and the rest still copy. Needs the Slack App's
 * `files:read` and `files:write` scopes.
 */
export async function copyFiles(
  files: string[],
  to: { channel: string; thread: string },
  token: string,
  fetchImpl: RawFetch = fetch as unknown as RawFetch,
): Promise<{ copied: string[]; failed: { file: string; why: string }[] }> {
  const copied: string[] = [];
  const failed: { file: string; why: string }[] = [];
  for (const file of files) {
    try {
      const info = await slackForm<{ file?: { name?: string; title?: string; url_private_download?: string } }>('files.info', { file }, token, fetchImpl);
      const f = info.file ?? {};
      if (!f.url_private_download || !f.name) throw new Error('no download URL');
      const down = await fetchImpl(f.url_private_download, { method: 'GET', headers: { authorization: `Bearer ${token}` } });
      if (!down.ok) throw new Error(`download: HTTP ${down.status}`);
      const bytes = new Uint8Array(await down.arrayBuffer());
      const up = await slackForm<{ upload_url?: string; file_id?: string }>('files.getUploadURLExternal', { filename: f.name, length: String(bytes.length) }, token, fetchImpl);
      if (!up.upload_url || !up.file_id) throw new Error('no upload URL');
      const sent = await fetchImpl(up.upload_url, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: bytes });
      if (!sent.ok) throw new Error(`upload: HTTP ${sent.status}`);
      await slackForm('files.completeUploadExternal', { files: JSON.stringify([{ id: up.file_id, title: f.title || f.name }]), channel_id: to.channel, thread_ts: to.thread }, token, fetchImpl);
      copied.push(file);
    } catch (e) {
      failed.push({ file, why: e instanceof Error ? e.message : String(e) });
    }
  }
  return { copied, failed };
}

/** #922: one Slack file's name, size in bytes and private download URL (files.info). */
export async function fileInfo(file: string, token: string, fetchImpl?: RawFetch): Promise<{ id: string; name: string; size: number; url: string }> {
  const info = await slackForm<{ file?: { name?: string; size?: number; url_private_download?: string } }>('files.info', { file }, token, fetchImpl);
  const f = info.file ?? {};
  if (!f.name || typeof f.size !== 'number') throw new Error('files.info gave no name or size');
  return { id: file, name: f.name, size: f.size, url: f.url_private_download ?? '' };
}

/** #922: a Slack file's bytes, from its private download URL, with the bot token. */
export async function downloadFile(url: string, token: string, fetchImpl: RawFetch = fetch as unknown as RawFetch): Promise<Uint8Array> {
  if (!url) throw new Error('no download URL');
  const down = await fetchImpl(url, { method: 'GET', headers: { authorization: `Bearer ${token}` } });
  if (!down.ok) throw new Error(`download: HTTP ${down.status}`);
  return new Uint8Array(await down.arrayBuffer());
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
