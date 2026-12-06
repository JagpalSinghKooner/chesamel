import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { autoMergeOffStep, autoMergeOffTarget, type LabelEvent } from '../.github/agents/auto-merge-off-rules.ts';

// #286: `needs-human` added to an `agent-pr` pull request turns its auto-merge
// off again, whoever adds it. The rules, status.yml's job, and the runner
// (auto-merge-off.ts) against a stand-in GitHub API.

const labelled = (label: string, prLabels: string[], action = 'labeled'): LabelEvent => ({
  action,
  label: { name: label },
  pull_request: { number: 501, labels: prLabels.map((name) => ({ name })) },
});

test.describe('autoMergeOffTarget (#286)', () => {
  test('needs-human added to an agent-pr pull request is a target', () => {
    expect(autoMergeOffTarget('pull_request_target', labelled('needs-human', ['agent-pr', 'needs-human']))).toBe(501);
  });

  test('another label, a removal, or another event is not', () => {
    expect(autoMergeOffTarget('pull_request_target', labelled('needs-info', ['agent-pr']))).toBeNull();
    expect(autoMergeOffTarget('pull_request_target', labelled('needs-human', ['agent-pr'], 'unlabeled'))).toBeNull();
    expect(autoMergeOffTarget('issues', labelled('needs-human', ['agent-pr']))).toBeNull();
    expect(autoMergeOffTarget('pull_request_target', { action: 'labeled', label: { name: 'needs-human' } })).toBeNull();
  });

  test("a pull request that isn't agent-pr (the Project Manager's own) is left alone", () => {
    expect(autoMergeOffTarget('pull_request_target', labelled('needs-human', ['needs-human']))).toBeNull();
  });
});

test.describe('autoMergeOffStep (#286)', () => {
  test('auto-merge on: turn it off', () => {
    expect(autoMergeOffStep(501, { enabledAt: '2026-12-03T10:00:00Z' }).action).toBe('disable');
  });

  test('auto-merge not on: a notice, nothing to do', () => {
    const step = autoMergeOffStep(501, null);
    expect(step.action).toBe('none');
    expect(step.message).toMatch(/^::notice::Auto-merge isn't on for #501/);
  });

  test('a merged or closed pull request: a notice, nothing to do', () => {
    expect(autoMergeOffStep(501, { enabledAt: 'x' }, 'MERGED').action).toBe('none');
    expect(autoMergeOffStep(501, null, 'CLOSED').message).toMatch(/^::notice::/);
  });
});

test.describe("status.yml's auto-merge-off job (#286)", () => {
  const text = readFileSync('.github/workflows/status.yml', 'utf8');
  const workflow = parse(text);
  const job = workflow.jobs['auto-merge-off'];

  test('rides the labeled event status.yml already has: no new trigger', () => {
    expect(workflow.on.pull_request_target.types).toContain('labeled');
    expect(job.if).toContain("github.event_name == 'pull_request_target'");
    expect(job.if).toContain("github.event.action == 'labeled'");
    expect(job.if).toContain("github.event.label.name == 'needs-human'");
    expect(job.if).toContain("contains(github.event.pull_request.labels.*.name, 'agent-pr')");
  });

  test("runs main's script with chesamel-bot's App token (Contents and Pull requests write), never the pull request's code", () => {
    // #308/#321: github.token was refused (run 47205435687), so the job mints chesamel-bot's token.
    expect(job.permissions).toEqual({});
    expect(job.environment).toBe('agents');
    const mint = job.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/create-github-app-token'));
    expect(Object.keys(mint.with).filter((k) => k.startsWith('permission-')).sort()).toEqual(['permission-contents', 'permission-pull-requests']);
    const checkout = job.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/checkout'));
    expect(checkout.with.ref).toBe('main');
    expect(checkout.with['persist-credentials']).toBe(false);
    const run = job.steps.find((s: { run?: string }) => s.run);
    expect(run.run).toBe('node .github/agents/auto-merge-off.ts');
    expect(run.env.GITHUB_TOKEN).toBe('${{ steps.token.outputs.token }}');
    expect(text).not.toMatch(/github\.event\.pull_request\.head/);
  });

  test("the status job is unchanged: its own token still writes Issues only", () => {
    expect(workflow.jobs.status.permissions).toEqual({});
    const mint = workflow.jobs.status.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/create-github-app-token'));
    expect(Object.keys(mint.with).filter((k) => k.startsWith('permission-'))).toEqual(['permission-issues']);
  });
});

// Every site that adds needs-human to a pull request uses chesamel-bot's App
// token, so its label fires the labeled event. A github.token label would not.
test('every script that labels a pull request needs-human runs with the App token', () => {
  const sites = [
    { script: 'report.ts', workflows: ['role-developer.yml', 'role-content-writer.yml', 'role-seo-specialist.yml', 'role-harness-developer.yml'] },
    { script: 'verdict.ts', workflows: ['review.yml'] },
  ];
  for (const { script, workflows } of sites) {
    expect(readFileSync(`.github/agents/${script}`, 'utf8')).toMatch(/labels: \[NEEDS_HUMAN\]/);
    for (const file of workflows) {
      const jobs = Object.values(parse(readFileSync(`.github/workflows/${file}`, 'utf8')).jobs) as { steps?: { run?: string; env?: Record<string, string> }[] }[];
      const steps = jobs.flatMap((j) => j.steps ?? []).filter((s) => s.run === `node .github/agents/${script}`);
      expect(steps.length, `${file} runs ${script}`).toBeGreaterThan(0);
      for (const s of steps) expect(s.env?.GITHUB_TOKEN, `${file}: ${script}`).toBe('${{ steps.token.outputs.token }}');
    }
  }
});

interface World {
  autoMerge: boolean;
  state?: string;
  mutationFails?: boolean;
  offAfterFailure?: boolean;
}

/** Runs auto-merge-off.ts with a stand-in fetch and returns its exit code, output and GraphQL calls. */
function runScript(event: LabelEvent, world: World, eventName = 'pull_request_target') {
  const dir = mkdtempSync(join(tmpdir(), 'auto-merge-off-'));
  try {
    const log = join(dir, 'calls.log');
    const eventPath = join(dir, 'event.json');
    writeFileSync(eventPath, JSON.stringify(event));
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const world = ${JSON.stringify(world)};
let reads = 0;
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  appendFileSync(${JSON.stringify(log)}, (body.query.startsWith('mutation') ? 'mutation' : 'query') + '\\n');
  const json = (data) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
  if (body.query.startsWith('mutation')) {
    return world.mutationFails ? json({ errors: [{ message: 'Resource not accessible by integration' }] }) : json({ data: { disablePullRequestAutoMerge: { pullRequest: { number: 501 } } } });
  }
  reads++;
  const on = world.autoMerge && !(reads > 1 && world.offAfterFailure);
  return json({ data: { repository: { pullRequest: { id: 'PR_1', state: world.state ?? 'OPEN', autoMergeRequest: on ? { enabledAt: 'x' } : null } } } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve('.github/agents/auto-merge-off.ts')], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', GITHUB_EVENT_NAME: eventName, GITHUB_EVENT_PATH: eventPath },
      encoding: 'utf8',
    });
    let calls: string[] = [];
    try {
      calls = readFileSync(log, 'utf8').trim().split('\n');
    } catch {
      calls = [];
    }
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe('auto-merge-off.ts (#286)', () => {
  const event = labelled('needs-human', ['agent-pr', 'needs-human']);

  test('auto-merge on: turns it off', () => {
    const r = runScript(event, { autoMerge: true });
    expect(r.status, r.out).toBe(0);
    expect(r.calls).toEqual(['query', 'mutation']);
    expect(r.out).toContain('Auto-merge off for #501');
  });

  test('auto-merge not on: a notice, exit 0, no mutation', () => {
    const r = runScript(event, { autoMerge: false });
    expect(r.status, r.out).toBe(0);
    expect(r.calls).toEqual(['query']);
    expect(r.out).toContain("::notice::Auto-merge isn't on for #501");
  });

  test('turned off in between: the failed mutation is harmless', () => {
    const r = runScript(event, { autoMerge: true, mutationFails: true, offAfterFailure: true });
    expect(r.status, r.out).toBe(0);
    expect(r.calls).toEqual(['query', 'mutation', 'query']);
    expect(r.out).toContain('::notice::');
  });

  test('still on after a failed mutation: the run fails, so it shows', () => {
    const r = runScript(event, { autoMerge: true, mutationFails: true });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain('Resource not accessible by integration');
  });

  test('not an agent-pr pull request: no GitHub call', () => {
    const r = runScript(labelled('needs-human', ['needs-human']), { autoMerge: true });
    expect(r.status, r.out).toBe(0);
    expect(r.calls).toEqual([]);
  });
});
