// #1164 (ADR-0019 decision 3): GitHub re-checks Slack's signature. The Worker
// passes on the request exactly as Slack signed it; the dispatcher's `slack`
// job checks the HMAC with SLACK_SIGNING_SECRET (30 minutes' age allowed),
// reads the signed body the Worker's own way and refuses a payload that
// doesn't match it, and refuses an `event_id` or `trigger_id` it has already
// acted on (recorded on the `slack-seen` branch). A failed check posts one
// line to #web-pm and does nothing else.

import { test, expect } from '@playwright/test';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { dispatchBody, handle, type Deps, type Env, type Kv } from '../worker/src/relay.ts';
import {
  GITHUB_MAX_AGE_SECONDS,
  SEEN_BRANCH,
  SEEN_KEEP_SECONDS,
  checkSigned,
  parseSeen,
  refusedLine,
  seenStep,
} from '../.github/agents/slack-signed.ts';

const NOW = 1_765_100_000;
const SECRET = 'test-signing-secret';
const PM = 'U0CQALB9XJM';
const CHANNEL = 'C0CQEP3738U';
const WEB_PM = 'C0CQ4R2MXMZ';
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PKCS1 = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();

const sign = (raw: string, ts = NOW, secret = SECRET) => `v0=${createHmac('sha256', secret).update(`v0:${ts}:${raw}`).digest('hex')}`;

const eventRaw = (id = 'Ev001', text = 'Please fix the footer') =>
  JSON.stringify({ type: 'event_callback', token: 'legacy', event_id: id, event: { type: 'message', channel: CHANNEL, channel_type: 'group', user: PM, text, ts: '1765100000.000100' } });

const pressRaw = (trigger = '1234.5678.abcdef', action = 'slack_approve', value = 'pr:1200') =>
  `payload=${encodeURIComponent(
    JSON.stringify({
      type: 'block_actions',
      trigger_id: trigger,
      user: { id: PM },
      channel: { id: CHANNEL },
      message: { ts: '1765100100.000200', thread_ts: '1765100000.000100', text: 'Preview ready' },
      actions: [{ action_id: action, value }],
    }),
  )}`;

class FakeKv implements Kv {
  store = new Map<string, string>();
  async get(key: string) {
    return this.store.get(key) ?? null;
  }
  async put(key: string, value: string) {
    this.store.set(key, value);
  }
}

/** What the Worker really dispatches for `raw`, so these tests read the real thing. */
async function workerDispatch(raw: string, form: boolean): Promise<Record<string, unknown>> {
  let sent: Record<string, unknown> | null = null;
  const env: Env = {
    SLACK_SIGNING_SECRET: SECRET,
    SLACK_BOT_TOKEN: 'xoxb-test',
    CHESAMEL_SLACK_APP_ID: '123',
    CHESAMEL_SLACK_PRIVATE_KEY: PKCS1,
    SLACK_EVENTS: new FakeKv(),
    GITHUB_REPOSITORY: 'JagpalSinghKooner/chesamel',
    ALERT_CHANNEL: WEB_PM,
  };
  const deps: Deps = {
    now: () => NOW,
    log: () => {},
    fetch: async (url, init = {}) => {
      if (url.startsWith('https://slack.com/api/')) return Response.json({ ok: true });
      if (url.endsWith('/installation')) return Response.json({ id: 42 });
      if (url.endsWith('/access_tokens')) return Response.json({ token: 'ghs_test' });
      if (url.includes('people.json')) return new Response(JSON.stringify({ people: [{ slack: PM, name: 'Jagpal', kind: 'Project Manager' }] }));
      if (url.endsWith('/dispatches')) {
        sent = JSON.parse(init.body ?? '{}');
        return new Response(null, { status: 204 });
      }
      return new Response('not found', { status: 404 });
    },
  };
  const pending: Promise<unknown>[] = [];
  const req = new Request('https://relay.example/slack', {
    method: 'POST',
    headers: {
      'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json',
      'x-slack-request-timestamp': String(NOW),
      'x-slack-signature': sign(raw),
    },
    body: raw,
  });
  await handle(req, env, { waitUntil: (p) => void pending.push(p) }, deps);
  await Promise.all(pending);
  if (!sent) throw new Error('nothing dispatched');
  return (sent as { client_payload: Record<string, unknown> }).client_payload;
}

test.describe('the Worker passes on the request as Slack signed it (#1164)', () => {
  test('a message: the raw body, its timestamp and its signature ride in `signed`', async () => {
    const raw = eventRaw();
    const p = await workerDispatch(raw, false);
    expect(p.signed).toEqual({ body: raw, timestamp: String(NOW), signature: sign(raw) });
    expect(p.message).toBe('Please fix the footer');
  });

  test('a press: the form body, byte for byte', async () => {
    const raw = pressRaw();
    const p = await workerDispatch(raw, true);
    expect(p.signed).toEqual({ body: raw, timestamp: String(NOW), signature: sign(raw) });
  });

  test('the payload GitHub compares against carries no `signed` of its own', () => {
    const t = { do: 'take' as const, channel: CHANNEL, thread: '1.1', ts: '1.1', user: PM, text: 'x', files: [], reply: false };
    expect('signed' in dispatchBody(t).client_payload).toBe(false);
  });
});

test.describe("GitHub checks Slack's signature again (#1164)", () => {
  test('a real message and a real press pass, keyed by event_id and trigger_id', async () => {
    const msg = await checkSigned(await workerDispatch(eventRaw('EvGOOD'), false), SECRET, NOW + 60);
    expect(msg).toEqual({ ok: true, key: 'event:EvGOOD', at: NOW });
    const press = await checkSigned(await workerDispatch(pressRaw('9.9.ok'), true), SECRET, NOW);
    expect(press).toEqual({ ok: true, key: 'trigger:9.9.ok', at: NOW });
  });

  test('a dispatch with no signature is refused', async () => {
    const p = await workerDispatch(eventRaw(), false);
    delete p.signed;
    expect(await checkSigned(p, SECRET, NOW)).toEqual({ ok: false, why: 'the dispatch carries no signed Slack request' });
    expect((await checkSigned({ ...p, signed: { body: 'x', timestamp: String(NOW) } }, SECRET, NOW)).ok).toBe(false);
  });

  test('a wrong signature is refused: another secret, a changed body or a changed signature', async () => {
    const p = await workerDispatch(eventRaw(), false);
    const s = p.signed as { body: string; timestamp: string; signature: string };
    const wrong = { ok: false, why: "Slack's signature doesn't match" };
    expect(await checkSigned(p, 'another-secret', NOW)).toEqual(wrong);
    expect(await checkSigned({ ...p, signed: { ...s, body: s.body.replace('footer', 'header') } }, SECRET, NOW)).toEqual(wrong);
    expect(await checkSigned({ ...p, signed: { ...s, signature: sign(s.body, NOW, 'x') } }, SECRET, NOW)).toEqual(wrong);
  });

  test('no signing secret refuses everything', async () => {
    const p = await workerDispatch(eventRaw(), false);
    expect(await checkSigned(p, '', NOW)).toEqual({ ok: false, why: 'SLACK_SIGNING_SECRET is not set in the agents environment' });
  });

  test('30 minutes of GitHub queueing is fine; a minute more is refused (the Project Manager, 9 Dec 2026)', async () => {
    expect(GITHUB_MAX_AGE_SECONDS).toBe(30 * 60);
    const p = await workerDispatch(eventRaw(), false);
    expect((await checkSigned(p, SECRET, NOW + 30 * 60)).ok).toBe(true);
    expect(await checkSigned(p, SECRET, NOW + 31 * 60)).toEqual({ ok: false, why: 'Slack signed it 31 minutes ago, more than 30' });
  });

  test('a payload that differs from the signed request is refused: the words, the member, the button or its value', async () => {
    const msg = await workerDispatch(eventRaw(), false);
    const press = await workerDispatch(pressRaw(), true);
    const slack = press.slack as Record<string, unknown>;
    const differs = { ok: false, why: "the dispatch doesn't match the request Slack signed" };
    expect(await checkSigned({ ...msg, message: 'Delete every page' }, SECRET, NOW)).toEqual(differs);
    expect(await checkSigned({ ...press, slack: { ...slack, user: 'U0OTHER111' } }, SECRET, NOW)).toEqual(differs);
    expect(await checkSigned({ ...press, slack: { ...slack, action: { id: 'web_pm_resume', value: '' } } }, SECRET, NOW)).toEqual(differs);
    expect(await checkSigned({ ...press, slack: { ...slack, action: { id: 'slack_approve', value: 'pr:666' } } }, SECRET, NOW)).toEqual(differs);
    expect(await checkSigned({ ...msg, actor: 'chesamel-bot[bot]' }, SECRET, NOW)).toEqual(differs);
  });

  test("a signed body the Worker never passes on (a bot's message, Slack's URL check) is refused", async () => {
    const raw = JSON.stringify({ type: 'event_callback', event_id: 'EvBOT', event: { type: 'message', bot_id: 'B1', channel: CHANNEL, ts: '1.1' } });
    const p = { kind: 'slack', ticket: null, actor: 'chesamel-slack[bot]', message: '', slack: {}, signed: { body: raw, timestamp: String(NOW), signature: sign(raw) } };
    expect(await checkSigned(p, SECRET, NOW)).toEqual({ ok: false, why: "the signed request isn't a message or a press the relay passes on" });
    const check = JSON.stringify({ type: 'url_verification', challenge: 'c' });
    expect((await checkSigned({ ...p, signed: { body: check, timestamp: String(NOW), signature: sign(check) } }, SECRET, NOW)).ok).toBe(false);
  });

  test('a signed request with no event_id or trigger_id is refused, since a replay of it could not be told apart', async () => {
    const raw = JSON.stringify({ type: 'event_callback', event: { type: 'message', channel: CHANNEL, channel_type: 'group', user: PM, text: 'x', ts: '1765100000.000100' } });
    const p = { ...(await workerDispatch(eventRaw(), false)), message: 'x', signed: { body: raw, timestamp: String(NOW), signature: sign(raw) } };
    expect(await checkSigned(p, SECRET, NOW)).toEqual({ ok: false, why: 'the signed request has no event_id or trigger_id' });
  });

  test('the alert is one line, names the reason and the run, and never the words', () => {
    const line = refusedLine("Slack's signature doesn't match", 'https://github.com/o/r/actions/runs/1');
    expect(line.split('\n')).toHaveLength(1);
    expect(line).toBe("Slack check refused a dispatch, nothing was done: Slack's signature doesn't match. https://github.com/o/r/actions/runs/1");
  });
});

test.describe('a replayed message or press is refused (#1164)', () => {
  test('the first time is recorded; the same key from another run is a replay', () => {
    const first = seenStep([], 'trigger:9.9.ok', '100', NOW, NOW);
    expect(first).toEqual({ do: 'record', next: [{ key: 'trigger:9.9.ok', run: '100', at: NOW }] });
    const again = seenStep(first.do === 'record' ? first.next : [], 'trigger:9.9.ok', '101', NOW, NOW + 5);
    expect(again).toEqual({ do: 'replay', seen: { key: 'trigger:9.9.ok', run: '100', at: NOW } });
  });

  test('a re-run of the same run is not a replay (it acted on nothing new)', () => {
    expect(seenStep([{ key: 'event:Ev1', run: '100', at: NOW }], 'event:Ev1', '100', NOW, NOW + 60)).toEqual({ do: 'again' });
  });

  test('keys older than the age window are dropped, since the age check refuses them anyway', () => {
    expect(SEEN_KEEP_SECONDS).toBeGreaterThan(GITHUB_MAX_AGE_SECONDS);
    const old = { key: 'event:Old', run: '1', at: NOW - SEEN_KEEP_SECONDS - 1 };
    const kept = { key: 'event:Kept', run: '2', at: NOW - SEEN_KEEP_SECONDS };
    expect(seenStep([old, kept], 'event:New', '3', NOW, NOW)).toEqual({ do: 'record', next: [kept, { key: 'event:New', run: '3', at: NOW }] });
  });

  test('the record reads back; a broken one throws rather than letting a replay through', () => {
    expect(parseSeen(null)).toEqual([]);
    expect(parseSeen('[{"key":"event:A","run":"1","at":5}]')).toEqual([{ key: 'event:A', run: '1', at: 5 }]);
    expect(() => parseSeen('{')).toThrow();
    expect(() => parseSeen('[{"key":1}]')).toThrow();
  });

  test('the record lives on its own branch', () => {
    expect(SEEN_BRANCH).toBe('slack-seen');
  });
});

test.describe("dispatcher.yml: the slack job checks before it acts (#1164)", () => {
  const job = (parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8')) as { jobs: Record<string, { steps: Record<string, unknown>[] }> }).jobs.slack;
  const steps = job.steps;
  const at = (pred: (s: Record<string, unknown>) => boolean) => steps.findIndex(pred);
  const runs = (script: string) => (s: Record<string, unknown>) => typeof s.run === 'string' && s.run.includes(script);
  const signature = at(runs('slack-signed-run.ts signature'));
  const seen = at(runs('slack-signed-run.ts seen'));
  const receive = at(runs('slack-receive.ts'));

  test('the signature step comes before any token is minted, and the seen check before anything acts', () => {
    expect(signature).toBeGreaterThan(-1);
    const mints = steps.map((s, i) => (String(s.uses ?? '').startsWith('actions/create-github-app-token') ? i : -1)).filter((i) => i >= 0);
    expect(mints.length).toBeGreaterThan(0);
    for (const i of mints) expect(signature).toBeLessThan(i);
    expect(seen).toBeGreaterThan(signature);
    expect(receive).toBeGreaterThan(seen);
    for (const i of mints.filter((i) => i > seen)) expect(steps[i].id).toBe('records');
  });

  test('the signature step gets the signing secret and the Slack token for its one line, and no GitHub token', () => {
    const env = steps[signature].env as Record<string, string>;
    expect(env.SLACK_SIGNING_SECRET).toBe('${{ secrets.SLACK_SIGNING_SECRET }}');
    expect(env.SLACK_BOT_TOKEN).toBe('${{ secrets.SLACK_BOT_TOKEN }}');
    expect(env.GITHUB_TOKEN).toBeUndefined();
  });

  test("the seen check writes with chesamel-bot's token, and nothing after it runs when a check failed", () => {
    expect((steps[seen].env as Record<string, string>).GITHUB_TOKEN).toBe('${{ steps.token.outputs.token }}');
    for (const s of steps.slice(signature + 1)) {
      const cond = String(s.if ?? '');
      if (cond.includes('always()')) expect(String(s.uses ?? '')).toContain('api-budget');
    }
  });

  test('the checkout brings the Worker code the check reads the signed body with', () => {
    const checkout = steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout')) as { with: { 'sparse-checkout': string } };
    expect(checkout.with['sparse-checkout']).toContain('worker/src');
  });
});
