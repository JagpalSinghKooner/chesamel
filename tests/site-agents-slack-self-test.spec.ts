// #1297 (the #1235 grill's decision 10): the Slack self-test. After every
// merge that touches the Slack path, slack-self-test.yml signs one test event
// for #web-selftest (channels.json's `test` channel, never a Request Channel)
// and sends it to the relay Worker. The Worker skips the people list and the
// 👀 for it, the dispatcher's `slack` job answers it with one fixed reply and
// opens, records and starts nothing, and the self-test passes when it sees that
// reply within 10 minutes; else one message in #web-pm names the merge.
//
// The Worker is driven with a fake fetch, as in site-agents-slack-relay.spec.ts;
// the self-test's steps (runSelfTest) with a fake clock, Slack and relay.

import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parse } from 'yaml';
import { handle, verifySlack, type Deps, type Env, type Kv } from '../worker/src/relay.ts';
import { checkSigned } from '../.github/agents/slack-signed.ts';
import { isRequestChannel, parseChannels } from '../.github/agents/slack-intake.ts';
import { slackPayloadProblem, type SlackPayload } from '../.github/agents/slack-rules.ts';
import {
  DEPLOY_WAIT_MS,
  REPLY_WAIT_MS,
  SELF_TEST_PATHS,
  SELF_TEST_REPLY,
  SELF_TEST_USER,
  answerSelfTest,
  changedFiles,
  failureText,
  isTestChannel,
  mergeFiles,
  mergeOf,
  needsSelfTest,
  receiveRoute,
  replySeen,
  runSelfTest,
  selfTestEvent,
  signSlack,
  testChannelOf,
  touchesWorker,
  type SelfTestDeps,
  type SelfTestInput,
} from '../.github/agents/slack-self-test.ts';

const NOW = 1_765_100_000;
const SECRET = 'test-signing-secret';
const PM = 'U0CQALB9XJM';
const STRANGER = 'U0STRANGER1';
const TEST_CHANNEL = 'C0CS23QLDHS';
const WEB_PM = 'C0CQ4R2MXMZ';
const REQUEST_CHANNEL = 'C0CQEP3738U';
const REPO = 'JagpalSinghKooner/chesamel';
const CHANNELS = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const PKCS1 = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
const workflow = () => parse(readFileSync('.github/workflows/slack-self-test.yml', 'utf8'));

test.describe('which merges start the self-test (#1297)', () => {
  test('the settled list, and nothing else', () => {
    expect(SELF_TEST_PATHS).toEqual(['worker/**', '.github/agents/slack*', '.github/policy/channels.json', '.github/policy/people.json', '.github/workflows/dispatcher.yml']);
  });

  test('a merge touching a listed path starts it; one touching only src/** does not', () => {
    for (const f of ['worker/src/relay.ts', 'worker/wrangler.toml', '.github/agents/slack-intake.ts', '.github/agents/slack.ts', '.github/policy/channels.json', '.github/policy/people.json', '.github/workflows/dispatcher.yml']) {
      expect(needsSelfTest([f]), f).toBe(true);
      expect(needsSelfTest(['src/pages/index.astro', f]), f).toBe(true);
    }
    expect(needsSelfTest(['src/pages/index.astro'])).toBe(false);
    expect(needsSelfTest(['src/components/organisms/Footer.astro', 'src/content/blog/a.md'])).toBe(false);
    expect(needsSelfTest([])).toBe(false);
    // Only the listed files: a near miss is not one.
    for (const f of ['.github/agents/engine.ts', '.github/agents/health.ts', '.github/agents/sub/slack.ts', '.github/policy/policy.ts', '.github/workflows/status.yml', 'docs/agents/slack/relay.md', 'tests/site-agents-slack-relay.spec.ts', 'workers/x.ts']) {
      expect(needsSelfTest([f]), f).toBe(false);
    }
  });

  test("slack-self-test.yml runs on a push to main filtered by exactly that list, so GitHub starts it on such a merge only", () => {
    const wf = workflow();
    expect(wf.on).toEqual({ push: { branches: ['main'], paths: SELF_TEST_PATHS } });
  });

  test('a merge that changed worker/** waits for the Worker deploy first; others do not', () => {
    expect(touchesWorker(['worker/src/relay.ts', 'src/a.astro'])).toBe(true);
    expect(touchesWorker(['.github/agents/slack.ts'])).toBe(false);
  });

  test("the merge is read from the push event, and the event's own file lists (the last resort since #1357)", () => {
    const event = {
      after: 'abcdef1234567890',
      head_commit: { id: 'abcdef1234567890', message: 'The relay skips 👀 in #web-selftest (#1297) (#1400)\n\nMore words' },
      commits: [
        { added: ['worker/new.ts'], modified: ['src/a.astro'], removed: [] },
        { added: [], modified: ['src/a.astro'], removed: ['.github/policy/people.json'] },
      ],
    };
    expect(changedFiles(event).sort()).toEqual(['.github/policy/people.json', 'src/a.astro', 'worker/new.ts']);
    expect(mergeOf(event)).toEqual({ sha: 'abcdef1234567890', title: 'The relay skips 👀 in #web-selftest (#1297) (#1400)' });
    expect(changedFiles({})).toEqual([]);
  });
});

// #1357: the first self-test after #1348's merge logged "0 files changed",
// though the merge changed worker/**, so it didn't wait for the Worker deploy
// and failed falsely. The files now come from git, on a checkout holding every
// commit's tree (fetch-depth: 0, blob:none), as security-events.yml reads them.
const realGit = (cwd: string) => (args: string[]) => {
  const out = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (out.status !== 0) throw new Error(out.stderr || `git ${args[0]} failed`);
  return out.stdout;
};

/** A repository whose second commit (the "merge") changes `files`, and two clones of it: shallow (depth 1) and full. */
function mergeRepo(files: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'self-test-merge-'));
  const origin = join(dir, 'origin');
  const g = (cwd: string, ...args: string[]) => realGit(cwd)(['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args]).trim();
  spawnSync('git', ['init', '-q', '-b', 'main', origin]);
  writeFileSync(join(origin, 'README.md'), 'a\n');
  g(origin, 'add', '.');
  g(origin, 'commit', '-q', '-m', 'first');
  const before = g(origin, 'rev-parse', 'HEAD');
  for (const f of files) {
    mkdirSync(join(origin, dirname(f)), { recursive: true });
    writeFileSync(join(origin, f), 'changed\n');
  }
  g(origin, 'add', '.');
  g(origin, 'commit', '-q', '-m', 'A merge (#1)');
  const after = g(origin, 'rev-parse', 'HEAD');
  const shallow = join(dir, 'shallow');
  const full = join(dir, 'full');
  g(dir, 'clone', '-q', '--depth', '1', `file://${origin}`, shallow);
  g(dir, 'clone', '-q', `file://${origin}`, full);
  // As GitHub sent it on #1348's merge: commits with no file lists.
  const event = { before, after, head_commit: { id: after, message: 'A merge (#1)' }, commits: [{ added: [] as string[], modified: [] as string[], removed: [] as string[] }] };
  return { dir, shallow, full, event, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test.describe("the merge's changed files come from git, not the event's lists (#1357)", () => {
  test("reproduced: the event's lists empty and a shallow checkout read 0 files on a merge that changed worker/**", () => {
    const r = mergeRepo(['worker/src/relay.ts', '.github/agents/slack.ts']);
    try {
      expect(changedFiles(r.event)).toEqual([]);
      expect(mergeFiles(r.event, realGit(r.shallow))).toEqual([]);
    } finally {
      r.done();
    }
  });

  test('a checkout with every commit reads the right files, so it waits for the Worker deploy', async () => {
    const r = mergeRepo(['worker/src/relay.ts', '.github/agents/slack.ts']);
    try {
      const files = mergeFiles(r.event, realGit(r.full));
      expect(files.sort()).toEqual(['.github/agents/slack.ts', 'worker/src/relay.ts']);
      const t = run({ reply: 0, deploy: ['running', 'success'], input: { waitForDeploy: touchesWorker(files) } });
      let asked = 0;
      const deployState = t.deps.deployState;
      t.deps.deployState = () => (asked++, deployState());
      expect((await runSelfTest(t.input, t.deps)).ok).toBe(true);
      expect(asked).toBeGreaterThan(0);
      expect(t.log.some((l) => l.startsWith('The Worker deploy finished: success'))).toBe(true);
    } finally {
      r.done();
    }
  });

  test('a merge that changed no Worker file does not wait', async () => {
    const r = mergeRepo(['.github/agents/slack.ts']);
    try {
      const files = mergeFiles(r.event, realGit(r.full));
      expect(files).toEqual(['.github/agents/slack.ts']);
      const t = run({ reply: 0, input: { waitForDeploy: touchesWorker(files) } });
      let asked = 0;
      t.deps.deployState = async () => (asked++, null);
      expect((await runSelfTest(t.input, t.deps)).ok).toBe(true);
      expect(asked).toBe(0);
      expect(t.sent[0].at - 1_765_200_000_000).toBe(0);
    } finally {
      r.done();
    }
  });

  test('with no usable `before` (a new branch) it reads the commit against its first parent', () => {
    const r = mergeRepo(['worker/wrangler.toml']);
    try {
      expect(mergeFiles({ ...r.event, before: '0'.repeat(40) }, realGit(r.full))).toEqual(['worker/wrangler.toml']);
    } finally {
      r.done();
    }
  });

  test("when git can't read it at all, the event's own lists are the last resort", () => {
    const fail = () => {
      throw new Error('fatal: bad object');
    };
    const event = { before: 'a'.repeat(40), after: 'b'.repeat(40), commits: [{ modified: ['worker/src/relay.ts'] }] };
    expect(mergeFiles(event, fail)).toEqual(['worker/src/relay.ts']);
  });

  test('slack-self-test-run.ts logs the right count from git on a merge that changed worker/**', () => {
    const r = mergeRepo(['worker/src/relay.ts', '.github/agents/slack.ts']);
    try {
      mkdirSync(join(r.full, '.github/policy'), { recursive: true });
      writeFileSync(join(r.full, '.github/policy/channels.json'), readFileSync('.github/policy/channels.json', 'utf8'));
      const eventPath = join(r.dir, 'event.json');
      writeFileSync(eventPath, JSON.stringify(r.event));
      const out = spawnSync(process.execPath, [join(process.cwd(), '.github/agents/slack-self-test-run.ts')], {
        cwd: r.full,
        encoding: 'utf8',
        env: { PATH: process.env.PATH, GITHUB_EVENT_PATH: eventPath, GITHUB_REPOSITORY: REPO, GITHUB_RUN_ID: '9', SLACK_RELAY_URL: '', SLACK_BOT_TOKEN: '', SLACK_SIGNING_SECRET: 's' },
      });
      expect(out.stdout, out.stderr).toContain(`Merge ${r.event.after.slice(0, 7)}: 2 files changed, the Worker among them`);
    } finally {
      r.done();
    }
  });

  test('slack-self-test.yml checks out every commit\'s tree (fetch-depth: 0, no file contents), so git can compare the push', () => {
    const checkout = workflow().jobs['self-test'].steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/checkout@'));
    expect(checkout.with['fetch-depth']).toBe(0);
    expect(checkout.with.filter).toBe('blob:none');
  });
});

test.describe('the test channel (#1297)', () => {
  test("channels.json marks #web-selftest as the one test channel, never a Request Channel", () => {
    const t = testChannelOf(CHANNELS);
    expect(t).toMatchObject({ name: 'web-selftest', id: TEST_CHANNEL, kind: 'test' });
    expect(isTestChannel(CHANNELS, TEST_CHANNEL)).toBe(true);
    expect(isRequestChannel(CHANNELS, TEST_CHANNEL)).toBe(false);
    expect(isTestChannel(CHANNELS, REQUEST_CHANNEL)).toBe(false);
    expect(isTestChannel(CHANNELS, WEB_PM)).toBe(false);
  });

  test('a second test channel is refused', () => {
    const data = JSON.parse(readFileSync('.github/policy/channels.json', 'utf8'));
    data.channels.push({ name: 'web-selftest-2', id: 'C0OTHERTEST', kind: 'test', for: 'x' });
    expect(() => parseChannels(JSON.stringify(data))).toThrow(/one test channel/);
  });

  test("the Worker's SELF_TEST_CHANNEL in wrangler.toml is channels.json's test channel", () => {
    expect(readFileSync('worker/wrangler.toml', 'utf8')).toContain(`SELF_TEST_CHANNEL = "${TEST_CHANNEL}"`);
  });
});

// ---- The Worker ----

class FakeKv implements Kv {
  store = new Map<string, string>();
  async get(key: string) {
    return this.store.get(key) ?? null;
  }
  async put(key: string, value: string) {
    this.store.set(key, value);
  }
}

function worker() {
  const calls: { url: string; method: string; body: Record<string, unknown> | null }[] = [];
  const env: Env = {
    SLACK_SIGNING_SECRET: SECRET,
    SLACK_BOT_TOKEN: 'xoxb-test',
    CHESAMEL_SLACK_APP_ID: '123',
    CHESAMEL_SLACK_PRIVATE_KEY: PKCS1,
    SLACK_EVENTS: new FakeKv(),
    GITHUB_REPOSITORY: REPO,
    ALERT_CHANNEL: WEB_PM,
    SELF_TEST_CHANNEL: TEST_CHANNEL,
  };
  const deps: Deps = {
    now: () => NOW,
    log: () => {},
    fetch: async (url, init = {}) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null });
      if (url.startsWith('https://slack.com/api/')) return Response.json({ ok: true });
      if (url.endsWith('/installation')) return Response.json({ id: 42 });
      if (url.endsWith('/access_tokens')) return Response.json({ token: 'ghs_test' });
      if (url.includes('/contents/.github/policy/people.json')) return new Response(JSON.stringify({ people: [{ slack: PM, name: 'Jagpal', kind: 'Project Manager' }] }));
      if (url.endsWith('/dispatches')) return new Response(null, { status: 204 });
      return new Response('not found', { status: 404 });
    },
  };
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p) };
  const send = async (raw: string, timestamp = NOW) => {
    const req = new Request('https://relay.example/', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-slack-request-timestamp': String(timestamp), 'x-slack-signature': signSlack(SECRET, String(timestamp), raw) },
      body: raw,
    });
    const res = await handle(req, env, ctx, deps);
    await Promise.all(pending.splice(0));
    return res;
  };
  return { env, calls, send };
}

test.describe('the Worker passes the test event on (#1297, option (a))', () => {
  test('a signed test event: no people list read, no 👀, one dispatch, which GitHub accepts as Slack signed it', async () => {
    const w = worker();
    // signSlack is Slack's own v0 signature, as the Worker checks it.
    expect(await verifySlack(SECRET, String(NOW), signSlack(SECRET, String(NOW), 'x'), 'x', NOW)).toBe(true);
    const raw = selfTestEvent({ channel: TEST_CHANNEL, ts: '1765100000.000700', eventId: 'EvSELFTEST-1-1' });
    const res = await w.send(raw);
    expect(res.status).toBe(200);
    expect(w.calls.some((c) => c.url.includes('people.json'))).toBe(false);
    expect(w.calls.some((c) => c.url.endsWith('reactions.add'))).toBe(false);
    expect(w.calls.some((c) => c.url.endsWith('chat.postMessage'))).toBe(false);
    const dispatches = w.calls.filter((c) => c.url.endsWith('/dispatches'));
    expect(dispatches).toHaveLength(1);
    const payload = dispatches[0].body!.client_payload as SlackPayload & { signed: unknown };
    expect(payload.slack).toEqual({ channel: TEST_CHANNEL, thread: '1765100000.000700', user: SELF_TEST_USER, files: [], reply: false });
    expect(slackPayloadProblem(payload, 'chesamel-slack[bot]')).toBeNull();
    expect(await checkSigned(payload, SECRET, NOW + 60)).toEqual({ ok: true, key: 'event:EvSELFTEST-1-1', at: NOW });
  });

  test('anywhere else, and for a reply or a press in the test channel, the people list still counts', async () => {
    const stranger = (e: Record<string, unknown>) =>
      JSON.stringify({ type: 'event_callback', event_id: `Ev${Math.random().toString(36).slice(2)}`, event: { type: 'message', channel: REQUEST_CHANNEL, channel_type: 'group', user: STRANGER, text: 'hi', ts: '1765100000.000100', ...e } });
    for (const e of [{}, { channel: TEST_CHANNEL, ts: '1765100050.000200', thread_ts: '1765100000.000100' }]) {
      const w = worker();
      await w.send(stranger(e));
      expect(w.calls.some((c) => c.url.includes('people.json')), JSON.stringify(e)).toBe(true);
      expect(w.calls.filter((c) => c.url.endsWith('/dispatches')), JSON.stringify(e)).toEqual([]);
    }
  });

  test('a listed person posting in the test channel gets no 👀 either', async () => {
    const w = worker();
    await w.send(JSON.stringify({ type: 'event_callback', event_id: 'EvPM1', event: { type: 'message', channel: TEST_CHANNEL, channel_type: 'group', user: PM, text: 'test', ts: '1765100000.000800' } }));
    expect(w.calls.some((c) => c.url.endsWith('reactions.add'))).toBe(false);
    expect(w.calls.filter((c) => c.url.endsWith('/dispatches'))).toHaveLength(1);
  });

  test('a Worker with no SELF_TEST_CHANNEL treats the test channel like any other', async () => {
    const w = worker();
    delete (w.env as Partial<Env>).SELF_TEST_CHANNEL;
    await w.send(selfTestEvent({ channel: TEST_CHANNEL, ts: '1765100000.000700', eventId: 'EvSELFTEST-2-1' }));
    expect(w.calls.some((c) => c.url.includes('people.json'))).toBe(true);
    expect(w.calls.filter((c) => c.url.endsWith('/dispatches'))).toEqual([]);
  });
});

// ---- The dispatcher's `slack` job ----

const payload = (slack: Partial<SlackPayload['slack']>): SlackPayload => ({
  kind: 'slack',
  ticket: null,
  actor: 'chesamel-slack[bot]',
  message: 'Slack self-test (#1297)',
  slack: { channel: TEST_CHANNEL, thread: '1765100000.000700', user: SELF_TEST_USER, files: [], reply: false, ...slack },
});

test.describe("the slack job answers a test event and does nothing else (#1297)", () => {
  test('the test channel is routed before anything else; other channels as before', () => {
    expect(receiveRoute(payload({}), CHANNELS)).toBe('self-test');
    expect(receiveRoute(payload({ reply: true }), CHANNELS)).toBe('self-test');
    expect(receiveRoute(payload({ change: 'deleted' }), CHANNELS)).toBe('self-test');
    expect(receiveRoute(payload({ channel: REQUEST_CHANNEL }), CHANNELS)).toBe('intake');
    expect(receiveRoute(payload({ channel: REQUEST_CHANNEL, reply: true }), CHANNELS)).toBe('record');
    expect(receiveRoute(payload({ channel: REQUEST_CHANNEL, change: 'edited' }), CHANNELS)).toBe('changed');
    expect(receiveRoute(payload({ channel: WEB_PM }), CHANNELS)).toBe('web-pm');
    expect(receiveRoute(payload({ channel: 'C0ELSEWHERE' }), CHANNELS)).toBe('received');
  });

  test('a test event gets the one fixed reply in its thread, and can do nothing else: its only tool is a Slack post', async () => {
    const posts: unknown[] = [];
    const outcome = await answerSelfTest(payload({}), async (m) => {
      posts.push(m);
      return '1765100001.000100';
    });
    expect(posts).toEqual([{ channel: TEST_CHANNEL, thread: '1765100000.000700', text: SELF_TEST_REPLY }]);
    expect(outcome).toMatch(/self-test/);
    expect(answerSelfTest.length).toBe(2);
    for (const s of [{ reply: true }, { action: { id: 'x', value: 'y' } }, { change: 'edited' as const }]) {
      const none: unknown[] = [];
      await answerSelfTest(payload(s), async (m) => (none.push(m), ''));
      expect(none, JSON.stringify(s)).toEqual([]);
    }
  });

  test('slack-receive.ts takes the route first and gives a test event to answerSelfTest alone: no issue, no record, no dispatch', () => {
    const src = readFileSync('.github/agents/slack-receive.ts', 'utf8');
    const tail = src.slice(src.indexOf('const problem = slackPayloadProblem('));
    expect(tail).toContain('const step = receiveRoute(p, channels);');
    expect(tail).toContain("if (step === 'self-test') outcome = await answerSelfTest(p, (m) => postToSlack(m, slackToken));");
    // Every other branch checks its own step, so a test event reaches none of them.
    for (const branch of ['webPm(p)', 'changed(p)', 'intake(p)', 'receivedReply(p)', 'thread(p)']) {
      const at = tail.indexOf(branch);
      expect(at, branch).toBeGreaterThan(0);
      expect(tail.slice(tail.lastIndexOf('\n', at), at), branch).toMatch(/if \(step === '(web-pm|changed|intake|received|record)'\)|^\s*(const|if)/);
    }
    // The self-test module itself holds no GitHub client.
    const mod = readFileSync('.github/agents/slack-self-test.ts', 'utf8');
    expect(mod).not.toMatch(/from '\.\/github\.ts'|from '\.\/slack-records\.ts'|dispatch\(/);
  });
});

// ---- The self-test's run ----

function run(opts: { reply?: 'never' | number; relayStatus?: number; deploy?: ('running' | 'success' | 'failure' | null)[]; input?: Partial<SelfTestInput> } = {}) {
  let clock = 1_765_200_000_000;
  const posts: { channel: string; text: string; thread?: string }[] = [];
  const sent: { url: string; raw: string; headers: Record<string, string>; at: number }[] = [];
  const log: string[] = [];
  const deploy = [...(opts.deploy ?? [])];
  const deps: SelfTestDeps = {
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    log: (l) => log.push(l),
    post: async (m) => {
      posts.push(m);
      return '1765200000.000100';
    },
    replies: async () => {
      const at = sent[0]?.at;
      const seen = typeof opts.reply === 'number' && at !== undefined && clock - at >= opts.reply;
      return seen ? [{ ts: '1765200000.000100' }, { ts: '1765200030.000100', bot_id: 'B0BOT', text: SELF_TEST_REPLY }] : [{ ts: '1765200000.000100' }];
    },
    send: async (url, raw, headers) => {
      sent.push({ url, raw, headers, at: clock });
      return opts.relayStatus ?? 200;
    },
    deployState: async () => (deploy.length > 1 ? deploy.shift()! : (deploy[0] ?? null)),
  };
  const input: SelfTestInput = {
    relayUrl: 'https://relay.example/',
    secret: SECRET,
    channels: CHANNELS,
    merge: { sha: 'abcdef1234567890', title: 'The relay skips 👀 in #web-selftest (#1297) (#1400)' },
    repo: REPO,
    runUrl: `https://github.com/${REPO}/actions/runs/9`,
    eventId: 'EvSELFTEST-9-1',
    waitForDeploy: false,
    ...opts.input,
  };
  const pm = () => posts.filter((p) => p.channel === WEB_PM);
  return { deps, input, posts, sent, log, pm, elapsed: () => clock - 1_765_200_000_000 };
}

test.describe('the self-test passes on the reply, and tells #web-pm once when it fails (#1297)', () => {
  test('the reply seen: passes, nothing in #web-pm, and the event it sent is signed and in the test channel', async () => {
    const r = run({ reply: 60_000 });
    const result = await runSelfTest(r.input, r.deps);
    expect(result.ok).toBe(true);
    expect(r.pm()).toEqual([]);
    // One top-level message in the test channel, whose ts the event carries.
    expect(r.posts).toHaveLength(1);
    expect(r.posts[0]).toMatchObject({ channel: TEST_CHANNEL });
    expect(r.posts[0].thread).toBeUndefined();
    expect(r.sent).toHaveLength(1);
    const s = r.sent[0];
    expect(s.url).toBe('https://relay.example/');
    expect(s.headers['content-type']).toBe('application/json');
    const ts = s.headers['x-slack-request-timestamp'];
    expect(await verifySlack(SECRET, ts, s.headers['x-slack-signature'], s.raw, Number(ts))).toBe(true);
    expect(JSON.parse(s.raw)).toMatchObject({ type: 'event_callback', event_id: 'EvSELFTEST-9-1', event: { type: 'message', channel: TEST_CHANNEL, user: SELF_TEST_USER, ts: '1765200000.000100' } });
  });

  test('no reply in 10 minutes: fails, with one #web-pm message naming the merge', async () => {
    const r = run({ reply: 'never' });
    const result = await runSelfTest(r.input, r.deps);
    expect(result.ok).toBe(false);
    expect(REPLY_WAIT_MS).toBe(10 * 60_000);
    expect(r.elapsed()).toBeGreaterThanOrEqual(REPLY_WAIT_MS);
    expect(r.elapsed()).toBeLessThan(REPLY_WAIT_MS + 60_000);
    expect(r.pm()).toHaveLength(1);
    const text = r.pm()[0].text;
    expect(text).toContain('abcdef1');
    expect(text).toContain('The relay skips 👀 in #web-selftest (#1297) (#1400)');
    expect(text).toContain(`https://github.com/${REPO}/commit/abcdef1234567890`);
    expect(text).toContain('no reply in 10 minutes');
    expect(text).toContain(`https://github.com/${REPO}/actions/runs/9`);
  });

  test('a reply after 10 minutes is too late', async () => {
    const r = run({ reply: REPLY_WAIT_MS + 30_000 });
    expect((await runSelfTest(r.input, r.deps)).ok).toBe(false);
    expect(r.pm()).toHaveLength(1);
  });

  test('the relay refusing the event fails at once, with one #web-pm message', async () => {
    const r = run({ relayStatus: 401, reply: 0 });
    const result = await runSelfTest(r.input, r.deps);
    expect(result.ok).toBe(false);
    expect(r.elapsed()).toBeLessThan(60_000);
    expect(r.pm()).toHaveLength(1);
    expect(r.pm()[0].text).toContain('HTTP 401');
  });

  test('no SLACK_RELAY_URL: fails with one #web-pm message, sending nothing', async () => {
    const r = run({ input: { relayUrl: '' } });
    expect((await runSelfTest(r.input, r.deps)).ok).toBe(false);
    expect(r.sent).toEqual([]);
    expect(r.pm()).toHaveLength(1);
    expect(r.pm()[0].text).toContain('SLACK_RELAY_URL');
  });

  test('after a Worker change it waits for the deploy to finish before sending', async () => {
    const r = run({ reply: 0, deploy: [null, 'running', 'running', 'success'], input: { waitForDeploy: true } });
    expect((await runSelfTest(r.input, r.deps)).ok).toBe(true);
    expect(r.sent).toHaveLength(1);
    expect(r.sent[0].at - 1_765_200_000_000).toBeGreaterThan(0);
    expect(r.log.some((l) => /deploy/i.test(l))).toBe(true);
  });

  test('a deploy that never finishes is waited for at most DEPLOY_WAIT_MS, then the test runs anyway', async () => {
    const r = run({ reply: 0, deploy: ['running'], input: { waitForDeploy: true } });
    expect((await runSelfTest(r.input, r.deps)).ok).toBe(true);
    expect(r.sent[0].at - 1_765_200_000_000).toBeGreaterThanOrEqual(DEPLOY_WAIT_MS);
    expect(r.sent[0].at - 1_765_200_000_000).toBeLessThan(DEPLOY_WAIT_MS + 120_000);
  });

  test('replySeen counts only a bot reply with the fixed words, not the test message itself', () => {
    expect(replySeen([{ ts: '1.1', bot_id: 'B1', text: SELF_TEST_REPLY }], '1.1')).toBe(false);
    expect(replySeen([{ ts: '1.2', text: SELF_TEST_REPLY }], '1.1')).toBe(false);
    expect(replySeen([{ ts: '1.2', bot_id: 'B1', text: 'Received' }], '1.1')).toBe(false);
    expect(replySeen([{ ts: '1.2', bot_id: 'B1', text: SELF_TEST_REPLY }], '1.1')).toBe(true);
  });

  test("the #web-pm message escapes the merge's title, so it can't ping or link", () => {
    const text = failureText({ merge: { sha: 'abcdef1234567890', title: 'Fix <!channel> @here & more' }, repo: REPO, runUrl: 'https://x/run', why: 'no reply in 10 minutes' });
    expect(text).not.toContain('<!channel>');
    expect(text).toContain('&lt;!channel&gt;');
  });
});

test.describe('slack-self-test-run.ts loads and fails loudly (#1297)', () => {
  test('with no SLACK_RELAY_URL and no Slack token it sends nothing, says why, and exits 1', () => {
    const dir = mkdtempSync(join(tmpdir(), 'self-test-'));
    try {
      const eventPath = join(dir, 'event.json');
      writeFileSync(eventPath, JSON.stringify({ after: 'abcdef1234567890', head_commit: { id: 'abcdef1234567890', message: 'A merge (#1)' }, commits: [{ modified: ['worker/src/relay.ts'] }] }));
      const out = spawnSync(process.execPath, ['.github/agents/slack-self-test-run.ts'], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, GITHUB_EVENT_PATH: eventPath, GITHUB_REPOSITORY: REPO, GITHUB_RUN_ID: '9', SLACK_RELAY_URL: '', SLACK_BOT_TOKEN: '', SLACK_SIGNING_SECRET: 's' },
      });
      expect(out.status, out.stderr).toBe(1);
      expect(out.stdout).toContain('the Worker among them');
      expect(out.stdout).toContain("the repository variable SLACK_RELAY_URL isn't set");
      expect(out.stdout).toContain("::error::couldn't tell #web-pm: No Slack bot token (SLACK_BOT_TOKEN)");
      expect(out.stdout).toContain('::error::Slack self-test failed');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test.describe('slack-self-test.yml (#1297)', () => {
  test('one job in agents, no write permission, no App token, no cron, the relay address from the repository variable', () => {
    const text = readFileSync('.github/workflows/slack-self-test.yml', 'utf8');
    expect(text).not.toMatch(/cron:/);
    expect(text).not.toMatch(/: write|write-all|create-github-app-token/);
    const wf = workflow();
    expect(wf.permissions).toEqual({});
    const jobs = Object.keys(wf.jobs);
    expect(jobs).toEqual(['self-test']);
    const job = wf.jobs['self-test'];
    expect(job.environment).toBe('agents');
    expect(job.permissions).toEqual({ actions: 'read', contents: 'read' });
    const step = job.steps.find((s: { run?: string }) => s.run?.includes('slack-self-test-run.ts'));
    expect(step.run).toBe('node .github/agents/slack-self-test-run.ts');
    expect(step.env).toEqual({
      SLACK_SIGNING_SECRET: '${{ secrets.SLACK_SIGNING_SECRET }}',
      SLACK_BOT_TOKEN: '${{ secrets.SLACK_BOT_TOKEN }}',
      SLACK_RELAY_URL: '${{ vars.SLACK_RELAY_URL }}',
      JOB_TOKEN: '${{ github.token }}',
    });
    // Long enough for the deploy wait and the 10-minute reply wait.
    expect(job['timeout-minutes']).toBeGreaterThanOrEqual((DEPLOY_WAIT_MS + REPLY_WAIT_MS) / 60_000 + 5);
  });
});
