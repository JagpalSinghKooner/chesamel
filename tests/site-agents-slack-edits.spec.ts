// #968 (ADR-0016 decision 40, Q34; Q42 pre-settled): edited and deleted Slack
// requests. The Worker (worker/src/relay.ts) passes an edit or a deletion of a
// top-level message on as kind `slack` with `change`; the dispatcher's `slack`
// job (slack-receive.ts) acts on it by the rules in .github/agents/slack-edits.ts.

import { test, expect } from '@playwright/test';
import { generateKeyPairSync } from 'node:crypto';
import { classifyEvent, dispatchBody, relay, type Deps, type Env, type Kv, type Take } from '../worker/src/relay.ts';
import { slackPayloadProblem, slackSummary, type SlackPayload } from '../.github/agents/slack-rules.ts';
import { SLACK_LOGIN } from '../.github/agents/apps.ts';
import { DELETED_REPLY, EDIT_ASKED_MARK, EDIT_REPLY, deleteStep, deletedWords, editStep, withoutWords } from '../.github/agents/slack-edits.ts';
import { parseRequest, requestBody, requestTitle, type Channel, type RequestRecord } from '../.github/agents/slack-intake.ts';
import { withState, type IntakeState } from '../.github/agents/slack-summary.ts';

const PM = 'U0CQALB9XJM';
const STRANGER = 'U0STRANGER1';
const CHANNEL = 'C0CQEP3738U';
const WEB_PM = 'C0CQ4R2MXMZ';
const TS = '1765100000.000100';

// ---------------------------------------------------------------- the Worker

test.describe('the Worker: edits and deletions of a request (#968)', () => {
  const base = { type: 'message', channel: CHANNEL, channel_type: 'channel', ts: '1765100100.000500' };

  test('an edit of a top-level message is taken as change: edited, with no words', () => {
    const step = classifyEvent({
      ...base,
      subtype: 'message_changed',
      message: { type: 'message', user: PM, text: 'Please fix the header', ts: TS, edited: { user: PM, ts: '1765100100.000000' } },
      previous_message: { type: 'message', user: PM, text: 'Please fix the footer', ts: TS },
    });
    expect(step).toEqual({ do: 'take', channel: CHANNEL, thread: TS, ts: TS, user: PM, text: '', files: [], reply: false, change: 'edited' });
  });

  test('a deletion, as message_deleted or as a tombstone left over a thread, is taken as change: deleted', () => {
    const deleted = classifyEvent({ ...base, subtype: 'message_deleted', deleted_ts: TS, previous_message: { type: 'message', user: PM, text: 'Please fix the footer', ts: TS } });
    const tombstone = classifyEvent({
      ...base,
      subtype: 'message_changed',
      message: { type: 'message', subtype: 'tombstone', user: 'USLACKBOT', text: 'This message was deleted.', ts: TS, thread_ts: TS },
      previous_message: { type: 'message', user: PM, text: 'Please fix the footer', ts: TS, thread_ts: TS },
    });
    const want = { do: 'take', channel: CHANNEL, thread: TS, ts: TS, user: PM, text: '', files: [], reply: false, change: 'deleted' };
    expect(deleted).toEqual(want);
    expect(tombstone).toEqual(want);
  });

  test("a thread reply's edit or deletion, a bot's, a direct message's and a change that isn't an edit are ignored", () => {
    const reply = { type: 'message', user: PM, text: 'b', ts: '1765100050.000200', thread_ts: TS, edited: { user: PM, ts: '1' } };
    for (const e of [
      { ...base, subtype: 'message_changed', message: reply, previous_message: { ...reply, text: 'a' } },
      { ...base, subtype: 'message_deleted', deleted_ts: reply.ts, previous_message: reply },
      { ...base, subtype: 'message_changed', message: { type: 'message', bot_id: 'B0BOT', user: 'U0BOTUSER', text: 'b', ts: TS, edited: { user: 'U0BOTUSER', ts: '1' } }, previous_message: { type: 'message', bot_id: 'B0BOT', text: 'a', ts: TS } },
      { ...base, subtype: 'message_deleted', deleted_ts: TS, previous_message: { type: 'message', bot_id: 'B0BOT', text: 'a', ts: TS } },
      { ...base, channel_type: 'im', subtype: 'message_changed', message: { type: 'message', user: PM, text: 'b', ts: TS, edited: { user: PM, ts: '1' } }, previous_message: { type: 'message', user: PM, text: 'a', ts: TS } },
      // A link's preview added or a reply count changed: not an edit.
      { ...base, subtype: 'message_changed', message: { type: 'message', user: PM, text: 'a', ts: TS }, previous_message: { type: 'message', user: PM, text: 'a', ts: TS } },
      { ...base, subtype: 'message_changed' },
      { ...base, subtype: 'message_deleted' },
    ]) {
      expect(classifyEvent(e).do, JSON.stringify(e)).toBe('ignore');
    }
  });

  test('the dispatch carries the change and the dispatcher accepts it; the run summary names it', () => {
    const t = classifyEvent({ ...base, subtype: 'message_deleted', deleted_ts: TS, previous_message: { type: 'message', user: PM, text: 'secret', ts: TS } }) as Take;
    const body = dispatchBody(t);
    expect(body.client_payload.slack).toEqual({ channel: CHANNEL, thread: TS, user: PM, files: [], reply: false, change: 'deleted' });
    expect(body.client_payload.message).toBe('');
    expect(slackPayloadProblem(body.client_payload, SLACK_LOGIN)).toBeNull();
    expect(slackSummary(body.client_payload as SlackPayload)).toContain('a deletion of a message');
    expect(slackPayloadProblem({ ...body.client_payload, slack: { ...body.client_payload.slack, change: 'moved' } }, SLACK_LOGIN)).toBe('bad change');
  });

  // A small Cloudflare-like world for relay().
  function world(opts: { dispatchDown?: boolean } = {}) {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const calls: { url: string; body: Record<string, unknown> | null }[] = [];
    const kv: Kv = { get: async () => null, put: async () => {} };
    const env: Env = {
      SLACK_SIGNING_SECRET: 's',
      SLACK_BOT_TOKEN: 'xoxb-test',
      CHESAMEL_SLACK_APP_ID: '123',
      CHESAMEL_SLACK_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
      SLACK_EVENTS: kv,
      GITHUB_REPOSITORY: 'JagpalSinghKooner/chesamel',
      ALERT_CHANNEL: WEB_PM,
    };
    const deps: Deps = {
      now: () => 1_765_100_000,
      log: () => {},
      fetch: async (url, init = {}) => {
        calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
        if (url.startsWith('https://slack.com/api/')) return Response.json({ ok: true });
        if (url.endsWith('/installation')) return Response.json({ id: 42 });
        if (url.endsWith('/access_tokens')) return Response.json({ token: 'ghs_test' });
        if (url.includes('people.json')) return new Response(JSON.stringify({ people: [{ slack: PM, name: 'Jagpal', kind: 'Project Manager' }] }));
        if (url.endsWith('/dispatches')) return new Response(null, { status: opts.dispatchDown ? 502 : 204 });
        return new Response('not found', { status: 404 });
      },
    };
    return { env, deps, calls, slack: (m: string) => calls.filter((c) => c.url === `https://slack.com/api/${m}`), dispatches: () => calls.filter((c) => c.url.endsWith('/dispatches')) };
  }
  const change = (user: string, kind: 'edited' | 'deleted'): Take => ({ do: 'take', channel: CHANNEL, thread: TS, ts: TS, user, text: '', files: [], reply: false, change: kind });

  test('a listed member: dispatched, with no 👀 and no reply', async () => {
    const w = world();
    await relay(change(PM, 'edited'), w.env, w.deps);
    expect(w.dispatches()).toHaveLength(1);
    expect(w.slack('reactions.add')).toEqual([]);
    expect(w.slack('chat.postMessage')).toEqual([]);
  });

  test('someone not listed: nothing at all (they were told when they posted)', async () => {
    const w = world();
    await relay(change(STRANGER, 'deleted'), w.env, w.deps);
    expect(w.dispatches()).toEqual([]);
    expect(w.slack('chat.postMessage')).toEqual([]);
  });

  test('GitHub down: only the #web-pm alert, never "please post it again" in the thread', async () => {
    const w = world({ dispatchDown: true });
    await relay(change(PM, 'deleted'), w.env, w.deps);
    const posts = w.slack('chat.postMessage').map((c) => c.body!);
    expect(posts).toHaveLength(1);
    expect(posts[0].channel).toBe(WEB_PM);
  });
});

// ---------------------------------------------------------------- the rules

const channels: Channel[] = [{ id: CHANNEL, name: 'web-content', kind: 'request', for: 'content' }];
const record: RequestRecord = { channel: CHANNEL, thread: TS, user: PM, name: 'Jagpal', files: [], first: { channel: CHANNEL, thread: TS }, words: 'Please put our secret price on the page' };
const state = (s: Partial<IntakeState>): IntakeState => ({ stage: 'summary', n: 1, items: [], ...s });

test.describe('the rules: an edited request (#968, decision 40)', () => {
  const ask = { open: true, reason: null, state: state({}), botComments: [] as string[], user: PM, requester: PM };

  test('gets one reply asking for the change as a reply, marked so it is said once', () => {
    expect(editStep(ask)).toEqual({ do: 'reply', text: EDIT_REPLY });
    expect(EDIT_REPLY).toMatch(/reply/);
    expect(editStep({ ...ask, botComments: [`${EDIT_ASKED_MARK}\nAsked.`] })).toMatchObject({ do: 'ignore' });
  });

  test('a confirmed request, and one whose work is live, are asked too', () => {
    expect(editStep({ ...ask, state: state({ stage: 'confirmed' }) }).do).toBe('reply');
    expect(editStep({ ...ask, open: false, reason: 'completed', state: state({ stage: 'confirmed' }) }).do).toBe('reply');
  });

  test('a cancelled, expired or not-a-request record, or someone else, gets nothing', () => {
    expect(editStep({ ...ask, state: state({ stage: 'cancelled' }) }).do).toBe('ignore');
    expect(editStep({ ...ask, open: false, reason: 'not_planned', state: state({ stage: 'expired' }) }).do).toBe('ignore');
    expect(editStep({ ...ask, open: false, reason: 'not_planned', state: null }).do).toBe('ignore');
    expect(editStep({ ...ask, user: STRANGER }).do).toBe('ignore');
  });
});

test.describe('the rules: a deleted request (#968, decision 40, Q42)', () => {
  const del = { open: true, reason: null, state: state({}) as IntakeState | null, words: record.words, name: 'Jagpal' };

  test('before the request is confirmed it is cancelled, with the words from the decision', () => {
    expect(deleteStep(del)).toEqual({ do: 'cancel' });
    expect(deleteStep({ ...del, state: null })).toEqual({ do: 'cancel' });
    expect(deleteStep({ ...del, state: state({ stage: 'question' }) })).toEqual({ do: 'cancel' });
    expect(DELETED_REPLY).toBe("Your message was deleted, so I've cancelled this. No work had started.");
  });

  test('once confirmed (a late change included) or live, it goes to the Project Manager', () => {
    expect(deleteStep({ ...del, state: state({ stage: 'confirmed' }) })).toEqual({ do: 'to-pm' });
    expect(deleteStep({ ...del, state: state({ stage: 'summary', late: true }) })).toEqual({ do: 'to-pm' });
    expect(deleteStep({ ...del, open: false, reason: 'completed', state: state({ stage: 'confirmed' }) })).toEqual({ do: 'to-pm' });
  });

  test('already cancelled, expired or closed as not a request: only its words are removed', () => {
    expect(deleteStep({ ...del, state: state({ stage: 'cancelled' }) })).toEqual({ do: 'scrub' });
    expect(deleteStep({ ...del, open: false, reason: 'not_planned', state: state({ stage: 'expired' }) })).toEqual({ do: 'scrub' });
    expect(deleteStep({ ...del, open: false, reason: 'not_planned', state: null })).toEqual({ do: 'scrub' });
  });

  test('a second notice of the same deletion does nothing', () => {
    expect(deleteStep({ ...del, words: deletedWords('Jagpal') }).do).toBe('ignore');
  });

  test("the words leave the issue's body and title, replaced by \"Deleted in Slack by <first name>\"; the record still reads", () => {
    const body = withState(requestBody(record, channels), state({ stage: 'summary' }));
    const out = withoutWords(body, 'Jagpal');
    expect(out).not.toBeNull();
    expect(out!.body).not.toContain('secret price');
    expect(out!.title).not.toContain('secret price');
    expect(out!.title).toBe(requestTitle({ name: 'Jagpal', words: 'Deleted in Slack by Jagpal' }));
    const back = parseRequest(out!.body)!;
    expect(back.words).toBe('Deleted in Slack by Jagpal');
    expect({ ...back, words: record.words }).toEqual(record);
    expect(out!.body).toContain('slack-intake-state');
    expect(withoutWords('no record here', 'Jagpal')).toBeNull();
  });
});
