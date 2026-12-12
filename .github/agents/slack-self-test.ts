// The Slack self-test (#1297, the #1235 grill's decision 10): after every
// merge that touches the Slack path, a plain job (slack-self-test.yml, no
// model) proves that a signed message still reaches GitHub and gets a reply,
// because Approve and Undo live in Slack. The rules are here, with no network;
// slack-self-test-run.ts runs them. Tests in tests/site-agents-slack-self-test.spec.ts.
//
//   1. GitHub starts the job on a push to main touching SELF_TEST_PATHS (its
//      `paths:` filter, kept equal to the list by the spec).
//   2. A merge that changed worker/** waits for worker-deploy.yml's run on the
//      same commit to finish (at most DEPLOY_WAIT_MS).
//   3. The job posts one top-level message in the test channel (channels.json's
//      one `kind: "test"` channel, #web-selftest, never a Request Channel),
//      then signs an Events API callback for that message with
//      SLACK_SIGNING_SECRET, from SELF_TEST_USER, and sends it to the Worker
//      (the repository variable SLACK_RELAY_URL).
//   4. The Worker skips the people list and the 👀 for a new message in the
//      test channel (worker/src/relay.ts, SELF_TEST_CHANNEL in wrangler.toml),
//      and dispatches it as usual. The dispatcher's `slack` job checks the
//      signature and the replay as for any message, then routes the test
//      channel first (receiveRoute) to answerSelfTest, whose only tool is a
//      Slack post: one fixed reply, SELF_TEST_REPLY, in the thread. It opens
//      no issue, writes no record and dispatches nothing.
//   5. The job passes when it sees that reply within REPLY_WAIT_MS (10
//      minutes); otherwise it posts one message in #web-pm naming the merge
//      and fails.

import { createHmac } from 'node:crypto';
import { slackStep, type Channel } from './slack-intake.ts';
import { isPmChannel, pmChannelOf } from './slack-pm.ts';
import { slackSafe } from './slack-summary.ts';
import type { SlackPayload } from './slack-rules.ts';

/** The merges that start it (the ticket's Settled decisions), as GitHub `paths:` globs. */
export const SELF_TEST_PATHS = ['worker/**', '.github/agents/slack*', '.github/policy/channels.json', '.github/policy/people.json', '.github/workflows/dispatcher.yml'] as const;

/** channels.json's kind for the one test channel. */
export const TEST_KIND = 'test';

/** The sender of the test event: no real member, and never in people.json. */
export const SELF_TEST_USER = 'USELFTEST1';
/** The test event's words. */
export const SELF_TEST_TEXT = 'Slack self-test (#1297): no request, nothing starts.';
/** The `slack` job's one fixed reply to it. */
export const SELF_TEST_REPLY = 'Self-test received: Slack reached GitHub and GitHub answered (#1297).';

/** How long the reply may take once the event is sent (the ticket: 10 minutes). */
export const REPLY_WAIT_MS = 10 * 60_000;
/** How often the thread is read meanwhile. */
export const REPLY_POLL_MS = 20_000;
/** How long a Worker deploy is waited for (worker-deploy.yml's own cap is 15 minutes). */
export const DEPLOY_WAIT_MS = 20 * 60_000;
export const DEPLOY_POLL_MS = 30_000;
/** After a deploy finishes, a moment for Cloudflare to serve the new Worker. */
export const DEPLOY_SETTLE_MS = 30_000;

// ---- Which merges ----

/** GitHub's glob for these patterns: `**` crosses folders, `*` doesn't. */
function matches(pattern: string, file: string): boolean {
  const re = pattern
    .split('**')
    .map((part) => part.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*'))
    .join('.*');
  return new RegExp(`^${re}$`).test(file);
}

/** Whether a merge changing these files touches the Slack path. */
export const needsSelfTest = (files: string[]) => files.some((f) => SELF_TEST_PATHS.some((p) => matches(p, f)));

/** Whether it changed the Worker, so worker-deploy.yml deploys it first. */
export const touchesWorker = (files: string[]) => files.some((f) => matches('worker/**', f));

interface PushEvent {
  before?: string;
  after?: string;
  head_commit?: { id?: string; message?: string } | null;
  commits?: { added?: string[]; modified?: string[]; removed?: string[] }[];
}

/** Every file the push event's own lists name: the last resort, since GitHub sent #1348's merge with none (#1357). */
export function changedFiles(event: PushEvent): string[] {
  const out = new Set<string>();
  for (const c of event.commits ?? []) for (const f of [...(c.added ?? []), ...(c.modified ?? []), ...(c.removed ?? [])]) out.add(f);
  return [...out];
}

/** Runs git with these arguments in the checkout and returns its stdout; throws when git fails. */
export type Git = (args: string[]) => string;

const isSha = (s: string | undefined): s is string => !!s && /^[0-9a-f]{40}$/.test(s) && !/^0+$/.test(s);
const lines = (out: string) => [...new Set(out.split('\n').map((l) => l.trim()).filter(Boolean))];

/**
 * The files the push changed (#1357), read with git as security-events-run.ts
 * reads them: `git diff <before> <after>`, else the commit against its first
 * parent, else the event's own lists. slack-self-test.yml checks out every
 * commit's tree (fetch-depth: 0, blob:none); on a shallow checkout both git
 * reads come back empty, which is how #1348's merge counted 0 files.
 */
export function mergeFiles(event: PushEvent, git: Git): string[] {
  const after = event.after ?? event.head_commit?.id;
  if (isSha(after)) {
    if (isSha(event.before))
      try {
        return lines(git(['diff', '--no-renames', '--name-only', event.before, after]));
      } catch {
        // `before` isn't in the checkout: try the commit on its own.
      }
    try {
      const files = lines(git(['diff-tree', '--no-commit-id', '--no-renames', '--name-only', '-r', '-m', '--first-parent', after]));
      if (files.length) return files;
    } catch {
      // Not in the checkout either: the event's lists.
    }
  }
  return changedFiles(event);
}

export interface Merge {
  sha: string;
  /** The merge commit's first line, which names its pull request. */
  title: string;
}

export function mergeOf(event: PushEvent): Merge {
  return { sha: event.head_commit?.id ?? event.after ?? '', title: (event.head_commit?.message ?? '').split('\n')[0].trim() };
}

// ---- The test channel ----

export const testChannelOf = (channels: Channel[]) => channels.find((c) => c.kind === TEST_KIND) ?? null;
export const isTestChannel = (channels: Channel[], id: string) => testChannelOf(channels)?.id === id;

// ---- The test event ----

/** Slack's v0 signature, as the Worker and the `slack` job check it. */
export const signSlack = (secret: string, timestamp: string, raw: string) => `v0=${createHmac('sha256', secret).update(`v0:${timestamp}:${raw}`).digest('hex')}`;

/** An Events API callback for the test message `ts` in the test channel, from SELF_TEST_USER. */
export function selfTestEvent(o: { channel: string; ts: string; eventId: string }): string {
  return JSON.stringify({
    type: 'event_callback',
    event_id: o.eventId,
    event: { type: 'message', channel: o.channel, channel_type: 'group', user: SELF_TEST_USER, text: SELF_TEST_TEXT, ts: o.ts },
  });
}

// ---- The `slack` job ----

export type Route = 'self-test' | 'web-pm' | 'changed' | 'intake' | 'received' | 'record';

/**
 * What slack-receive.ts does with a message: the test channel before anything
 * else (#1297), then #web-pm (#865), then an edit or deletion (#968), then
 * slackStep() (#920).
 */
export function receiveRoute(p: SlackPayload, channels: Channel[]): Route {
  if (isTestChannel(channels, p.slack.channel)) return 'self-test';
  if (isPmChannel(channels, p.slack.channel)) return 'web-pm';
  if (p.slack.change) return 'changed';
  return slackStep(p, channels);
}

type Post = (m: { channel: string; thread: string; text: string }) => Promise<string>;

/**
 * The `slack` job's whole answer to a message in the test channel: one fixed
 * reply in a new message's thread, nothing for a reply, a press, an edit or a
 * deletion. Its only tool is `post`, so it opens no issue, writes no record
 * and starts nothing.
 */
export async function answerSelfTest(p: SlackPayload, post: Post): Promise<string> {
  if (p.slack.reply || p.slack.action || p.slack.change) return 'self-test channel: recorded only (not a new message)';
  await post({ channel: p.slack.channel, thread: p.slack.thread, text: SELF_TEST_REPLY });
  return 'self-test channel: gave the one fixed reply, nothing else (#1297)';
}

// ---- The run ----

export interface SlackReply {
  ts?: string;
  bot_id?: string;
  text?: string;
}

/** The fixed reply, from a bot, in the test message's thread (the message itself never counts). */
export const replySeen = (messages: SlackReply[], ts: string) => messages.some((m) => m.ts !== ts && !!m.bot_id && m.text === SELF_TEST_REPLY);

/** The #web-pm message: the merge, why, and the run. The title is escaped, so it can't ping or link. */
export function failureText(o: { merge: Merge; repo: string; runUrl: string; why: string }): string {
  const short = o.merge.sha.slice(0, 7);
  const title = o.merge.title ? ` "${slackSafe(o.merge.title)}"` : '';
  return `Slack self-test failed after the merge of${title} (<https://github.com/${o.repo}/commit/${o.merge.sha}|${short}>): ${o.why}. A signed test message didn't come back as a reply, so Approve and Undo in Slack may not work until this is fixed. Run: ${o.runUrl}`;
}

export interface SelfTestInput {
  /** The repository variable SLACK_RELAY_URL. */
  relayUrl: string;
  secret: string;
  channels: Channel[];
  merge: Merge;
  repo: string;
  runUrl: string;
  /** Unique per run attempt, so the Worker's and GitHub's once-only checks pass it. */
  eventId: string;
  waitForDeploy: boolean;
}

export interface SelfTestDeps {
  /** Milliseconds. */
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  log: (line: string) => void;
  /** chat.postMessage with SLACK_BOT_TOKEN; returns the message's ts. */
  post: (m: { channel: string; text: string; thread?: string }) => Promise<string>;
  /** conversations.replies of `ts` in `channel`. */
  replies: (channel: string, ts: string) => Promise<SlackReply[]>;
  /** POSTs `raw` to the relay; returns the HTTP status. */
  send: (url: string, raw: string, headers: Record<string, string>) => Promise<number>;
  /** worker-deploy.yml's run on this commit: none yet, still going, or its conclusion. */
  deployState: () => Promise<'running' | 'success' | 'failure' | null>;
}

export type SelfTestResult = { ok: true; why: string } | { ok: false; why: string; told: boolean };

export async function runSelfTest(input: SelfTestInput, deps: SelfTestDeps): Promise<SelfTestResult> {
  const fail = async (why: string): Promise<SelfTestResult> => {
    deps.log(`Failed: ${why}`);
    const pm = pmChannelOf(input.channels);
    try {
      if (!pm) throw new Error('channels.json has no project-manager channel (#web-pm)');
      await deps.post({ channel: pm.id, text: failureText({ merge: input.merge, repo: input.repo, runUrl: input.runUrl, why }) });
      deps.log('Told #web-pm once');
      return { ok: false, why, told: true };
    } catch (e) {
      deps.log(`::error::couldn't tell #web-pm: ${(e as Error).message}`);
      return { ok: false, why, told: false };
    }
  };

  const channel = testChannelOf(input.channels);
  if (!channel) return fail('channels.json has no test channel');
  if (!input.relayUrl) return fail("the repository variable SLACK_RELAY_URL isn't set");
  if (!input.secret) return fail("SLACK_SIGNING_SECRET isn't set in the agents environment");

  if (input.waitForDeploy) await waitForDeploy(deps);

  let ts: string;
  try {
    ts = await deps.post({ channel: channel.id, text: `Slack self-test after ${input.merge.sha.slice(0, 7)}: a signed test message goes to the relay now, and a reply below means Slack still reaches GitHub (#1297).` });
    if (!ts) throw new Error('Slack gave no ts');
  } catch (e) {
    return fail(`couldn't post the test message in #${channel.name}: ${(e as Error).message}`);
  }

  const raw = selfTestEvent({ channel: channel.id, ts, eventId: input.eventId });
  const timestamp = String(Math.floor(deps.now() / 1000));
  const sentAt = deps.now();
  try {
    const status = await deps.send(input.relayUrl, raw, { 'content-type': 'application/json', 'x-slack-request-timestamp': timestamp, 'x-slack-signature': signSlack(input.secret, timestamp, raw) });
    if (status !== 200) return fail(`the relay answered HTTP ${status}`);
  } catch (e) {
    return fail(`couldn't reach the relay: ${(e as Error).message}`);
  }
  deps.log(`Sent the signed test event ${input.eventId} for ${ts}; waiting up to ${REPLY_WAIT_MS / 60_000} minutes for the reply`);

  while (deps.now() - sentAt < REPLY_WAIT_MS) {
    await deps.sleep(Math.min(REPLY_POLL_MS, REPLY_WAIT_MS - (deps.now() - sentAt)));
    try {
      if (replySeen(await deps.replies(channel.id, ts), ts)) {
        const seconds = Math.round((deps.now() - sentAt) / 1000);
        deps.log(`Passed: the reply came in about ${seconds} seconds`);
        return { ok: true, why: `the reply came in about ${seconds} seconds` };
      }
    } catch (e) {
      deps.log(`::warning::couldn't read the thread, trying again: ${(e as Error).message}`);
    }
  }
  return fail(`no reply in ${REPLY_WAIT_MS / 60_000} minutes`);
}

/** Waits for worker-deploy.yml's run on this commit, at most DEPLOY_WAIT_MS; never fails the test by itself. */
async function waitForDeploy(deps: SelfTestDeps) {
  const start = deps.now();
  for (;;) {
    let state: Awaited<ReturnType<SelfTestDeps['deployState']>> = null;
    try {
      state = await deps.deployState();
    } catch (e) {
      deps.log(`::warning::couldn't read the Worker deploy: ${(e as Error).message}`);
    }
    if (state === 'success' || state === 'failure') {
      deps.log(`The Worker deploy finished: ${state}${state === 'failure' ? ' (the Worker live before it is tested)' : ''}`);
      await deps.sleep(DEPLOY_SETTLE_MS);
      return;
    }
    if (deps.now() - start >= DEPLOY_WAIT_MS) {
      deps.log(`::warning::The Worker deploy ${state ? 'is still running' : 'has no run'} after ${DEPLOY_WAIT_MS / 60_000} minutes; testing the Worker live now`);
      return;
    }
    deps.log(`Waiting for the Worker deploy (${state ?? 'no run yet'})`);
    await deps.sleep(DEPLOY_POLL_MS);
  }
}
