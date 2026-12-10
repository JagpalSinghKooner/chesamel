// The watchdog's check (#1295, ADR-0020): dispatcher.yml's `health` job runs
// this on every kind `health` the Slack relay Worker's timer sends, every 30
// minutes. A plain script, no model. The rules are in health-rules.ts.
//
// Reads: the open issues and blockers with GITHUB_TOKEN (chesamel-bot's, Issues
// read), and the Role workflows' runs with JOB_TOKEN (the job's own,
// actions: read; chesamel-bot's App has no Actions permission). Writes: the
// poke, `repository_dispatch` kind `freed` with chesamel-bot's token (Contents
// write is repository_dispatch's), and one #web-pm message with SLACK_BOT_TOKEN.
// The state between checks is HEALTH_STATE_DIR/state.json, kept in the Actions
// cache by the job; this sets the step output `save=true` when it changed.
//
//   GITHUB_TOKEN=… JOB_TOKEN=… SLACK_BOT_TOKEN=… GITHUB_REPOSITORY=owner/repo HEALTH_STATE_DIR=.health node .github/agents/health.ts

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { AWAITING_PM, IN_PROGRESS, READY, readNeededBlockers, roleWorkflow, type Ticket } from './engine.ts';
import { SLOT_ROLES } from './watch-rules.ts';
import { WAIT_WORKFLOW } from './usage-limit.ts';
import { fetchWithLimit } from './rate-limit.ts';
import { all, dispatch, labels, openBlockers, repo, type Issue } from './github.ts';
import { postToSlack } from './slack.ts';
import { HOLD_LABELS, findStalls, freedPayload, healthStep, readState, stallText, type HealthRun } from './health-rules.ts';

const env = (k: string) => process.env[k] ?? '';
const log: string[] = [];
const say = (line: string) => {
  console.log(line);
  log.push(line);
};
const runUrl = `${env('GITHUB_SERVER_URL') || 'https://github.com'}/${repo}/actions/runs/${env('GITHUB_RUN_ID')}`;
const stateDir = env('HEALTH_STATE_DIR') || '.health';
const stateFile = `${stateDir}/state.json`;

/** A read with the job's own token (actions: read). */
async function jobRead<T>(path: string): Promise<T | null> {
  const res = await fetchWithLimit(`https://api.github.com/repos/${repo}${path}`, {
    headers: { authorization: `Bearer ${env('JOB_TOKEN')}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET ${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

async function activeWorkflows(): Promise<Set<string>> {
  const res = await jobRead<{ workflows: { path: string; state: string }[] }>('/actions/workflows?per_page=100');
  return new Set((res?.workflows ?? []).filter((w) => w.state === 'active').map((w) => w.path.split('/').pop()!));
}

/** The newest 100 runs of each Role workflow (the Coordinator's for its refresh) and of the limit wait. */
async function recentRuns(): Promise<HealthRun[]> {
  const runs: HealthRun[] = [];
  for (const file of [...SLOT_ROLES.map(roleWorkflow), roleWorkflow('coordinator'), WAIT_WORKFLOW]) {
    const res = await jobRead<{ workflow_runs: { display_title: string; status: string; created_at: string; updated_at: string }[] }>(`/actions/workflows/${file}/runs?per_page=100`);
    for (const r of res?.workflow_runs ?? []) runs.push({ title: r.display_title, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at });
  }
  return runs;
}

function setOutput(name: string, value: string) {
  if (env('GITHUB_OUTPUT')) appendFileSync(env('GITHUB_OUTPUT'), `${name}=${value}\n`);
}

async function main() {
  const now = new Date();
  const before = readState(existsSync(stateFile) ? readFileSync(stateFile, 'utf8') : null);
  const open = (await all<Issue>('/issues?state=open', 1000)).filter((i) => !i.pull_request);
  const holds = open.filter((i) => labels(i).some((l) => (HOLD_LABELS as readonly string[]).includes(l))).map((i) => ({ number: i.number, labels: labels(i) }));
  const workflows = await activeWorkflows();
  // The same tickets the fill reads (dispatch.ts fill()), blockers only where they could change what starts.
  const tickets: Ticket[] = open
    .filter((i) => [READY, IN_PROGRESS, AWAITING_PM].some((l) => labels(i).includes(l)))
    .map((i) => ({ number: i.number, open: true, author: i.user?.login ?? '', labels: labels(i), openBlockers: [] }));
  if (!holds.length) await readNeededBlockers(tickets, workflows, null, openBlockers);
  const runs = holds.length ? [] : await recentRuns();
  const found = findStalls({ holds, tickets, workflows, runs, now });
  say(`Check: ${found.why}`);
  const step = healthStep(before, found.stalls, now);
  say(`Step: ${step.action} (${step.why})`);

  let after = step.state;
  if (step.action === 'poke') {
    const p = freedPayload(found.stalls);
    await dispatch(p);
    say(`Poked the fill: ${p.message}`);
  }
  if (step.action === 'post') {
    const channels = (JSON.parse(readFileSync('.github/policy/channels.json', 'utf8')) as { channels: { id: string; kind: string }[] }).channels;
    const channel = channels.find((c) => c.kind === 'project-manager')?.id;
    try {
      if (!channel) throw new Error("channels.json has no project-manager channel (#web-pm)");
      await postToSlack({ channel, text: stallText(found.stalls, { pokedAt: before!.poked, runUrl }) }, env('SLACK_BOT_TOKEN'));
      say('Told #web-pm once');
    } catch (e) {
      // Not told: the next check tries again.
      after = before;
      say(`::warning::#web-pm: couldn't post the stall: ${(e as Error).message}`);
    }
  }
  if (JSON.stringify(after) !== JSON.stringify(before)) {
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(stateFile, JSON.stringify(after));
    setOutput('save', 'true');
  }
}

try {
  await main();
} finally {
  if (env('GITHUB_STEP_SUMMARY')) appendFileSync(env('GITHUB_STEP_SUMMARY'), `## Watchdog (#1295)\n\n${log.map((l) => `- ${l}`).join('\n')}\n`);
}
