import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { SECRETS } from '../.github/agents/apps.ts';
import {
  autoMergeOffTarget,
  isTicketBranch,
  noTicketPullRequestsMessage,
  ticketAutoMergeOffTarget,
  ticketPullRequests,
  type IssueLabelEvent,
  type OpenPull,
} from '../.github/agents/auto-merge-off-rules.ts';

// #308: `needs-human` added to a ticket turns auto-merge off on the ticket's
// open `agent-pr` pull requests (head branch `<n>-…`). #321: status.yml's
// `auto-merge-off` job runs with chesamel-bot's App token, not github.token.

const ticketLabelled = (label: string, action = 'labeled', extra: Partial<NonNullable<IssueLabelEvent['issue']>> = {}): IssueLabelEvent => ({
  action,
  label: { name: label },
  issue: { number: 308, ...extra },
});

const pull = (number: number, ref: string, labels: string[] = ['agent-pr'], state = 'open'): OpenPull => ({
  number,
  state,
  head: { ref },
  labels: labels.map((name) => ({ name })),
});

test.describe('ticketAutoMergeOffTarget (#308)', () => {
  test('needs-human added to a ticket is a target', () => {
    expect(ticketAutoMergeOffTarget('issues', ticketLabelled('needs-human'))).toBe(308);
  });

  test('another label, a removal, another event or a pull request is not', () => {
    expect(ticketAutoMergeOffTarget('issues', ticketLabelled('needs-info'))).toBeNull();
    expect(ticketAutoMergeOffTarget('issues', ticketLabelled('needs-human', 'unlabeled'))).toBeNull();
    expect(ticketAutoMergeOffTarget('pull_request_target', ticketLabelled('needs-human'))).toBeNull();
    expect(ticketAutoMergeOffTarget('issues', ticketLabelled('needs-human', 'labeled', { pull_request: {} }))).toBeNull();
    expect(ticketAutoMergeOffTarget('issues', { action: 'labeled', label: { name: 'needs-human' } })).toBeNull();
  });

  test("the pull request rule is unchanged: an issues event isn't its target", () => {
    expect(autoMergeOffTarget('issues', { action: 'labeled', label: { name: 'needs-human' }, pull_request: { number: 1, labels: [{ name: 'agent-pr' }] } })).toBeNull();
  });
});

test.describe('ticketPullRequests (#308)', () => {
  test("matches the ticket's branch '<n>-', never '<n>0-' or a shorter number", () => {
    expect(isTicketBranch(308, '308-ticket-needs-human')).toBe(true);
    expect(isTicketBranch(308, '3080-other')).toBe(false);
    expect(isTicketBranch(30, '308-ticket')).toBe(false);
    expect(isTicketBranch(308, '308')).toBe(false);
    expect(isTicketBranch(308, 'fix-308-x')).toBe(false);
    expect(ticketPullRequests(308, [pull(1, '308-a'), pull(2, '3080-b'), pull(3, '30-c'), pull(4, 'x-308-d')])).toEqual([1]);
  });

  test('only agent-pr pull requests', () => {
    expect(ticketPullRequests(308, [pull(1, '308-a', ['agent-pr', 'needs-human']), pull(2, '308-b', []), pull(3, '308-c', ['needs-human'])])).toEqual([1]);
  });

  test('closed pull requests are skipped; several open ones all count, lowest first', () => {
    expect(ticketPullRequests(308, [pull(9, '308-new'), pull(4, '308-old', ['agent-pr'], 'closed'), pull(5, '308-x')])).toEqual([5, 9]);
  });

  test('none open: a notice, never a failure', () => {
    expect(ticketPullRequests(308, [])).toEqual([]);
    expect(noTicketPullRequestsMessage(308)).toMatch(/^::notice::#308 has no open agent-pr pull request/);
  });
});

test.describe("status.yml's auto-merge-off job (#308, #321)", () => {
  const text = readFileSync('.github/workflows/status.yml', 'utf8');
  const workflow = parse(text);
  const job = workflow.jobs['auto-merge-off'];

  test('also runs on issues labeled needs-human, an event status.yml already has; the pull request path stays', () => {
    expect(workflow.on.issues.types).toContain('labeled');
    expect(job.if).toContain("github.event_name == 'issues'");
    expect(job.if).toMatch(/github\.event_name == 'issues' && github\.event\.action == 'labeled' &&\s+github\.event\.label\.name == 'needs-human'/);
    expect(job.if).toContain("github.event_name == 'pull_request_target' && github.event.action == 'labeled'");
    expect(job.if).toContain("contains(github.event.pull_request.labels.*.name, 'agent-pr')");
  });

  test('status.yml\'s Actions policy already allows the issues event', () => {
    const policies = JSON.parse(readFileSync('.github/actions-policies.json', 'utf8')) as {
      conditions: { workflow_path: { include: string[] } };
      rules: { parameters: { allowed_events: string[] } }[];
    }[];
    const status = policies.find((p) => p.conditions.workflow_path.include.includes('.github/workflows/status.yml'));
    expect(status?.rules[0].parameters.allowed_events).toContain('issues');
  });

  test("runs main's script with chesamel-bot's App token from the agents environment", () => {
    expect(job.environment).toBe('agents');
    expect(job.permissions).toEqual({});
    const mint = job.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/create-github-app-token'));
    expect(mint.id).toBe('token');
    const statusMint = workflow.jobs.status.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/create-github-app-token'));
    expect(mint.uses).toBe(statusMint.uses);
    // #465: the status job moved to chesamel-ops; this one stays on chesamel-bot (.github/agents/apps.ts).
    expect(mint.with['app-id']).toBe(SECRETS.bot.appId);
    expect(mint.with['private-key']).toBe(SECRETS.bot.privateKey);
    expect(mint.with['permission-pull-requests']).toBe('write');
    expect(mint.with['permission-issues']).toBeUndefined();
    const checkout = job.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/checkout'));
    expect(checkout.with.ref).toBe('main');
    expect(checkout.with['persist-credentials']).toBe(false);
    const run = job.steps.find((s: { run?: string }) => s.run);
    expect(run.run).toBe('node .github/agents/auto-merge-off.ts');
    expect(run.env.GITHUB_TOKEN).toBe('${{ steps.token.outputs.token }}');
    expect(JSON.stringify(job)).not.toContain('github.token');
    expect(text).not.toMatch(/github\.event\.pull_request\.head/);
  });

  test("the status job's token still writes Issues only", () => {
    const mint = workflow.jobs.status.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/create-github-app-token'));
    expect(Object.keys(mint.with).filter((k) => k.startsWith('permission-'))).toEqual(['permission-issues']);
    expect(workflow.jobs.status.permissions).toEqual({});
  });
});

interface World {
  pulls: OpenPull[];
  autoMerge: Record<number, boolean>;
  mutationFails?: number[];
}

/** Runs auto-merge-off.ts on an issues event with a stand-in fetch; returns its exit code, output and calls. */
function runTicket(event: IssueLabelEvent, world: World) {
  const dir = mkdtempSync(join(tmpdir(), 'auto-merge-off-ticket-'));
  try {
    const log = join(dir, 'calls.log');
    const eventPath = join(dir, 'event.json');
    writeFileSync(eventPath, JSON.stringify(event));
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const world = ${JSON.stringify(world)};
globalThis.fetch = async (url, init = {}) => {
  const json = (data) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
  if (!String(url).endsWith('/graphql')) {
    appendFileSync(${JSON.stringify(log)}, 'GET ' + new URL(url).pathname + new URL(url).search.replace(/&per_page.*/, '') + '\\n');
    return json(world.pulls);
  }
  const body = JSON.parse(init.body);
  if (body.query.startsWith('mutation')) {
    const n = Number(body.variables.id.slice(3));
    appendFileSync(${JSON.stringify(log)}, 'mutation ' + n + '\\n');
    if ((world.mutationFails ?? []).includes(n)) return json({ errors: [{ message: 'Resource not accessible by integration' }] });
    return json({ data: { disablePullRequestAutoMerge: { pullRequest: { number: n } } } });
  }
  const n = body.variables.n;
  appendFileSync(${JSON.stringify(log)}, 'query ' + n + '\\n');
  return json({ data: { repository: { pullRequest: { id: 'PR_' + n, state: 'OPEN', autoMergeRequest: world.autoMerge[n] ? { enabledAt: 'x' } : null } } } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', stub, resolve('.github/agents/auto-merge-off.ts')], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', GITHUB_EVENT_NAME: 'issues', GITHUB_EVENT_PATH: eventPath },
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

test.describe('auto-merge-off.ts on a ticket (#308)', () => {
  const event = ticketLabelled('needs-human');

  test("turns auto-merge off on the ticket's open agent-pr pull requests only", () => {
    const r = runTicket(event, {
      pulls: [pull(601, '308-ticket'), pull(602, '3080-other'), pull(603, '308-mine', []), pull(604, '308-again')],
      autoMerge: { 601: true, 602: true, 603: true, 604: false },
    });
    expect(r.status, r.out).toBe(0);
    expect(r.calls).toEqual(['GET /repos/owner/repo/pulls?state=open', 'query 601', 'mutation 601', 'query 604']);
    expect(r.out).toContain('Auto-merge off for #601');
    expect(r.out).toContain("::notice::Auto-merge isn't on for #604");
  });

  test('no open agent-pr pull request: a notice, exit 0', () => {
    const r = runTicket(event, { pulls: [pull(602, '3080-other')], autoMerge: {} });
    expect(r.status, r.out).toBe(0);
    expect(r.calls).toEqual(['GET /repos/owner/repo/pulls?state=open']);
    expect(r.out).toContain('::notice::#308 has no open agent-pr pull request');
  });

  test('still on after a failed mutation: tries the rest, then fails so it shows', () => {
    const r = runTicket(event, { pulls: [pull(601, '308-a'), pull(605, '308-b')], autoMerge: { 601: true, 605: true }, mutationFails: [601] });
    expect(r.status).not.toBe(0);
    expect(r.calls).toEqual(['GET /repos/owner/repo/pulls?state=open', 'query 601', 'mutation 601', 'query 601', 'query 605', 'mutation 605']);
    expect(r.out).toContain('Resource not accessible by integration');
    expect(r.out).toContain('Auto-merge off for #605');
  });

  test('another label: no GitHub call', () => {
    const r = runTicket(ticketLabelled('needs-info'), { pulls: [pull(601, '308-a')], autoMerge: { 601: true } });
    expect(r.status, r.out).toBe(0);
    expect(r.calls).toEqual([]);
  });
});
