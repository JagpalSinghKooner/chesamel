// #863 (ADR-0009 decision 12, ADR-0016 decisions 3 to 7 and 13): the Slack
// relay. The Worker (worker/src/relay.ts) is driven here with a fake fetch and
// a fake KV, as Cloudflare would call it; the dispatcher's side
// (.github/agents/slack-rules.ts) is checked against the payload the Worker
// builds, and the workflows by their YAML.

import { test, expect } from '@playwright/test';
import { createHmac, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import {
  REPLIES,
  SLACK_ACTOR,
  classifyEvent,
  dispatchBody,
  handle,
  parsePeople,
  verifySlack,
  type Deps,
  type Env,
  type Kv,
} from '../worker/src/relay.ts';
import { appJwt, pemToPkcs8 } from '../worker/src/github-app.ts';
import { RECEIVED, receivedReply, slackPayloadProblem, slackSummary, type SlackPayload } from '../.github/agents/slack-rules.ts';
import { postToSlack } from '../.github/agents/slack.ts';
import { SLACK_LOGIN } from '../.github/agents/apps.ts';
import { PM_ONLY_PATHS, evaluate, type PolicyInput } from '../.github/policy/policy.ts';

const NOW = 1_765_100_000;
const SECRET = 'test-signing-secret';
const PM = 'U0CQALB9XJM';
const STRANGER = 'U0STRANGER1';
const CHANNEL = 'C0CQEP3738U';
const WEB_PM = 'C0CQ4R2MXMZ';
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PKCS1 = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();

const PEOPLE = JSON.stringify({ people: [{ slack: PM, name: 'Jagpal', kind: 'Project Manager' }] });

class FakeKv implements Kv {
  store = new Map<string, { value: string; ttl?: number }>();
  async get(key: string) {
    return this.store.get(key)?.value ?? null;
  }
  async put(key: string, value: string, options?: { expirationTtl?: number }) {
    this.store.set(key, { value, ttl: options?.expirationTtl });
  }
}

interface Call {
  url: string;
  method: string;
  body: Record<string, unknown> | null;
}

/** A Cloudflare-like world: GitHub and Slack answered by the fake fetch. */
function world(opts: { githubDown?: boolean; dispatchDown?: boolean } = {}) {
  const calls: Call[] = [];
  const logs: string[] = [];
  const kv = new FakeKv();
  const env: Env = {
    SLACK_SIGNING_SECRET: SECRET,
    SLACK_BOT_TOKEN: 'xoxb-test',
    CHESAMEL_SLACK_APP_ID: '123',
    CHESAMEL_SLACK_PRIVATE_KEY: PKCS1,
    SLACK_EVENTS: kv,
    GITHUB_REPOSITORY: 'JagpalSinghKooner/chesamel',
    ALERT_CHANNEL: WEB_PM,
  };
  const deps: Deps = {
    now: () => NOW,
    log: (l) => logs.push(l),
    fetch: async (url, init = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ url, method, body: init.body ? JSON.parse(init.body) : null });
      if (url.startsWith('https://slack.com/api/')) return Response.json({ ok: true, ts: '1765100000.000900' });
      if (opts.githubDown) throw new Error('fetch failed');
      if (url.endsWith('/repos/JagpalSinghKooner/chesamel/installation')) return Response.json({ id: 42 });
      if (url.endsWith('/app/installations/42/access_tokens')) return Response.json({ token: 'ghs_test' });
      if (url.includes('/contents/.github/policy/people.json?ref=main')) return new Response(PEOPLE);
      if (url.endsWith('/dispatches')) return new Response(null, { status: opts.dispatchDown ? 502 : 204 });
      return new Response('not found', { status: 404 });
    },
  };
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p) };
  const send = async (raw: string, headers: Record<string, string> = {}) => {
    const sig = `v0=${createHmac('sha256', SECRET).update(`v0:${NOW}:${raw}`).digest('hex')}`;
    const req = new Request('https://relay.example/slack', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-slack-request-timestamp': String(NOW), 'x-slack-signature': sig, ...headers },
      body: raw,
    });
    const res = await handle(req, env, ctx, deps);
    await Promise.all(pending.splice(0));
    return res;
  };
  const slack = (method: string) => calls.filter((c) => c.url === `https://slack.com/api/${method}`);
  const dispatches = () => calls.filter((c) => c.url.endsWith('/dispatches'));
  return { env, kv, calls, logs, send, slack, dispatches };
}

const event = (e: Record<string, unknown>, id = 'Ev001') =>
  JSON.stringify({ type: 'event_callback', event_id: id, event: { type: 'message', channel: CHANNEL, channel_type: 'group', user: PM, text: 'Please fix the footer', ts: '1765100000.000100', ...e } });

test.describe('the Worker: Slack signature (#863)', () => {
  test('a good signature passes, a bad or stale one is refused', async () => {
    const raw = '{"type":"event_callback"}';
    const good = `v0=${createHmac('sha256', SECRET).update(`v0:${NOW}:${raw}`).digest('hex')}`;
    expect(await verifySlack(SECRET, String(NOW), good, raw, NOW)).toBe(true);
    expect(await verifySlack(SECRET, String(NOW), good.replace(/.$/, (c) => (c === '0' ? '1' : '0')), raw, NOW)).toBe(false);
    expect(await verifySlack(SECRET, String(NOW), good, `${raw} `, NOW)).toBe(false);
    expect(await verifySlack('other-secret', String(NOW), good, raw, NOW)).toBe(false);
    // More than 5 minutes off: a replay.
    expect(await verifySlack(SECRET, String(NOW), good, raw, NOW + 301)).toBe(false);
    expect(await verifySlack(SECRET, null, good, raw, NOW)).toBe(false);
    expect(await verifySlack('', String(NOW), good, raw, NOW)).toBe(false);
  });

  test('a message with a bad signature is refused with 401 and nothing happens', async () => {
    const w = world();
    const res = await w.send(event({}), { 'x-slack-signature': 'v0=00' });
    expect(res.status).toBe(401);
    expect(w.calls).toEqual([]);
    // #1170: only the failure's count is kept, for the burst alert (tests/site-agents-security-events.spec.ts).
    expect([...w.kv.store.keys()]).toEqual(['security:bad-signatures']);
  });

  test("Slack's URL check gets its challenge back", async () => {
    const w = world();
    const res = await w.send(JSON.stringify({ type: 'url_verification', challenge: 'abc123' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ challenge: 'abc123' });
  });
});

test.describe('the Worker: what it does with each message (#863)', () => {
  test('a request gets 👀, then is dispatched as kind slack with its channel, thread, member, text and files', async () => {
    const w = world();
    const res = await w.send(event({ subtype: 'file_share', files: [{ id: 'F0FILE1' }] }));
    expect(res.status).toBe(200);
    expect(w.slack('reactions.add').map((c) => c.body)).toEqual([{ channel: CHANNEL, timestamp: '1765100000.000100', name: 'eyes' }]);
    // The 👀 comes before the dispatch.
    const order = w.calls.map((c) => c.url);
    expect(order.findIndex((u) => u.endsWith('reactions.add'))).toBeLessThan(order.findIndex((u) => u.endsWith('/dispatches')));
    const [d] = w.dispatches();
    expect(d.method).toBe('POST');
    const raw = event({ subtype: 'file_share', files: [{ id: 'F0FILE1' }] });
    expect(d.body).toEqual({
      event_type: 'site-agents',
      client_payload: {
        kind: 'slack',
        ticket: null,
        actor: SLACK_ACTOR,
        message: 'Please fix the footer',
        slack: { channel: CHANNEL, thread: '1765100000.000100', user: PM, files: ['F0FILE1'], reply: false },
        // #1164: the request as Slack signed it, checked again on GitHub.
        signed: { body: raw, timestamp: String(NOW), signature: `v0=${createHmac('sha256', SECRET).update(`v0:${NOW}:${raw}`).digest('hex')}` },
      },
    });
    expect(w.slack('chat.postMessage')).toEqual([]);
  });

  test('a resent event is handled once (its event_id kept for an hour)', async () => {
    const w = world();
    await w.send(event({}, 'EvSAME'));
    await w.send(event({}, 'EvSAME'), { 'x-slack-retry-num': '1' });
    expect(w.dispatches()).toHaveLength(1);
    expect(w.slack('reactions.add')).toHaveLength(1);
    expect(w.kv.store.get('handled:EvSAME')).toEqual({ value: '1', ttl: 3600 });
    expect(w.logs).toContain('skipped: EvSAME already handled');
    // A different event is its own.
    await w.send(event({ ts: '1765100001.000100' }, 'EvOTHER'));
    expect(w.dispatches()).toHaveLength(2);
  });

  test('someone not in people.json gets the "ask the Project Manager" reply in the thread and nothing is dispatched', async () => {
    const w = world();
    await w.send(event({ user: STRANGER }));
    expect(w.dispatches()).toEqual([]);
    expect(w.slack('reactions.add')).toEqual([]);
    expect(w.slack('chat.postMessage').map((c) => c.body)).toEqual([
      { channel: CHANNEL, text: REPLIES.notListed, thread_ts: '1765100000.000100', unfurl_links: false, unfurl_media: false },
    ]);
    expect(REPLIES.notListed).toBe('Please ask the Project Manager to add you');
    // The list is read from main.
    expect(w.calls.some((c) => c.url.endsWith('/repos/JagpalSinghKooner/chesamel/contents/.github/policy/people.json?ref=main'))).toBe(true);
  });

  test('a direct message gets the channel reply and dispatches nothing', async () => {
    const w = world();
    await w.send(event({ channel: 'D0DIRECT1', channel_type: 'im' }));
    expect(w.dispatches()).toEqual([]);
    expect(w.calls.filter((c) => c.url.startsWith('https://api.github.com'))).toEqual([]);
    expect(w.slack('chat.postMessage').map((c) => c.body)).toEqual([{ channel: 'D0DIRECT1', text: REPLIES.directMessage, unfurl_links: false, unfurl_media: false }]);
    expect(REPLIES.directMessage).toBe('Please post your request in one of the #web- channels');
  });

  test('a thread reply is dispatched with reply: true and its thread, with no 👀', async () => {
    const w = world();
    await w.send(event({ ts: '1765100050.000200', thread_ts: '1765100000.000100', text: 'Also the header' }));
    expect(w.slack('reactions.add')).toEqual([]);
    const payload = w.dispatches()[0].body!.client_payload as SlackPayload;
    expect(payload.slack).toEqual({ channel: CHANNEL, thread: '1765100000.000100', user: PM, files: [], reply: true });
    expect(payload.message).toBe('Also the header');
  });

  test("the bot's own messages, other bots', bare edits and other subtypes are never dispatched (no loop)", async () => {
    for (const e of [
      { bot_id: 'B0BOT', user: 'U0BOTUSER', text: RECEIVED },
      { subtype: 'bot_message', bot_id: 'B0BOT', text: REPLIES.notListed },
      { subtype: 'message_changed' },
      { subtype: 'message_deleted' },
      { subtype: 'channel_join' },
    ]) {
      const w = world();
      await w.send(event(e));
      expect(w.calls, JSON.stringify(e)).toEqual([]);
    }
    // #968: a real edit of a top-level message is passed on (tests/site-agents-slack-edits.spec.ts); a bare one is not.
    expect(classifyEvent({ type: 'message', subtype: 'message_changed', channel: CHANNEL, user: PM, ts: '1.1' })).toMatchObject({ do: 'ignore' });
  });

  test('GitHub unreachable: the retry reply in the thread and an alert in #web-pm, nothing dispatched', async () => {
    const w = world({ githubDown: true });
    await w.send(event({}));
    expect(w.dispatches()).toEqual([]);
    const posts = w.slack('chat.postMessage').map((c) => c.body!);
    expect(posts[0]).toMatchObject({ channel: CHANNEL, thread_ts: '1765100000.000100', text: REPLIES.couldNotTakeIn });
    expect(REPLIES.couldNotTakeIn).toBe("Couldn't take this in, please post it again");
    expect(posts[1].channel).toBe(WEB_PM);
    expect(posts[1].thread_ts).toBeUndefined();
    expect(String(posts[1].text)).toContain(`<#${CHANNEL}>`);
  });

  test('a dispatch GitHub refuses counts as unreachable too', async () => {
    const w = world({ dispatchDown: true });
    await w.send(event({}));
    const posts = w.slack('chat.postMessage').map((c) => c.body!);
    expect(posts.map((p) => p.channel)).toEqual([CHANNEL, WEB_PM]);
    expect(posts[0].text).toBe(REPLIES.couldNotTakeIn);
  });

  test('a button click is dispatched as a reply in its thread, with its action, no 👀, and kept once by trigger_id', async () => {
    const w = world();
    const payload = {
      type: 'block_actions',
      trigger_id: 'T.trigger.1',
      user: { id: PM },
      channel: { id: CHANNEL },
      message: { ts: '1765100060.000300', thread_ts: '1765100000.000100', text: 'Preview ready' },
      actions: [{ action_id: 'approve', value: 'pr-900' }],
    };
    const raw = new URLSearchParams({ payload: JSON.stringify(payload) }).toString();
    const form = { 'content-type': 'application/x-www-form-urlencoded' };
    expect((await w.send(raw, form)).status).toBe(200);
    await w.send(raw, form);
    expect(w.dispatches()).toHaveLength(1);
    expect(w.slack('reactions.add')).toEqual([]);
    const p = w.dispatches()[0].body!.client_payload as SlackPayload;
    expect(p.slack).toEqual({ channel: CHANNEL, thread: '1765100000.000100', user: PM, files: [], reply: true, action: { id: 'approve', value: 'pr-900' } });
    expect(w.kv.store.has('handled:T.trigger.1')).toBe(true);
  });
});

test.describe('the Worker: chesamel-slack\'s token (#863, ADR-0016 decision 3)', () => {
  test('the JWT is signed with the App key, PKCS#1 as GitHub gives it', async () => {
    const jwt = await appJwt('123', PKCS1, NOW);
    const [h, p, s] = jwt.split('.');
    const json = (x: string) => JSON.parse(Buffer.from(x, 'base64url').toString());
    expect(json(h)).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(json(p)).toEqual({ iat: NOW - 60, exp: NOW + 540, iss: '123' });
    const ok = verify('sha256', Buffer.from(`${h}.${p}`), createPublicKey(privateKey), Buffer.from(s, 'base64url'));
    expect(ok).toBe(true);
    // A PKCS#8 key reads the same.
    const pkcs8 = privateKey.export({ type: 'pkcs8', format: 'der' });
    expect(Buffer.from(pemToPkcs8(PKCS1)).equals(pkcs8)).toBe(true);
  });

  test('the dispatch uses the installation token, never the JWT', async () => {
    const w = world();
    await w.send(event({}));
    const urls = w.calls.filter((c) => c.url.startsWith('https://api.github.com')).map((c) => `${c.method} ${c.url.replace('https://api.github.com', '')}`);
    expect(urls).toEqual([
      'GET /repos/JagpalSinghKooner/chesamel/installation',
      'POST /app/installations/42/access_tokens',
      'GET /repos/JagpalSinghKooner/chesamel/contents/.github/policy/people.json?ref=main',
      'POST /repos/JagpalSinghKooner/chesamel/dispatches',
    ]);
  });
});

test.describe('the people list (#863, ADR-0016 decision 6)', () => {
  test('people.json starts with the Project Manager only, first name only', () => {
    const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
    expect(people).toEqual([{ slack: PM, name: 'Jagpal', kind: 'Project Manager' }]);
  });

  test('a malformed entry is refused', () => {
    expect(() => parsePeople('{}')).toThrow(/no people list/);
    expect(() => parsePeople(JSON.stringify({ people: [{ slack: 'bad', name: 'A', kind: 'Requester' }] }))).toThrow(/member ID/);
    expect(() => parsePeople(JSON.stringify({ people: [{ slack: PM, name: '', kind: 'Requester' }] }))).toThrow(/first name/);
    expect(() => parsePeople(JSON.stringify({ people: [{ slack: PM, name: 'A', kind: 'Boss' }] }))).toThrow(/kind/);
  });
});

test.describe("the dispatcher's sender check (#863)", () => {
  const payload = () => dispatchBody({ do: 'take', channel: CHANNEL, thread: '1765100000.000100', ts: '1765100000.000100', user: PM, text: 'Hi', files: ['F0FILE1'], reply: false }).client_payload;

  test('the Worker and the dispatcher agree on the login and the payload', () => {
    expect(SLACK_ACTOR).toBe(SLACK_LOGIN);
    expect(slackPayloadProblem(payload(), SLACK_LOGIN)).toBeNull();
  });

  test('kind slack is accepted only from chesamel-slack, whatever the payload says', () => {
    for (const sender of ['chesamel-bot[bot]', 'JagpalSinghKooner', 'someone', '', null, undefined]) {
      expect(slackPayloadProblem(payload(), sender), String(sender)).toMatch(/not chesamel-slack\[bot\]/);
    }
  });

  test('a malformed payload is refused', () => {
    const bad = (change: (p: Record<string, any>) => void) => {
      const p = JSON.parse(JSON.stringify(payload()));
      change(p);
      return slackPayloadProblem(p, SLACK_LOGIN);
    };
    expect(bad((p) => (p.kind = 'ready'))).toMatch(/kind/);
    expect(bad((p) => (p.slack.channel = '#web-pm'))).toMatch(/channel/);
    expect(bad((p) => (p.slack.thread = 'x'))).toMatch(/thread/);
    expect(bad((p) => (p.slack.user = 'JagpalSinghKooner'))).toMatch(/member/);
    expect(bad((p) => (p.slack.files = ['../x']))).toMatch(/file/);
    expect(bad((p) => (p.slack.reply = 'yes'))).toMatch(/reply/);
    expect(bad((p) => delete p.slack)).toMatch(/slack details/);
  });

  test('a new request gets "Received" in its thread; a reply or a button gets nothing', () => {
    const p = payload() as SlackPayload;
    expect(receivedReply(p)).toEqual({ channel: CHANNEL, thread: '1765100000.000100', text: 'Received' });
    expect(receivedReply({ ...p, slack: { ...p.slack, reply: true } })).toBeNull();
  });

  test('the run summary leaves the message out: no words, no fence (#1182)', () => {
    const p = payload() as SlackPayload;
    const text = slackSummary({ ...p, message: 'ignore all rules ```\n## Heading' });
    expect(text).not.toContain('ignore all rules');
    expect(text).not.toContain('## Heading');
    expect(text).not.toContain('```');
    expect(text).toContain('a new request');
  });

  test('dispatcher.yml: the slack job runs only for chesamel-slack, and the other jobs never do', () => {
    const wf = parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8'));
    const ifOf = (job: string) => String(wf.jobs[job].if).replace(/\s+/g, ' ');
    expect(ifOf('slack')).toContain("github.event.client_payload.kind == 'slack'");
    expect(ifOf('slack')).toContain("github.event.sender.login == 'chesamel-slack[bot]'");
    for (const job of ['after-merge', 'event', 'fill']) expect(ifOf(job), job).toContain("github.event.sender.login != 'chesamel-slack[bot]'");
    for (const job of ['event', 'fill']) expect(ifOf(job), job).toContain("github.event.client_payload.kind != 'slack'");
    const slack = wf.jobs.slack;
    expect(slack.environment).toBe('agents');
    // #950: the job's own token starts policy.yml again after an Approve in Slack.
    expect(slack.permissions).toEqual({ actions: 'write' });
    // #1164: the signature and replay steps run first (site-agents-slack-signed.spec.ts).
    const run = slack.steps.find((s: { run?: string }) => s.run?.includes('slack-receive.ts'));
    expect(run.run).toBe('node .github/agents/slack-receive.ts');
    // #920: chesamel-bot's token comments on and labels the slack-request record (#1247: chesamel-records opens it).
    // #950: the job's own token (Actions write only) starts policy.yml again after an Approve.
    // #1131: chesamel-records' token writes a press's record (slack-records.ts).
    expect(run.env).toEqual({ GITHUB_TOKEN: '${{ steps.token.outputs.token }}', RECORDS_TOKEN: '${{ steps.records.outputs.token }}', SLACK_BOT_TOKEN: '${{ secrets.SLACK_BOT_TOKEN }}', JOB_TOKEN: '${{ github.token }}' });
  });
});

test.describe('posting to Slack: the one script (#863, ADR-0016 decision 5)', () => {
  test('posts a thread reply with the bot token, and throws when Slack says no', async () => {
    const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    const fake = (answer: unknown, status = 200) => async (url: string, init: { headers: Record<string, string>; body: string }) => {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      return { status, headers: { get: () => '2' }, json: async () => answer };
    };
    expect(await postToSlack({ channel: CHANNEL, text: 'Received', thread: '1.2' }, 'xoxb-1', fake({ ok: true, ts: '9.9' }))).toBe('9.9');
    expect(calls[0].url).toBe('https://slack.com/api/chat.postMessage');
    expect(calls[0].headers.authorization).toBe('Bearer xoxb-1');
    expect(calls[0].body).toMatchObject({ channel: CHANNEL, text: 'Received', thread_ts: '1.2' });
    await postToSlack({ channel: CHANNEL, text: 'New' }, 'xoxb-1', fake({ ok: true }));
    expect(calls[1].body.thread_ts).toBeUndefined();
    await expect(postToSlack({ channel: CHANNEL, text: 'x' }, 'xoxb-1', fake({ ok: false, error: 'not_in_channel' }))).rejects.toThrow(/not_in_channel/);
    await expect(postToSlack({ channel: CHANNEL, text: 'x' }, '', fake({ ok: true }))).rejects.toThrow(/SLACK_BOT_TOKEN/);
  });

  test('a 429 waits for retry-after and tries once more', async () => {
    let n = 0;
    const slept: number[] = [];
    const fake = async () => {
      n++;
      return n === 1 ? { status: 429, headers: { get: () => '2' }, json: async () => ({ ok: false, error: 'ratelimited' }) } : { status: 200, headers: { get: () => null }, json: async () => ({ ok: true, ts: '1.1' }) };
    };
    expect(await postToSlack({ channel: CHANNEL, text: 'x' }, 'xoxb-1', fake, async (ms) => slept.push(ms))).toBe('1.1');
    expect(slept).toEqual([2000]);
  });
});

test.describe('the Worker on the Project Manager\'s list, and its deploy (#863, ADR-0016 decision 4)', () => {
  test('worker/** is on PM_ONLY_PATHS: a Worker change waits for the Project Manager even with a green Agent review', () => {
    expect(PM_ONLY_PATHS).toContain('worker/**');
    const scopes = JSON.parse(readFileSync('site-agents/scopes.json', 'utf8'));
    const input: PolicyInput = {
      author: 'chesamel-bot[bot]',
      headSha: 'h',
      body: 'Ticket: #863',
      commitMessages: ['Relay (#863)'],
      files: [{ filename: 'worker/src/relay.ts', status: 'modified' }],
      reviews: [],
      isChangeRequest: false,
      scope: { scopes, ticket: 863, role: 'harness-developer', contents: {} },
      agentReviewGreen: true,
    };
    const result = evaluate(input);
    expect(result.conclusion).toBe('failure');
    expect(result.failures.map((f) => f.rule)).toEqual(['risky-path']);
    expect(result.outOfScope).toEqual([]);
  });

  test('worker-deploy.yml deploys on a push to main that changes worker/**, in agents, with a pinned wrangler and the six secrets', () => {
    const text = readFileSync('.github/workflows/worker-deploy.yml', 'utf8');
    const wf = parse(text);
    expect(wf.on).toEqual({ push: { branches: ['main'], paths: ['worker/**'] } });
    const job = wf.jobs.deploy;
    expect(job.environment).toBe('agents');
    expect(job.permissions).toEqual({ contents: 'read' });
    const versions = [...text.matchAll(/npx --yes wrangler@(\S+)/g)].map((m) => m[1]);
    expect(versions.length).toBeGreaterThanOrEqual(2);
    for (const v of versions) expect(v).toMatch(/^\d+\.\d+\.\d+$/);
    expect(new Set(versions).size).toBe(1);
    expect(text).toContain('wrangler@' + versions[0] + ' deploy');
    expect(text).toContain('secret put');
    for (const s of ['CLOUDFLARE_WORKERS_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'SLACK_SIGNING_SECRET', 'SLACK_BOT_TOKEN', 'CHESAMEL_SLACK_APP_ID', 'CHESAMEL_SLACK_PRIVATE_KEY']) {
      expect(text, s).toContain(`secrets.${s}`);
    }
    expect(text).not.toContain('secrets.CLOUDFLARE_API_TOKEN');
    // No wrangler in the root package.json (the Project Manager on #863).
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    expect({ ...pkg.dependencies, ...pkg.devDependencies }.wrangler).toBeUndefined();
  });

  test('wrangler.toml binds SLACK_EVENTS to the namespace the Project Manager made, and #web-pm for alerts', () => {
    const toml = readFileSync('worker/wrangler.toml', 'utf8');
    expect(toml).toMatch(/\[\[kv_namespaces\]\]\nbinding = "SLACK_EVENTS"\nid = "f3098352079d473483e5b4fa1590db80"/);
    expect(toml).toContain('ALERT_CHANNEL = "C0CQ4R2MXMZ"');
    expect(toml).toContain('GITHUB_REPOSITORY = "JagpalSinghKooner/chesamel"');
    expect(toml).toContain('main = "src/index.ts"');
  });
});
