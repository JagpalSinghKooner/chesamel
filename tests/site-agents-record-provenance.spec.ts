// #1179 (finding M13 of #1134, ADR-0019): the Slack relay logs each press
// to Workers Logs by its ids, never its words, and every record
// chesamel-records writes (#1131) names the run that wrote it and the Slack
// user and action id of the press behind it.

import { test, expect } from '@playwright/test';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { handle, pressLog, type Deps, type Env, type Kv } from '../worker/src/relay.ts';
import { approvalRecord, approvedBy } from '../.github/policy/slack-approved.ts';
import { recordedAnswers } from '../.github/policy/lessons.ts';
import { lessonAnswerComment } from '../.github/agents/slack-pm.ts';
import { changesComment, changesFeedback, changesSha } from '../.github/agents/slack-approval.ts';
import { pressOf, postRecord, recordBy, runUrl, withRecordBy } from '../.github/agents/slack-records.ts';
import type { SlackPayload } from '../.github/agents/slack-rules.ts';

const NOW = 1_765_100_000;
const SECRET = 'test-signing-secret';
const PM = 'U0CQALB9XJM';
const CHANNEL = 'C0CQEP3738U';
const SHA = 'a'.repeat(40);
const RUN = 'https://github.com/o/r/actions/runs/123/attempts/2';
const WORDS = 'Please make the footer blue';

test.describe('Workers Logs (#1179)', () => {
  test('wrangler.toml turns Workers Logs on for every request, with no invocation logs (our own id lines only)', () => {
    const toml = readFileSync('worker/wrangler.toml', 'utf8');
    expect(toml).toMatch(/\n\[observability\]\nenabled = true\nhead_sampling_rate = 1\n/);
    expect(toml).toMatch(/\n\[observability\.logs\]\nenabled = true\ninvocation_logs = false\n/);
  });

  test('the Worker entry logs through console.log, which Workers Logs keeps', () => {
    expect(readFileSync('worker/src/index.ts', 'utf8')).toContain('log: (line) => console.log(line)');
  });

  class FakeKv implements Kv {
    store = new Map<string, string>();
    async get(key: string) {
      return this.store.get(key) ?? null;
    }
    async put(key: string, value: string) {
      this.store.set(key, value);
    }
  }

  function world() {
    const logs: string[] = [];
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const env: Env = {
      SLACK_SIGNING_SECRET: SECRET,
      SLACK_BOT_TOKEN: 'xoxb-test',
      CHESAMEL_SLACK_APP_ID: '123',
      CHESAMEL_SLACK_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
      SLACK_EVENTS: new FakeKv(),
      GITHUB_REPOSITORY: 'o/r',
      ALERT_CHANNEL: 'C0CQ4R2MXMZ',
    };
    const deps: Deps = {
      now: () => NOW,
      log: (l) => logs.push(l),
      fetch: async (url) => {
        if (url.startsWith('https://slack.com/api/')) return Response.json({ ok: true });
        if (url.endsWith('/installation')) return Response.json({ id: 42 });
        if (url.endsWith('/access_tokens')) return Response.json({ token: 'ghs_test' });
        if (url.includes('people.json')) return new Response(JSON.stringify({ people: [{ slack: PM, name: 'Jagpal', kind: 'Project Manager' }] }));
        if (url.endsWith('/dispatches')) return new Response(null, { status: 204 });
        return new Response('not found', { status: 404 });
      },
    };
    const pending: Promise<unknown>[] = [];
    const send = async (raw: string, type = 'application/json') => {
      const sig = `v0=${createHmac('sha256', SECRET).update(`v0:${NOW}:${raw}`).digest('hex')}`;
      const req = new Request('https://relay.example/slack', { method: 'POST', headers: { 'content-type': type, 'x-slack-request-timestamp': String(NOW), 'x-slack-signature': sig }, body: raw });
      await handle(req, env, { waitUntil: (p) => void pending.push(p) }, deps);
      await Promise.all(pending.splice(0));
    };
    return { logs, send };
  }

  test('a button press is logged with its ids: the trigger, user, channel, thread, message and action id', async () => {
    const w = world();
    const payload = {
      type: 'block_actions',
      trigger_id: 'T.trigger.9',
      user: { id: PM },
      channel: { id: CHANNEL },
      message: { ts: '1765100060.000300', thread_ts: '1765100000.000100', text: WORDS },
      actions: [{ action_id: 'preview_approve', value: `900:${SHA}` }],
    };
    await w.send(new URLSearchParams({ payload: JSON.stringify(payload) }).toString(), 'application/x-www-form-urlencoded');
    const line = w.logs.find((l) => l.startsWith('press '));
    expect(line).toBeDefined();
    expect(JSON.parse(line!.slice('press '.length))).toEqual({
      trigger: 'T.trigger.9',
      user: PM,
      channel: CHANNEL,
      thread: '1765100000.000100',
      ts: '1765100060.000300',
      action: 'preview_approve',
    });
  });

  test('a message is logged by its event id, never its words; no log line carries the words or a button value', async () => {
    const w = world();
    await w.send(JSON.stringify({ type: 'event_callback', event_id: 'Ev9', event: { type: 'message', channel: CHANNEL, channel_type: 'group', user: PM, text: WORDS, ts: '1765100000.000100' } }));
    const line = w.logs.find((l) => l.startsWith('message '));
    expect(JSON.parse(line!.slice('message '.length))).toEqual({ event: 'Ev9', user: PM, channel: CHANNEL, thread: '1765100000.000100', ts: '1765100000.000100' });
    for (const l of w.logs) expect(l).not.toContain(WORDS);
  });

  test('pressLog never carries text, a file or a button value, and a skipped step logs only why', () => {
    const take = { do: 'take' as const, channel: CHANNEL, thread: '1.1', ts: '1.2', user: PM, text: WORDS, files: ['F0FILE1'], reply: true, action: { id: 'preview_changes', value: `900:${SHA}` } };
    const line = pressLog('trigger', 'T.1', take);
    expect(line).not.toContain(WORDS);
    expect(line).not.toContain(SHA);
    expect(line).not.toContain('F0FILE1');
    expect(pressLog('event', 'Ev1', { do: 'ignore', why: 'subtype channel_join' })).toBe('ignored Ev1: subtype channel_join');
    expect(pressLog('event', 'Ev2', { ...take, action: undefined, change: 'edited' })).toBe(`message ${JSON.stringify({ event: 'Ev2', user: PM, channel: CHANNEL, thread: '1.1', ts: '1.2', change: 'edited' })}`);
  });
});

test.describe('every record names its run and its press (#1179)', () => {
  const press = { user: PM, action: 'preview_approve' };
  const approve = approvalRecord({ sha: SHA, name: 'Sam', request: 40 });

  test('the run URL comes from the job: server, repository, run id and attempt', () => {
    expect(runUrl({ GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '2' })).toBe(RUN);
    expect(() => runUrl({ GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'o/r' })).toThrow(/run/);
  });

  test("the press is the payload's Slack user and action id; a typed reply has no action", () => {
    const slack = { channel: CHANNEL, thread: '1.1', user: PM, files: [], reply: true };
    const click: SlackPayload['slack'] = { ...slack, action: { id: 'web_pm_approve', value: 'x' } };
    expect(pressOf({ slack: click })).toEqual({ user: PM, action: 'web_pm_approve' });
    expect(pressOf({ slack })).toEqual({ user: PM, action: null });
  });

  test('the record keeps its first lines and ends with the run, user and action, which recordBy reads back', () => {
    const body = withRecordBy(approve, { run: RUN, ...press });
    expect(body.startsWith(approve)).toBe(true);
    expect(body.split('\n').at(-1)).toBe(`<!-- slack-record-by: run ${RUN} user ${PM} action preview_approve -->`);
    expect(recordBy(body)).toEqual({ run: RUN, user: PM, action: 'preview_approve' });
    expect(recordBy(withRecordBy(approve, { run: RUN, user: PM, action: null }))).toEqual({ run: RUN, user: PM, action: null });
    expect(recordBy(approve)).toBeNull();
  });

  test('a user, action or run that could break the line is refused', () => {
    expect(() => withRecordBy(approve, { run: RUN, user: 'U1 -->', action: null })).toThrow(/user/);
    expect(() => withRecordBy(approve, { run: RUN, user: PM, action: 'x --> y' })).toThrow(/action/);
    expect(() => withRecordBy(approve, { run: 'https://evil.example/x -->', user: PM, action: null })).toThrow(/run/);
  });

  test('the readers still read a stamped record', () => {
    const by = (body: string) => [{ user: { login: 'chesamel-records[bot]' }, body }];
    expect(approvedBy(by(withRecordBy(approve, { run: RUN, ...press })), SHA)).toBe('Sam');
    const lesson = withRecordBy(lessonAnswerComment({ batch: '2026-12-09', id: 'L1', answer: 'approve', name: 'Jag' }), { run: RUN, user: PM, action: 'web_pm_lesson_approve' });
    expect([...recordedAnswers(by(lesson), '2026-12-09')]).toEqual([['L1', 'approve']]);
    const reply = changesComment({ sha: SHA, name: 'Sam', request: 40, words: 'Make it blue.', escalated: false });
    const stamped = withRecordBy(reply, { run: RUN, user: PM, action: null });
    expect(changesSha(stamped)).toBe(SHA);
    // The Diary and the fix run get the words without the stamp.
    expect(changesFeedback(stamped)).toBe(changesFeedback(reply));
  });

  test('postRecord posts the stamped record and refuses a press with no user', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('{}', { status: 201 });
    };
    await postRecord(77, approve, press, { token: 'rec-token', repo: 'o/r', run: RUN, fetch });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ body: withRecordBy(approve, { run: RUN, ...press }) });
    await expect(postRecord(77, approve, { user: '', action: null }, { token: 'rec-token', repo: 'o/r', run: RUN, fetch })).rejects.toThrow(/user/);
    expect(calls).toHaveLength(1);
  });

  test('every postRecord call passes the press it records', () => {
    const sources = ['.github/agents/slack-receive.ts', '.github/agents/slack-pm-receive.ts'].map((f) => readFileSync(f, 'utf8')).join('\n');
    const calls = [...sources.matchAll(/await postRecord\(.*\);$/gm)].map((m) => m[0]);
    // #1240: the seventh, the Project Manager's #web-pm reply on a ticket (pmReplyComment).
    expect(calls).toHaveLength(7);
    for (const c of calls) expect(c, c).toMatch(/, (press|pressOf\(ctx\.p\)|pressOf\(p\)|step\.press)\);$/);
  });
});
