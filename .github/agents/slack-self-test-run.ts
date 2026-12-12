// The Slack self-test's job (#1297): slack-self-test.yml runs this on a push
// to main that touches the Slack path. A plain script, no model; the rules
// are in slack-self-test.ts.
//
// Reads: the push event (GITHUB_EVENT_PATH), the files it changed with git
// (mergeFiles, #1357), channels.json, worker-deploy.yml's
// run on this commit with JOB_TOKEN (the job's own, actions: read), and the
// test message's thread with SLACK_BOT_TOKEN. Writes: the test message in
// #web-selftest and, on a failure, one message in #web-pm, both with
// SLACK_BOT_TOKEN; the signed test event to the relay (SLACK_RELAY_URL),
// signed with SLACK_SIGNING_SECRET. Nothing on GitHub.
//
//   GITHUB_EVENT_PATH=event.json GITHUB_REPOSITORY=owner/repo SLACK_SIGNING_SECRET=… SLACK_BOT_TOKEN=… SLACK_RELAY_URL=… JOB_TOKEN=… node .github/agents/slack-self-test-run.ts

import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { fetchWithLimit } from './rate-limit.ts';
import { postToSlack, slackForm } from './slack.ts';
import { parseChannels } from './slack-intake.ts';
import { mergeFiles, mergeOf, runSelfTest, touchesWorker, type SelfTestDeps, type SlackReply } from './slack-self-test.ts';

const env = (k: string) => process.env[k] ?? '';
const repo = env('GITHUB_REPOSITORY');
const runUrl = `${env('GITHUB_SERVER_URL') || 'https://github.com'}/${repo}/actions/runs/${env('GITHUB_RUN_ID')}`;
const lines: string[] = [];
const log = (line: string) => {
  console.log(line);
  lines.push(line);
};

const event = JSON.parse(readFileSync(env('GITHUB_EVENT_PATH'), 'utf8'));
const merge = mergeOf(event);
// #1357: from git, since the event's own lists came empty on #1348's merge.
const files = mergeFiles(event, (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
const token = env('SLACK_BOT_TOKEN');

const deps: SelfTestDeps = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  log,
  post: (m) => postToSlack(m, token),
  replies: async (channel, ts) => (await slackForm<{ messages?: SlackReply[] }>('conversations.replies', { channel, ts, limit: '50' }, token)).messages ?? [],
  send: async (url, raw, headers) => {
    const res = await fetch(url, { method: 'POST', headers, body: raw });
    await res.text().catch(() => '');
    return res.status;
  },
  deployState: async () => {
    const res = await fetchWithLimit(`https://api.github.com/repos/${repo}/actions/workflows/worker-deploy.yml/runs?head_sha=${merge.sha}&per_page=10`, {
      headers: { authorization: `Bearer ${env('JOB_TOKEN')}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
    });
    if (!res.ok) throw new Error(`worker-deploy.yml runs: ${res.status}`);
    const runs = ((await res.json()) as { workflow_runs: { status: string; conclusion: string | null }[] }).workflow_runs;
    if (!runs.length) return null;
    if (runs.some((r) => r.status !== 'completed')) return 'running';
    return runs[0].conclusion === 'success' ? 'success' : 'failure';
  },
};

let ok = false;
try {
  log(`Merge ${merge.sha.slice(0, 7)}: ${files.length} files changed${touchesWorker(files) ? ', the Worker among them' : ''}`);
  const result = await runSelfTest(
    {
      relayUrl: env('SLACK_RELAY_URL'),
      secret: env('SLACK_SIGNING_SECRET'),
      channels: parseChannels(readFileSync('.github/policy/channels.json', 'utf8')),
      merge,
      repo,
      runUrl,
      eventId: `EvSELFTEST-${env('GITHUB_RUN_ID')}-${env('GITHUB_RUN_ATTEMPT') || '1'}`,
      waitForDeploy: touchesWorker(files),
    },
    deps,
  );
  ok = result.ok;
  if (!result.ok) console.log(`::error::Slack self-test failed: ${result.why}${result.told ? '' : " (and #web-pm couldn't be told)"}`);
} finally {
  if (env('GITHUB_STEP_SUMMARY')) appendFileSync(env('GITHUB_STEP_SUMMARY'), `## Slack self-test (#1297)\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`);
}
if (!ok) process.exit(1);
