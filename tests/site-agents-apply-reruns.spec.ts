import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseChannels, requestBody, type RequestRecord } from '../.github/agents/slack-intake.ts';
import { readSteps, withSteps } from '../.github/agents/apply-steps.ts';
import { parseState, withState, type IntakeState } from '../.github/agents/slack-summary.ts';

// The Coordinator's apply job, re-run after it stopped halfway: every step it
// already did is kept in a marker on the request, so a re-run finishes the work
// instead of doing it twice. #927: a move to another channel never reposts the
// request a second time. #947: a late split that stopped midway finishes on a
// re-run, its old tickets closed and its replacements opened once.

const BOT = 'chesamel-bot[bot]';
/** #1247: who opens a slack-request issue. */
const RECORDS = 'chesamel-records[bot]';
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

  test("a late split's plan and progress read back as written; a broken plan reads as nothing done (#947)", () => {
    const late = { n: 3, plan: { do: 'add' as const, blockers: [701], waiting: [702] }, made: [], opened: [600], lines: ['- #600 `role:content-writer`, blocked by #701'], held: [702], done: ['held' as const] };
    expect(readSteps(withSteps('Body', { late }))).toEqual({ late });
    expect(readSteps(withSteps('Body', { late: { ...late, plan: { do: 'rewrite', close: 'all' } as never } }))).toEqual({ unreadable: true });
    expect(readSteps(withSteps('Body', { late: { ...late, opened: [600], lines: undefined } }))).toEqual({ unreadable: true });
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
    issues: { 500: { number: 500, id: 1500, title: 'Slack request from Jagpal', state: 'open', user: { login: RECORDS }, labels: [{ name: 'slack-request' }], body: requestBody(record(files), CHANNELS) } },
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

  // #961's two-step flow: the move's next step is a round of questions (or the Request Summary), asked once in the new thread.
  const settled = ['The hero is the big picture at the top of the home page.'];
  const round = (audience: 'requester' | 'project-manager') => ({
    ...answer,
    intake: { request: true, channels: ['web-design'], why: WHY, round: { audience, questions: [{ text: 'Which blue should the hero be?', recommended: 'The blue already used for the buttons.' }] }, settled },
  });
  for (const [who, told] of [
    ['the Requester', 'One question so I get this right.'],
    ['the Project Manager', 'This needs one answer from the Project Manager first.'],
  ] as const) {
    test(`two-step flow: a move that stopped before its round for ${who} asks round 1 once, in the new thread, with its settled answers`, () => {
      const dir = setUp({ ...world(), fail: [{ match: 'slack chat.getPermalink', times: 1 }] }, round(who === 'the Requester' ? 'requester' : 'project-manager'));
      try {
        apply(dir, { TICKET: '500', MODE: 'intake' });
        liftStop(dir);
        const again = apply(dir, { TICKET: '500', MODE: 'intake' });
        expect(again.status, again.out).toBe(0);
        const w = again.world;
        expect(reposts(w)).toHaveLength(1);
        const newThread = '1765200000.000001';
        expect(inThread(w, told).map((s) => s.thread)).toEqual([newThread]);
        expect(w.slack.filter((s) => s.thread === newThread)).toHaveLength(2); // the why, then the round
        const state = parseState(w.issues[500].body)!;
        expect(state.stage).toBe(who === 'the Requester' ? 'question' : 'pm-question');
        expect(state.rounds, 'the stopped move asked no round, so this is round 1').toBe(1);
        expect(state.settled).toEqual(settled);
        expect(w.issues[500].labels.map((l) => l.name)).toContain('needs-info');
        expect(w.comments['500'].filter((c) => c.includes('<!-- coordinator: moved'))).toHaveLength(1);
        expect(w.comments['500'].filter((c) => c.includes('Round 1 of at most'))).toHaveLength(1);
        expect(readSteps(w.issues[500].body).move?.done).toContain('comment');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }

  test("two-step flow: a round refused by Slack after the move stops the run with needs-human, the move kept done", () => {
    // The repost, the why and the old thread's link go through; the round's post is refused.
    const dir = setUp({ ...world(), fail: [{ match: 'slack chat.postMessage', times: 1, after: 3 }] }, round('requester'));
    try {
      const first = apply(dir, { TICKET: '500', MODE: 'intake' });
      const w = first.world;
      expect(w.issues[500].labels.map((l) => l.name), first.out).toContain('needs-human');
      expect(w.comments['500'].at(-1)).toContain('applying the intake failed');
      expect(reposts(w)).toHaveLength(1);
      expect(readSteps(w.issues[500].body).move?.done).toContain('comment');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('two-step flow: a later round refused by Slack stops the run with needs-human, never a silent red run', () => {
    const w0 = world();
    w0.issues![500].body = withState(requestBody(record(), CHANNELS), { stage: 'question', n: 0, items: [], rounds: 1 });
    const dir = setUp({ ...w0, fail: [{ match: 'slack chat.postMessage', times: 1 }] }, round('requester'));
    try {
      const first = apply(dir, { TICKET: '500', MODE: 'intake' });
      expect(first.world.issues[500].labels.map((l) => l.name), first.out).toContain('needs-human');
      expect(first.world.comments['500'].at(-1)).toContain('applying the intake failed');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("two-step flow: a later round on a moved request never reposts it, and counts on from the move's round", () => {
    const dir = setUp({ ...world(), fail: [{ match: 'slack chat.getPermalink', times: 1 }] }, round('requester'));
    try {
      apply(dir, { TICKET: '500', MODE: 'intake' });
      liftStop(dir);
      apply(dir, { TICKET: '500', MODE: 'intake' });
      // The Requester answered round 1 in the new thread: the next intake posts the Request Summary there, nothing else.
      writeFileSync(join(dir, 'answer.json'), JSON.stringify(answer));
      const next = apply(dir, { TICKET: '500', MODE: 'intake' });
      expect(next.status, next.out).toBe(0);
      const w = next.world;
      expect(reposts(w)).toHaveLength(1);
      expect(inThread(w, 'carry on there')).toHaveLength(1);
      expect(w.comments['500'].filter((c) => c.includes('<!-- coordinator: moved'))).toHaveLength(1);
      const state = parseState(w.issues[500].body)!;
      expect(state).toMatchObject({ stage: 'summary', n: 1, rounds: 1, settled });
      expect(w.slack.filter((s) => s.thread === '1765200000.000001')).toHaveLength(3); // the why, round 1, the Request Summary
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

test.describe('#947: a late split that stopped midway is safe to run again', () => {
  const REQUEST = 700;
  const BODY = '## What to build\n\nChange it.\n\n## Settled decisions\n\n- As asked.\n\n## Acceptance criteria\n\n- [ ] Done\n';
  const record: RequestRecord = {
    channel: id('web-content'),
    thread: '1765100000.000100',
    user: 'U0CQALB9XJM',
    name: 'Jagpal',
    files: [],
    first: { channel: id('web-content'), thread: '1765100000.000100' },
    words: 'Change the hero words',
  };
  const ITEMS = [{ page: 'Home page', change: 'The hero heading changes, and its button too.', same: 'The picture.' }];
  const state: IntakeState = { stage: 'confirmed', n: 2, items: ITEMS, late: true, prior: { n: 1, items: [{ page: 'Home page', change: 'The hero heading changes.', same: 'The picture and the button.' }] } };
  const child = (n: number, labels: string[]) => ({ number: n, id: n + 1000, title: `Old ${n}`, state: 'open', user: { login: BOT }, labels: labels.map((name) => ({ name })), body: 'Old ticket' });
  const world = (childLabels: string[]): Partial<World> => ({
    issues: {
      [REQUEST]: { number: REQUEST, id: REQUEST + 1000, title: 'Slack request from Jagpal', state: 'open', user: { login: RECORDS }, labels: [{ name: 'slack-request' }], body: withState(requestBody(record, CHANNELS), state) },
      701: child(701, ['role:content-writer', ...childLabels]),
      702: child(702, ['role:content-writer', 'ready-for-agent']),
    },
    subs: { [REQUEST]: [701, 702] },
  });
  const ticket = (key: string) => ({ key, role: 'content-writer', title: `Hero ${key}`, body: BODY, blockedBy: [], sentBack: 0, change: 'content' });
  const answer = { action: 'split', summary: 'The hero heading and its button.', tickets: [ticket('heading'), ticket('button')] };
  const opened = (w: World) => (w.subs[REQUEST] ?? []).filter((n) => n >= 600 && n < 700).map((n) => w.issues[n]);
  const live = (w: World) => Object.values(w.issues).filter((i) => i.number >= 600 && i.number < 700 && i.state === 'open');

  function runTwice(childLabels: string[], fail: Fail) {
    const dir = setUp({ ...world(childLabels), fail: [fail] }, answer);
    try {
      const first = apply(dir, { TICKET: String(REQUEST), MODE: 'split' });
      // A split that fails is a red apply run; running it again is the retry.
      expect(first.status, first.out).not.toBe(0);
      expect(parseState(first.world.issues[REQUEST].body)?.late, 'late stays until the split finishes').toBe(true);
      const again = apply(dir, { TICKET: String(REQUEST), MODE: 'split' });
      expect(again.status, again.out).toBe(0);
      return again.world;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const finished = (w: World) => {
    const body = w.issues[REQUEST].body;
    expect(parseState(body)?.late).toBeUndefined();
    expect(parseState(body)?.prior).toBeUndefined();
    expect(readSteps(body)).toEqual({});
    expect(w.comments[String(REQUEST)].filter((c) => c.includes('<!-- coordinator: late-split'))).toHaveLength(1);
    expect(w.slack.filter((s) => s.method === 'chat.postMessage' && s.thread === record.thread)).toHaveLength(1);
  };

  for (const [where, fail] of [
    ['opening a replacement (its sub-issue link refused)', { match: `POST /issues/${REQUEST}/sub_issues`, times: 1, after: 1 }],
    ['labelling the replacements ready', { match: 'POST /issues/601/labels', times: 1 }],
    ["telling an old ticket what replaced it", { match: 'POST /issues/702/comments', times: 1 }],
    ['the comment on the request', { match: `POST /issues/${REQUEST}/comments`, times: 1 }],
  ] as const) {
    test(`a rewrite that stopped at ${where} finishes once on a re-run`, () => {
      const w = runTwice(['ready-for-agent'], fail);
      for (const n of [701, 702]) {
        expect(w.issues[n].state).toBe('closed');
        expect(w.issues[n].state_reason).toBe('not_planned');
        expect(w.comments[String(n)].filter((c) => c.startsWith('Rewritten by Request Summary 2'))).toHaveLength(1);
      }
      // One set of replacements, ready; anything a stopped attempt left half made is closed, never started.
      expect(live(w).map((i) => i.title)).toEqual(['Hero heading', 'Hero button']);
      for (const i of live(w)) expect(i.labels.map((l) => l.name)).toContain('ready-for-agent');
      expect(opened(w).filter((i) => i.state === 'open')).toHaveLength(2);
      finished(w);
    });
  }

  test('an addition that stopped at the comment on the request opens its tickets once', () => {
    // 701 has started, so the change is added, blocked by the work being built.
    const w = runTwice(['in-progress'], { match: `POST /issues/${REQUEST}/comments`, times: 1 });
    expect(w.issues[701].state).toBe('open');
    expect(w.issues[702].state).toBe('open');
    expect(live(w).map((i) => i.title)).toEqual(['Hero heading', 'Hero button']);
    for (const i of live(w)) expect(w.blockedBy[String(i.number)]).toEqual([701]);
    finished(w);
  });

  test('two-step flow: a late change grilled in rounds keeps its rounds and settled answers once the stopped split finishes', () => {
    const settledLines = ['The button keeps its colour.', 'Only the home page changes.'];
    const grilled: IntakeState = { ...state, rounds: 2, settled: settledLines };
    const w0 = world(['ready-for-agent']);
    w0.issues![REQUEST].body = withState(requestBody(record, CHANNELS), grilled);
    const dir = setUp({ ...w0, fail: [{ match: 'POST /issues/601/labels', times: 1 }] }, answer);
    try {
      const first = apply(dir, { TICKET: String(REQUEST), MODE: 'split' });
      expect(first.status, first.out).not.toBe(0);
      const again = apply(dir, { TICKET: String(REQUEST), MODE: 'split' });
      expect(again.status, again.out).toBe(0);
      const w = again.world;
      finished(w);
      const after = parseState(w.issues[REQUEST].body)!;
      expect(after).toMatchObject({ stage: 'confirmed', n: 2, rounds: 2, settled: settledLines });
      expect(live(w)).toHaveLength(2);
      for (const i of live(w)) for (const line of settledLines) expect(i.body).toContain(`- ${line}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("two-step flow: a newer late change confirmed after a stopped split closes what the stopped one half opened, and leaves it out of its plan", () => {
    const dir = setUp({ ...world(['ready-for-agent']), fail: [{ match: 'POST /issues/601/labels', times: 1 }] }, answer);
    try {
      apply(dir, { TICKET: String(REQUEST), MODE: 'split' });
      // Before anyone re-ran it, a later reply was judged an addition and Request Summary 3 was confirmed.
      const file = join(dir, 'world.json');
      const w0 = JSON.parse(readFileSync(file, 'utf8')) as World;
      const s0 = parseState(w0.issues[REQUEST].body)!;
      w0.issues[REQUEST].body = withState(w0.issues[REQUEST].body, { ...s0, n: 3, prior: { n: 2, items: ITEMS } });
      writeFileSync(file, JSON.stringify(w0));
      const again = apply(dir, { TICKET: String(REQUEST), MODE: 'split' });
      expect(again.status, again.out).toBe(0);
      const w = again.world;
      for (const n of [600, 601]) expect([w.issues[n].state, w.issues[n].state_reason]).toEqual(['closed', 'not_planned']);
      expect(live(w).map((i) => i.title)).toEqual(['Hero heading', 'Hero button']);
      for (const i of live(w)) expect(w.blockedBy[String(i.number)] ?? []).not.toContain(600);
      finished(w);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('two-step flow: Cancel request pressed between a stopped late split and its re-run splits nothing more', () => {
    const dir = setUp({ ...world(['ready-for-agent']), fail: [{ match: 'POST /issues/601/labels', times: 1 }] }, answer);
    try {
      apply(dir, { TICKET: String(REQUEST), MODE: 'split' });
      // The Requester pressed Cancel request: the slack job wrote the cancelled state (carried() keeps late).
      const file = join(dir, 'world.json');
      const w0 = JSON.parse(readFileSync(file, 'utf8')) as World;
      const s0 = parseState(w0.issues[REQUEST].body)!;
      w0.issues[REQUEST].body = withState(w0.issues[REQUEST].body, { ...s0, stage: 'cancelled' });
      const before = Object.keys(w0.issues).length;
      writeFileSync(file, JSON.stringify(w0));
      const again = apply(dir, { TICKET: String(REQUEST), MODE: 'split' });
      const w = again.world;
      expect(Object.keys(w.issues)).toHaveLength(before);
      expect(w.comments[String(REQUEST)].filter((c) => c.includes('<!-- coordinator: late-split'))).toHaveLength(0);
      expect(w.comments[String(REQUEST)].at(-1)).toContain("isn't confirmed, so nothing was split");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a ticket a stopped attempt opened and that has since started stops the re-run for a person', () => {
    const dir = setUp({ ...world(['ready-for-agent']), fail: [{ match: 'POST /issues/601/labels', times: 1 }] }, answer);
    try {
      apply(dir, { TICKET: String(REQUEST), MODE: 'split' });
      // 600 got its ready label before the stop, and the dispatcher started it.
      const file = join(dir, 'world.json');
      const w0 = JSON.parse(readFileSync(file, 'utf8')) as World;
      w0.issues[600].labels.push({ name: 'in-progress' });
      writeFileSync(file, JSON.stringify(w0));
      const again = apply(dir, { TICKET: String(REQUEST), MODE: 'split' });
      const w = again.world;
      expect(w.issues[REQUEST].labels.map((l) => l.name)).toContain('needs-human');
      expect(w.comments[String(REQUEST)].at(-1)).toContain('#600, which it opened, has started');
      expect(w.issues[600].state).toBe('open');
      expect(Object.keys(w.issues).filter((n) => Number(n) >= 600 && Number(n) < 700)).toHaveLength(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
