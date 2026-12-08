import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseChannels, requestBody, type RequestRecord } from '../.github/agents/slack-intake.ts';
import { readSteps, withSteps } from '../.github/agents/apply-steps.ts';

// The Coordinator's apply job, re-run after it stopped halfway: every step it
// already did is kept in a marker on the request, so a re-run finishes the work
// instead of doing it twice. #927: a move to another channel never reposts the
// request a second time.

const BOT = 'chesamel-bot[bot]';
const CHANNELS = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const id = (name: string) => CHANNELS.find((c) => c.name === name)!.id;
const WHY = 'Making the hero blue is a design change, and design changes are handled in #web-design, so it carries on there.';

interface Fail {
  /** `GET /issues/7` style for GitHub, `slack chat.getPermalink` for Slack; matched with includes(). */
  match: string;
  /** Fail this many matching calls, then let them through. */
  times: number;
  /** Let this many matching calls through first. */
  after?: number;
}

interface World {
  issues: Record<string, { number: number; id: number; title: string; state: string; state_reason?: string | null; user: { login: string }; labels: { name: string }[]; body: string }>;
  subs: Record<string, number[]>;
  blockedBy: Record<string, number[]>;
  comments: Record<string, string[]>;
  slack: { method: string; channel?: string; thread?: string; text?: string }[];
  next: number;
  ts: number;
  fail: Fail[];
}

/**
 * Runs coordinator-apply.ts against a stand-in GitHub and Slack that keep
 * their state in a file, so a second run sees what the first one left.
 */
function apply(dir: string, env: Record<string, string>) {
  const worldFile = join(dir, 'world.json');
  const stub = join(dir, 'stub.mjs');
  writeFileSync(
    stub,
    `import { readFileSync, writeFileSync } from 'node:fs';
const FILE = ${JSON.stringify(worldFile)};
const json = (v, status = 200) => new Response(status === 204 ? null : JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const w = JSON.parse(readFileSync(FILE, 'utf8'));
  const save = () => writeFileSync(FILE, JSON.stringify(w));
  const method = init.method ?? 'GET';
  const slack = url.startsWith('https://slack.com/api/') ? url.slice('https://slack.com/api/'.length) : null;
  const key = slack ? 'slack ' + slack : method + ' ' + url.replace(/^https:\\/\\/api\\.github\\.com\\/repos\\/owner\\/repo/, '').replace(/[?].*$/, '');
  const f = w.fail.find((x) => x.times > 0 && key.includes(x.match));
  if (f && f.after) {
    f.after--;
    save();
  } else if (f) {
    f.times--;
    save();
    return slack ? json({ ok: false, error: 'fatal_error' }) : json({ message: 'injected' }, 422);
  }
  if (slack) {
    const body = typeof init.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : Object.fromEntries(new URLSearchParams(String(init.body ?? '')));
    if (slack === 'chat.postMessage') {
      const ts = '1765200000.' + String(++w.ts).padStart(6, '0');
      w.slack.push({ method: slack, channel: body.channel, thread: body.thread_ts, text: body.text });
      save();
      return json({ ok: true, ts });
    }
    if (slack === 'chat.getPermalink') return json({ ok: true, permalink: 'https://example.slack.com/archives/' + body.channel + '/p' + body.message_ts.replace('.', '') });
    if (slack === 'files.info') return json({ ok: true, file: { name: 'hero.png', title: 'hero.png', url_private_download: 'https://files.slack.com/download/hero.png' } });
    if (slack === 'files.getUploadURLExternal') return json({ ok: true, upload_url: 'https://files.slack.com/upload/1', file_id: 'F0NEW01' });
    if (slack === 'files.completeUploadExternal') {
      w.slack.push({ method: slack, channel: body.channel_id, thread: body.thread_ts });
      save();
      return json({ ok: true });
    }
    return json({ ok: false, error: 'unknown_method' });
  }
  if (url.startsWith('https://files.slack.com/')) return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
  const path = key.slice(method.length + 1);
  const body = init.body ? JSON.parse(init.body) : {};
  const issue = (n) => w.issues[n];
  let m;
  if ((m = path.match(/^\\/issues\\/(\\d+)$/))) {
    const i = issue(m[1]);
    if (!i) return json({ message: 'Not Found' }, 404);
    if (method === 'PATCH') {
      Object.assign(i, body);
      save();
    }
    return json(i);
  }
  if (path === '/issues' && method === 'POST') {
    const n = w.next++;
    w.issues[n] = { number: n, id: n + 1000, title: body.title, state: 'open', user: { login: ${JSON.stringify(BOT)} }, labels: (body.labels ?? []).map((name) => ({ name })), body: body.body };
    save();
    return json(w.issues[n], 201);
  }
  if ((m = path.match(/^\\/issues\\/(\\d+)\\/sub_issues$/))) {
    if (method === 'POST') {
      const child = Object.values(w.issues).find((i) => i.id === body.sub_issue_id);
      (w.subs[m[1]] ??= []).push(child.number);
      save();
      return json({}, 201);
    }
    return json((w.subs[m[1]] ?? []).map(issue));
  }
  if ((m = path.match(/^\\/issues\\/(\\d+)\\/dependencies\\/blocked_by$/))) {
    if (method === 'POST') {
      const b = Object.values(w.issues).find((i) => i.id === body.issue_id);
      (w.blockedBy[m[1]] ??= []).push(b.number);
      save();
      return json({}, 201);
    }
    return json((w.blockedBy[m[1]] ?? []).map(issue));
  }
  if ((m = path.match(/^\\/issues\\/(\\d+)\\/comments$/))) {
    if (method === 'POST') {
      (w.comments[m[1]] ??= []).push(body.body);
      save();
      return json({}, 201);
    }
    return json((w.comments[m[1]] ?? []).map((b) => ({ user: { login: ${JSON.stringify(BOT)} }, body: b })));
  }
  if ((m = path.match(/^\\/issues\\/(\\d+)\\/labels$/)) && method === 'POST') {
    const i = issue(m[1]);
    for (const name of body.labels) if (!i.labels.some((l) => l.name === name)) i.labels.push({ name });
    save();
    return json(i.labels);
  }
  if ((m = path.match(/^\\/issues\\/(\\d+)\\/labels\\/(.+)$/)) && method === 'DELETE') {
    const i = issue(m[1]);
    i.labels = i.labels.filter((l) => l.name !== decodeURIComponent(m[2]));
    save();
    return json(i.labels);
  }
  return json({ message: 'not stubbed: ' + key }, 599);
};
`,
  );
  const res = spawnSync(process.execPath, ['--import', stub, resolve('.github/agents/coordinator-apply.ts')], {
    env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', SLACK_BOT_TOKEN: 'xoxb-test', RUN_URL: 'https://run', RESULT: 'success', MINUTES: '5', OUTPUT_FILE: join(dir, 'answer.json'), ...env },
    encoding: 'utf8',
  });
  return { status: res.status, out: `${res.stdout}${res.stderr}`, world: JSON.parse(readFileSync(worldFile, 'utf8')) as World };
}

function setUp(world: Partial<World>, answer: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'apply-reruns-'));
  const w: World = { issues: {}, subs: {}, blockedBy: {}, comments: {}, slack: [], next: 600, ts: 0, fail: [], ...world };
  writeFileSync(join(dir, 'world.json'), JSON.stringify(w));
  writeFileSync(join(dir, 'answer.json'), JSON.stringify(answer));
  return dir;
}

/** The Project Manager takes `needs-human` off: the same run again. */
function liftStop(dir: string) {
  const file = join(dir, 'world.json');
  const w = JSON.parse(readFileSync(file, 'utf8')) as World;
  for (const i of Object.values(w.issues)) i.labels = i.labels.filter((l) => l.name !== 'needs-human');
  writeFileSync(file, JSON.stringify(w));
}

test.describe('the apply-steps marker', () => {
  test("is read only from the body's first line, so words quoted lower down can't forge it", () => {
    const body = 'Some words\n<!-- apply-steps: {"move":{"done":["repost"]}} -->';
    expect(readSteps(body)).toEqual({});
    const marked = withSteps(body, { move: { done: ['repost'] } });
    expect(marked.split('\n')[0]).toBe('<!-- apply-steps: {"move":{"done":["repost"]}} -->');
    expect(readSteps(marked)).toEqual({ move: { done: ['repost'] } });
  });

  test('is replaced, never stacked, and goes once nothing is kept', () => {
    const once = withSteps('Body', { move: { done: ['repost'] } });
    const twice = withSteps(once, { move: { done: ['repost', 'why'] } });
    expect(twice).toBe('<!-- apply-steps: {"move":{"done":["repost","why"]}} -->\nBody');
    expect(withSteps(twice, {})).toBe('Body');
  });

  test("a broken or unknown marker reads as unreadable, never as nothing done, and a model's words in it can't close the comment", () => {
    expect(readSteps('<!-- apply-steps: {not json} -->\nBody')).toEqual({ unreadable: true });
    expect(readSteps('<!-- apply-steps: {"move":{"done":["launch"]}} -->\nBody')).toEqual({ unreadable: true });
    const marked = withSteps('Body', { move: { done: ['files'], copy: { copied: [], failed: [{ file: 'F0BAD01', why: 'a --> b <!-- c' }] } } });
    expect(marked.split('\n')[0]).not.toMatch(/-->.*-->/);
    expect(readSteps(marked).move!.copy!.failed[0].why).toBe('a --> b <!-- c');
  });
});

test.describe('#927: a restarted intake never reposts the Slack request a second time', () => {
  const record = (files: string[] = []): RequestRecord => ({
    channel: id('web-content'),
    thread: '1765100000.000100',
    user: 'U0CQALB9XJM',
    name: 'Jagpal',
    files,
    first: { channel: id('web-content'), thread: '1765100000.000100' },
    words: 'Make the hero blue',
  });
  const answer = {
    action: 'intake',
    summary: 'A design change posted in #web-content.',
    tickets: [],
    intake: { request: true, channels: ['web-design'], why: WHY, requestSummary: [{ page: 'Home page', change: 'The hero turns blue.', same: 'Everything else.' }] },
  };
  const world = (files: string[] = []): Partial<World> => ({
    issues: { 500: { number: 500, id: 1500, title: 'Slack request from Jagpal', state: 'open', user: { login: BOT }, labels: [{ name: 'slack-request' }], body: requestBody(record(files), CHANNELS) } },
  });
  const reposts = (w: World) => w.slack.filter((s) => s.method === 'chat.postMessage' && !s.thread && s.text?.startsWith('From Jagpal'));
  const inThread = (w: World, text: string) => w.slack.filter((s) => s.method === 'chat.postMessage' && s.thread && s.text?.includes(text));

  for (const [where, fail] of [
    ['its link from the old thread', { match: 'slack chat.getPermalink', times: 1 }],
    ['the why in the new thread', { match: 'slack chat.postMessage', times: 1, after: 1 }],
    ['the moved comment on the request', { match: 'POST /issues/500/comments', times: 1 }],
  ] as const) {
    test(`a move that stopped at ${where} carries on in the new thread when run again`, () => {
      // The repost goes through; the named step fails once.
      const dir = setUp({ ...world(), fail: [fail] }, answer);
      try {
        const first = apply(dir, { TICKET: '500', MODE: 'intake' });
        expect(first.world.issues[500].labels.map((l) => l.name), first.out).toContain('needs-human');
        expect(reposts(first.world)).toHaveLength(1);
        liftStop(dir);
        const again = apply(dir, { TICKET: '500', MODE: 'intake' });
        expect(again.status, again.out).toBe(0);
        const w = again.world;
        expect(reposts(w)).toHaveLength(1);
        const newThread = '1765200000.000001';
        expect(inThread(w, WHY.slice(0, 30)).map((s) => s.thread)).toEqual([newThread]);
        expect(inThread(w, 'carry on there')).toHaveLength(1);
        expect(w.slack.filter((s) => s.thread === newThread)).toHaveLength(2); // the why, then the Request Summary
        expect(w.comments['500'].filter((c) => c.includes('<!-- coordinator: moved'))).toHaveLength(1);
        const body = w.issues[500].body;
        expect(body).toContain(`"channel":"${id('web-design')}","thread":"${newThread}"`);
        expect(body).toContain('<!-- slack-intake-state:');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }

  test('a run that stopped between the repost and noting its new thread stops the re-run for a person, never reposting', () => {
    // The first PATCH notes the repost is under way; the second, noting its thread, is refused.
    const dir = setUp({ ...world(), fail: [{ match: 'PATCH /issues/500', times: 1, after: 1 }] }, answer);
    try {
      apply(dir, { TICKET: '500', MODE: 'intake' });
      liftStop(dir);
      const again = apply(dir, { TICKET: '500', MODE: 'intake' });
      expect(reposts(again.world)).toHaveLength(1);
      expect(again.world.issues[500].labels.map((l) => l.name)).toContain('needs-human');
      expect(again.world.comments['500'].at(-1)).toContain('stopped before it noted the new thread');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("attachments copied before a stop aren't copied again", () => {
    const dir = setUp({ ...world(['F0GOOD1']), fail: [{ match: 'slack chat.getPermalink', times: 1 }] }, answer);
    try {
      apply(dir, { TICKET: '500', MODE: 'intake' });
      liftStop(dir);
      const again = apply(dir, { TICKET: '500', MODE: 'intake' });
      expect(again.status, again.out).toBe(0);
      expect(reposts(again.world)).toHaveLength(1);
      expect(again.world.slack.filter((s) => s.method === 'files.completeUploadExternal')).toHaveLength(1);
      expect(again.world.comments['500'].find((c) => c.includes('<!-- coordinator: moved'))).toContain('Attachments: 1 of 1 copied.');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a move with no stop reposts once and comments once', () => {
    const dir = setUp(world(), answer);
    try {
      const first = apply(dir, { TICKET: '500', MODE: 'intake' });
      expect(first.status, first.out).toBe(0);
      expect(reposts(first.world)).toHaveLength(1);
      expect(first.world.comments['500'].filter((c) => c.includes('<!-- coordinator: moved'))).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
