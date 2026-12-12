import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import {
  AGENT_UNDO_ACTION,
  AGENT_UNDO_ROLE,
  agentUndoOf,
  agentUndoValue,
  breakerMessage,
  parseAgentUndoValue,
  revertArgs,
  undoBranch,
  undoPr,
  undoPrOf,
} from '../.github/agents/agent-undo';
import type { AgentUndoDeps } from '../.github/agents/agent-undo-run';
import { revertMerge } from '../.github/agents/agent-undo-git';
import { PM_ACTION, pmStep } from '../.github/agents/slack-pm';
import { trustedUndoOf } from '../.github/agents/slack-undo-mark';
import { UNDO_TICKET_MARK, undoTicketOf } from '../.github/agents/slack-undo';
import { RECORDS_LOGIN } from '../.github/agents/slack-approved';
import { prProblem } from '../.github/agents/harness-push-rules';
import { BOT, BREAKER, NEEDS_HUMAN } from '../.github/agents/engine';
import { breakerMark } from '../.github/agents/canary-hold';

// #1293 (ADR-0020 decision 5): Undo on a breaker's #web-pm item, pressed by
// the Project Manager, opens one pull request that exactly reverts the named
// merge, made with no model.

const SHA = 'a'.repeat(40);
const THREAD = '1765500000.000100';

/**
 * agent-undo-run.ts and slack-pm-receive.ts import github.ts, which throws at
 * load without GITHUB_REPOSITORY and GITHUB_TOKEN (CI's test job has neither),
 * so they load here, after both are set, as site-agents-redact.spec.ts does.
 */
async function slackJobModules() {
  process.env.GITHUB_REPOSITORY ??= 'o/r';
  process.env.GITHUB_TOKEN ??= 't';
  const run = await import('../.github/agents/agent-undo-run');
  const receive = await import('../.github/agents/slack-pm-receive');
  return { agentUndoPress: run.agentUndoPress, PM_BUTTONS: receive.PM_BUTTONS };
}

test.describe('the Undo button on the breaker item', () => {
  test('its value names the pull request, the merge commit and the breaker, and reads back', () => {
    const v = agentUndoValue({ pr: 1300, sha: SHA, breaker: 50 });
    expect(v).toBe(`1300:${SHA}:50`);
    expect(parseAgentUndoValue(v)).toEqual({ pr: 1300, sha: SHA, breaker: 50 });
    expect(parseAgentUndoValue(`1300:${SHA}`)).toBeNull();
    expect(parseAgentUndoValue(`1300:${SHA}:50:1`)).toBeNull();
  });

  test('the message carries one Undo when the merge names a pull request, none otherwise', () => {
    const m = breakerMessage({ text: 'Canary failed', issue: 50, pull: 1300, sha: SHA });
    const actions = m.blocks.find((b) => (b as { type: string }).type === 'actions') as { elements: { action_id: string; value: string }[] };
    expect(actions.elements).toHaveLength(1);
    expect(actions.elements[0].action_id).toBe(AGENT_UNDO_ACTION);
    expect(actions.elements[0].value).toBe(`1300:${SHA}:50`);
    expect(m.text).toContain('Press Undo');
    const none = breakerMessage({ text: 'Canary failed', issue: 50, pull: null, sha: SHA });
    expect(none.blocks.some((b) => (b as { type: string }).type === 'actions')).toBe(false);
  });

  test('the action is registered for the #web-pm receiver', async () => {
    const { PM_BUTTONS } = await slackJobModules();
    expect(PM_ACTION.agentUndo).toBe(AGENT_UNDO_ACTION);
    expect(typeof PM_BUTTONS[AGENT_UNDO_ACTION]).toBe('function');
  });

  test("another member's press is recorded only, so no handler runs", () => {
    const people = [
      { slack: 'UPM', name: 'Jag', kind: 'Project Manager' },
      { slack: 'UPRIYA', name: 'Priya', kind: 'Requester' },
    ];
    const payload = (user: string) => ({ message: '', slack: { channel: 'C', thread: THREAD, user, reply: false, action: { id: AGENT_UNDO_ACTION, value: `1300:${SHA}:50` } } });
    expect(pmStep(payload('UPRIYA'), people).do).toBe('ignore');
    expect(pmStep(payload('UPM'), people)).toEqual({ do: 'button', id: AGENT_UNDO_ACTION, value: `1300:${SHA}:50` });
  });
});

/** A stand-in for GitHub and the workflow start, remembering what was written. */
function fakes(o: { merged?: string | null; breakerBody?: string; breakerAuthor?: string } = {}) {
  const comments: { user: { login: string }; body: string }[] = [];
  const tickets: { number: number; title: string; body: string; labels: string[] }[] = [];
  const started: number[] = [];
  const said: string[] = [];
  const deps: AgentUndoDeps = {
    issue: async (n) =>
      n === 50
        ? ({ number: 50, title: 'Canary failed', state: 'open', user: { login: o.breakerAuthor ?? BOT }, body: o.breakerBody ?? `${breakerMark(SHA)}\n…`, labels: [{ name: BREAKER }, { name: NEEDS_HUMAN }] } as never)
        : null,
    pull: async (n) => (n === 1300 ? { number: 1300, title: 'Change how agents run', merged_at: '2026-12-12T08:00:00Z', merge_commit_sha: o.merged === undefined ? SHA : o.merged } : null),
    comments: async () => comments,
    pullsOf: async (t) => (t === 900 && started.length ? [901] : []),
    openTicket: async (t) => {
      tickets.push({ number: 900, ...t });
      return { number: 900 };
    },
    record: async (_pr, body) => {
      comments.push({ user: { login: RECORDS_LOGIN }, body });
    },
    start: async (t) => {
      started.push(t);
    },
  };
  const ctx = { say: async (t: string) => void said.push(t), here: { channel: 'C', thread: THREAD }, person: { name: 'Jag' } };
  return { deps, ctx, comments, tickets, started, said };
}

test.describe("the Project Manager's press (agent-undo-run.ts)", () => {
  test('opens one undo ticket for role:harness-developer, records the press and starts one no-model revert', async () => {
    const { agentUndoPress } = await slackJobModules();
    const f = fakes();
    await agentUndoPress(f.deps, f.ctx, `1300:${SHA}:50`);
    expect(f.tickets).toHaveLength(1);
    const t = f.tickets[0];
    expect(t.labels).toEqual([AGENT_UNDO_ROLE]);
    // #970's marker first, so the Policy check, the Approve item and "Undone, now live" treat it as an undo.
    expect(trustedUndoOf({ author: RECORDS_LOGIN, body: t.body })).toEqual({ pr: 1300, sha: SHA, thread: THREAD });
    expect(trustedUndoOf({ author: BOT, body: t.body })).toBeNull();
    expect(agentUndoOf(t.body)).toEqual({ breaker: 50 });
    expect(f.comments).toHaveLength(1);
    expect(f.comments[0].body.split('\n')[0]).toBe(UNDO_TICKET_MARK(900));
    expect(undoTicketOf(f.comments)).toBe(900);
    expect(f.started).toEqual([900]);
    expect(f.said.at(-1)).toContain('#900');
  });

  test('a second press opens no second ticket or run, and points to the pull request already opened', async () => {
    const { agentUndoPress } = await slackJobModules();
    const f = fakes();
    await agentUndoPress(f.deps, f.ctx, `1300:${SHA}:50`);
    await agentUndoPress(f.deps, f.ctx, `1300:${SHA}:50`);
    expect(f.tickets).toHaveLength(1);
    expect(f.started).toEqual([900]);
    expect(f.said.at(-1)).toContain('pull request #901');
  });

  test("a merge commit other than the item's, a breaker not chesamel-bot's, or one not naming the merge, opens nothing", async () => {
    const { agentUndoPress } = await slackJobModules();
    for (const o of [{ merged: 'b'.repeat(40) }, { breakerAuthor: 'someone' }, { breakerBody: `${breakerMark('c'.repeat(40))}\n` }, { merged: null }]) {
      const f = fakes(o);
      await agentUndoPress(f.deps, f.ctx, `1300:${SHA}:50`);
      expect(f.tickets, JSON.stringify(o)).toHaveLength(0);
      expect(f.started).toHaveLength(0);
      expect(f.said).toHaveLength(1);
    }
  });
});

// ---------------------------------------------------------------- the revert, on a throwaway repository

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'agent-undo-'));
  const git = (...args: string[]) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git('init', '-q', '-b', 'main');
  const commit = (file: string, text: string, msg: string) => {
    writeFileSync(join(dir, file), text);
    git('add', file);
    git('commit', '-q', '-m', msg);
    return git('rev-parse', 'HEAD');
  };
  return { dir, git, commit, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test.describe('revertMerge() (agent-undo-git.ts)', () => {
  test('an exact revert on its own branch: the tree is the one before the merge, apart from later work', () => {
    const r = repo();
    try {
      r.commit('a.txt', 'one\n', 'start');
      const merge = r.commit('a.txt', 'two\n', 'Change how agents run (#1300)');
      r.commit('b.txt', 'later\n', 'Later work (#1301)');
      const out = revertMerge({ sha: merge, branch: undoBranch(900, merge), cwd: r.dir });
      expect(out).toEqual({ ok: true, parents: 1 });
      expect(r.git('rev-parse', '--abbrev-ref', 'HEAD')).toBe(undoBranch(900, merge));
      expect(r.git('rev-list', '--count', 'main..HEAD')).toBe('1');
      expect(readFileSync(join(r.dir, 'a.txt'), 'utf8')).toBe('one\n');
      expect(readFileSync(join(r.dir, 'b.txt'), 'utf8')).toBe('later\n');
      // Only the merge's own change goes back.
      expect(r.git('diff', '--name-only', 'main', 'HEAD')).toBe('a.txt');
      expect(r.git('log', '-1', '--format=%s')).toBe('Revert "Change how agents run (#1300)"');
    } finally {
      r.done();
    }
  });

  test('a two-parent merge is reverted with -m 1', () => {
    expect(revertArgs(SHA, 1)).toEqual(['revert', '--no-edit', SHA]);
    expect(revertArgs(SHA, 2)).toEqual(['revert', '--no-edit', '-m', '1', SHA]);
    const r = repo();
    try {
      r.commit('a.txt', 'one\n', 'start');
      r.git('checkout', '-q', '-b', 'side');
      r.commit('c.txt', 'side\n', 'side work');
      r.git('checkout', '-q', 'main');
      r.git('merge', '-q', '--no-ff', '-m', 'Merge side (#1302)', 'side');
      const merge = r.git('rev-parse', 'HEAD');
      expect(revertMerge({ sha: merge, branch: undoBranch(900, merge), cwd: r.dir })).toEqual({ ok: true, parents: 2 });
      expect(existsSync(join(r.dir, 'c.txt'))).toBe(false);
    } finally {
      r.done();
    }
  });

  test('a conflict is aborted: back on main, no branch, nothing committed, and the files named', () => {
    const r = repo();
    try {
      r.commit('a.txt', 'one\n', 'start');
      const merge = r.commit('a.txt', 'two\n', 'Change how agents run (#1300)');
      const head = r.commit('a.txt', 'three\n', 'Later change to the same line (#1301)');
      const out = revertMerge({ sha: merge, branch: undoBranch(900, merge), cwd: r.dir });
      expect(out).toEqual({ ok: false, files: ['a.txt'] });
      expect(r.git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
      expect(r.git('rev-parse', 'HEAD')).toBe(head);
      expect(r.git('branch', '--list', undoBranch(900, merge))).toBe('');
      expect(r.git('status', '--porcelain')).toBe('');
    } finally {
      r.done();
    }
  });
});

test.describe("the revert's pull request", () => {
  test('names the reverted commit and the press record first, waits on the Project Manager, and opens through the push job', () => {
    const record = 'https://github.com/o/r/pull/1300#issuecomment-1';
    const pr = undoPr({ ticket: 900, title: 'Undo #1300: Change how agents run', pr: 1300, sha: SHA, parents: 1, record, breaker: 50 });
    expect(undoPrOf(pr.body)).toEqual({ sha: SHA, record });
    expect(prProblem(pr.title, pr.body, 900)).toBeNull();
    expect(pr.title).toBe('Undo #1300: Change how agents run (#900)');
    expect(pr.body).toContain('## For the Project Manager');
    expect(pr.body).toContain(`git revert --no-edit ${SHA}`);
    expect(pr.body).not.toMatch(/\b(close[sd]?|fix(e[sd])?|resolve[sd]?)\s+#\d/i);
  });
});

// ---------------------------------------------------------------- the scripts, with GitHub and Slack stubbed

interface Route {
  match: string;
  method?: string;
  body: unknown;
}

function runScript(script: string, routes: Route[], env: Record<string, string>, cwd: string) {
  const dir = mkdtempSync(join(tmpdir(), 'agent-undo-run-'));
  try {
    const log = join(dir, 'calls.log');
    writeFileSync(log, '');
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = init.method ?? 'GET';
  const path = url.host === 'slack.com' ? url.pathname : url.pathname.replace('/repos/o/r', '') + url.search;
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, path, body: init.body ? String(init.body) : '' }) + '\\n');
  if (url.host === 'slack.com') return new Response(JSON.stringify({ ok: true, ts: '1.2', channel: 'C' }), { status: 200, headers: { 'content-type': 'application/json' } });
  const r = routes.find((r) => path.startsWith(r.match) && (r.method ?? 'GET') === method) ?? { body: method === 'GET' ? [] : {} };
  return new Response(JSON.stringify(r.body), { status: 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve(script)], {
      cwd,
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'x', ...env },
      encoding: 'utf8',
      timeout: 30_000,
    });
    const calls = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { method: string; path: string; body: string });
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const ticketBody = (sha: string) => `<!-- slack-undo: pr=1300 sha=${sha} thread=${THREAD} -->\n<!-- agent-undo: breaker=50 -->\n## Parent\n`;
const writes = (calls: { method: string; path: string }[]) => calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`);

test.describe('agent-undo-revert.ts: the work job, no model', () => {
  const routes = (sha: string, author = RECORDS_LOGIN, recordBy = RECORDS_LOGIN): Route[] => [
    { match: '/issues/1300/comments', body: [{ user: { login: recordBy }, body: `${UNDO_TICKET_MARK(900)}\nPressed.`, html_url: 'https://github.com/o/r/pull/1300#issuecomment-7' }] },
    { match: '/issues/900', body: { number: 900, title: 'Undo #1300: Change how agents run', state: 'open', user: { login: author }, body: ticketBody(sha), labels: [{ name: AGENT_UNDO_ROLE }] } },
  ];

  test("reverts on its branch and leaves the pull request's files, writing nothing on GitHub", () => {
    const r = repo();
    try {
      r.commit('a.txt', 'one\n', 'start');
      const merge = r.commit('a.txt', 'two\n', 'Change how agents run (#1300)');
      const run = runScript('.github/agents/agent-undo-revert.ts', routes(merge), { TICKET: '900' }, r.dir);
      expect(run.status, run.out).toBe(0);
      expect(writes(run.calls)).toEqual([]);
      expect(r.git('rev-parse', '--abbrev-ref', 'HEAD')).toBe(undoBranch(900, merge));
      const body = readFileSync(join(r.dir, '.site-agent/pr.md'), 'utf8');
      expect(undoPrOf(body)).toEqual({ sha: merge, record: 'https://github.com/o/r/pull/1300#issuecomment-7' });
      expect(readFileSync(join(r.dir, '.site-agent/pr-title.txt'), 'utf8').trim()).toBe('Undo #1300: Change how agents run (#900)');
      expect(existsSync(join(r.dir, '.site-agent/comment.md'))).toBe(false);
      // The work job's bundle step then takes the revert as a build's commits (builder-push.ts pushMode()).
      r.git('update-ref', 'refs/remotes/origin/main', 'main');
      const b = spawnSync(process.execPath, [resolve('.github/agents/builder-push.ts'), 'bundle'], { cwd: r.dir, env: { PATH: process.env.PATH ?? '', TICKET: '900', MODE: 'undo' }, encoding: 'utf8' });
      expect(b.status, `${b.stdout}${b.stderr}`).toBe(0);
      expect(b.stdout).toContain('push=yes');
      expect(b.stdout).toContain(`branch=${undoBranch(900, merge)}`);
      expect(b.stdout).toContain('outbox=yes');
    } finally {
      r.done();
    }
  });

  test('a conflict pushes nothing: no pull request files, the comment and undo.json name the files', () => {
    const r = repo();
    try {
      r.commit('a.txt', 'one\n', 'start');
      const merge = r.commit('a.txt', 'two\n', 'Change how agents run (#1300)');
      r.commit('a.txt', 'three\n', 'Later (#1301)');
      const run = runScript('.github/agents/agent-undo-revert.ts', routes(merge), { TICKET: '900' }, r.dir);
      expect(run.status, run.out).toBe(0);
      expect(r.git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
      expect(existsSync(join(r.dir, '.site-agent/pr.md'))).toBe(false);
      expect(readFileSync(join(r.dir, '.site-agent/comment.md'), 'utf8')).toContain('`a.txt`');
      expect(JSON.parse(readFileSync(join(r.dir, '.site-agent/undo.json'), 'utf8'))).toEqual({ conflict: ['a.txt'] });
    } finally {
      r.done();
    }
  });

  test("a ticket chesamel-records didn't open, or no press record by chesamel-records, reverts nothing", () => {
    for (const [author, recordBy] of [[BOT, RECORDS_LOGIN], [RECORDS_LOGIN, BOT]]) {
      const r = repo();
      try {
        r.commit('a.txt', 'one\n', 'start');
        const merge = r.commit('a.txt', 'two\n', 'Change how agents run (#1300)');
        const run = runScript('.github/agents/agent-undo-revert.ts', routes(merge, author, recordBy), { TICKET: '900' }, r.dir);
        expect(run.status).not.toBe(0);
        expect(r.git('rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
        expect(r.git('branch', '--list', undoBranch(900, merge))).toBe('');
      } finally {
        r.done();
      }
    }
  });
});

test.describe('agent-undo-tell.ts: the push job tells the thread', () => {
  const issue = { number: 900, title: 'Undo #1300: x', state: 'open', user: { login: RECORDS_LOGIN }, body: ticketBody(SHA), labels: [] };

  test('a conflict comments on the breaker naming the files, tells the thread, and closes the undo ticket', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-undo-dir-'));
    try {
      writeFileSync(join(dir, 'undo.json'), JSON.stringify({ conflict: ['.github/agents/engine.ts'] }));
      const run = runScript('.github/agents/agent-undo-tell.ts', [{ match: '/issues/900', body: issue }], { TICKET: '900', DIR: dir, BRANCH: '', SLACK_BOT_TOKEN: 'xoxb' }, process.cwd());
      expect(run.status, run.out).toBe(0);
      expect(writes(run.calls)).toEqual(['POST /issues/50/comments', 'POST /api/chat.postMessage', 'PATCH /issues/900']);
      expect(JSON.parse(run.calls[1].body).body).toContain('`.github/agents/engine.ts`');
      const slack = JSON.parse(run.calls.find((c) => c.path.endsWith('chat.postMessage'))!.body);
      expect(slack.thread_ts).toBe(THREAD);
      expect(slack.text).toContain('`.github/agents/engine.ts`');
      expect(JSON.parse(run.calls.find((c) => c.method === 'PATCH')!.body)).toEqual({ state: 'closed', state_reason: 'not_planned' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a pull request opened: the thread is told its number, and nothing is written on GitHub', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-undo-dir-'));
    try {
      writeFileSync(join(dir, 'undo.json'), JSON.stringify({ conflict: [] }));
      const branch = undoBranch(900, SHA);
      const run = runScript('.github/agents/agent-undo-tell.ts', [{ match: '/pulls?state=open', body: [{ number: 901, head: { ref: branch } }] }, { match: '/issues/900', body: issue }], { TICKET: '900', DIR: dir, BRANCH: branch, SLACK_BOT_TOKEN: 'xoxb' }, process.cwd());
      expect(run.status, run.out).toBe(0);
      expect(writes(run.calls)).toEqual(['POST /api/chat.postMessage']);
      expect(JSON.parse(run.calls.find((c) => c.method === 'POST')!.body).text).toContain('pull request #901');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------- the workflow

test.describe('role-harness-developer.yml mode undo', () => {
  const wf = parse(readFileSync('.github/workflows/role-harness-developer.yml', 'utf8'));
  type Step = { name?: string; id?: string; uses?: string; if?: string; run?: string; env?: Record<string, string> };
  const work: Step[] = wf.jobs.work.steps;

  test('is a mode the workflow takes', () => {
    expect(wf.on.workflow_dispatch.inputs.mode.options).toContain('undo');
  });

  test('runs no model step: every claude-code-action step, and everything that only feeds the model, is skipped for an undo', () => {
    const model = work.filter((s) => s.uses?.startsWith('anthropics/claude-code-action'));
    expect(model.length).toBeGreaterThan(0);
    for (const s of model) expect(s.if, s.name).toContain("inputs.mode != 'undo'");
    for (const id of ['context', 'tools', 'model_started']) expect(work.find((s) => s.id === id)?.if, id).toContain("inputs.mode != 'undo'");
  });

  test('its work job runs the revert script, from main, before the bundle', () => {
    const i = work.findIndex((s) => s.id === 'revert');
    expect(work[i].if).toContain("inputs.mode == 'undo'");
    expect(work[i].run).toBe('node .github/agents/agent-undo-revert.ts');
    expect(work[i].env?.GITHUB_TOKEN).toBe('${{ github.token }}');
    const bundle = work.findIndex((s) => s.id === 'bundle');
    expect(bundle).toBeGreaterThan(i);
    expect(work[bundle].if).toContain("steps.revert.outcome == 'success'");
    // builder-push.ts bundles and opens an undo as a build (pushMode()).
    expect(readFileSync('.github/agents/builder-push.ts', 'utf8')).toContain("env('MODE') === 'undo' ? 'build'");
    expect(wf.jobs.work.steps.find((s: Step) => s.uses?.startsWith('actions/upload-artifact') && String((s as { with?: { path?: string } }).with?.path).includes('pr.md')).with.path).toContain('.site-agent/undo.json');
  });

  test('the existing push job opens its pull request, then tells the thread', () => {
    const push: Step[] = wf.jobs.push.steps;
    const outbox = push.findIndex((s) => s.id === 'outbox');
    const tell = push.findIndex((s) => s.run === 'node .github/agents/agent-undo-tell.ts');
    expect(tell).toBeGreaterThan(outbox);
    expect(push[tell].if).toContain("inputs.mode == 'undo'");
    // chesamel-maintainer's key is still minted in that one step only.
    expect(JSON.stringify(wf).match(/CHESAMEL_MAINTAINER_PRIVATE_KEY/g)).toHaveLength(1);
  });

  test("the slack job starts it with the job's own token", () => {
    const source = readFileSync('.github/agents/agent-undo-run.ts', 'utf8');
    expect(source).toContain("process.env.JOB_TOKEN");
    const dispatcher = parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8'));
    expect(dispatcher.jobs.slack.permissions).toEqual({ actions: 'write' });
  });
});
