// Follows the canaries after a merge that changed how agents run (#1290,
// ADR-0020 decisions 1 and 4): dispatcher.yml's canary-watch job runs this on
// kind `canary`, as chesamel-bot. A plain script, no model. Rules in
// canary-hold.ts.
//
// Every 2 minutes it reads main's newest system merge and its canary checks
// (readCanaryState()), until watchStep() says:
// - `wake`: both passed, so the fill runs again (kind `freed`);
// - `breaker`: one failed, or 30 minutes passed with no result: it opens one
//   `breaker` issue (labelled `breaker` and `needs-human`) naming the merge,
//   its pull request and the failed run, then posts one #web-pm message
//   linking them, with Undo for that pull request (#1293, agent-undo.ts).
//   A Slack error is a warning: the issue's @mention stays;
// - `stop`: no system merge, or a breaker issue for this merge exists already
//   (open or closed), so it never opens or posts twice.
// The job's concurrency group cancels an earlier watch when a later merge's
// starts: the later merge supersedes the earlier one's pending canary.
//
// Tokens: GITHUB_TOKEN is chesamel-bot's (main's commits, the breaker issue,
// the wake); JOB_TOKEN the job's own (checks: read), for the check runs.
//
//   GITHUB_TOKEN=… JOB_TOKEN=… GITHUB_REPOSITORY=owner/repo SLACK_BOT_TOKEN=… node .github/agents/canary-watch.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { BREAKER } from './engine.ts';
import { HttpError, all, api, dispatch, post, repo, type Issue } from './github.ts';
import { postToSlack } from './slack.ts';
import { fetchWithLimit } from './rate-limit.ts';
import { pullOfSubject } from './security-events.ts';
import { breakerMessage } from './agent-undo.ts';
import { CANARY_WAIT_MINUTES, breakerIssue, breakerOpenedFor, breakerText, passedPayload, readCanaryState, watchStep } from './canary-hold.ts';

const env = (k: string) => process.env[k] ?? '';
const log: string[] = [];
const say = (line: string) => {
  console.log(line);
  log.push(line);
};
const runUrl = `${env('GITHUB_SERVER_URL') || 'https://github.com'}/${repo}/actions/runs/${env('GITHUB_RUN_ID')}`;
/** Between looks. The canaries take minutes, so this spends few calls. */
const POLL_MS = Number(env('CANARY_POLL_MS') || 120_000);
/** Looks at most: past the 30 minutes, with room for a canary that recorded late. */
const MAX_LOOKS = Math.ceil(((CANARY_WAIT_MINUTES + 10) * 60_000) / Math.max(POLL_MS, 1)) + 1;

/** A read with the job's own token (checks: read), for the check runs: chesamel-bot's token here holds no Checks. */
async function jobRead<T>(path: string): Promise<T> {
  const res = await fetchWithLimit(`https://api.github.com/repos/${repo}${path}`, {
    headers: { authorization: `Bearer ${env('JOB_TOKEN')}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
  });
  if (!res.ok) throw new Error(`GET ${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

/** Check runs with the job token; main's commits with chesamel-bot's. */
const get = <T>(path: string): Promise<T> => (path.includes('/check-runs') ? jobRead<T>(path) : api<T>(path));

async function openBreaker(state: Extract<Awaited<ReturnType<typeof readCanaryState>>, { state: 'failed' }>) {
  await post('/labels', { name: BREAKER, color: 'b60205', description: 'Holds the fill: a canary failed (#1290) or the circuit breaker tripped (#1292)' }).catch((e: HttpError) => {
    if (e.status !== 422) throw e; // it exists
  });
  const opened = await post<{ number: number }>('/issues', breakerIssue({ merge: state.merge, failed: state.failed, repo, run: runUrl }));
  say(`Opened breaker #${opened.number} for ${state.merge.sha.slice(0, 7)}: ${state.failed.map((f) => `${f.role} ${f.why}`).join(', ')}`);
  try {
    const channels = (JSON.parse(readFileSync('.github/policy/channels.json', 'utf8')) as { channels: { id: string; kind: string }[] }).channels;
    const channel = channels.find((c) => c.kind === 'project-manager')?.id;
    if (!channel) throw new Error('channels.json has no project-manager channel (#web-pm)');
    // #1293: with Undo for the merge's pull request, when it names one (agent-undo.ts).
    const text = breakerText({ issue: opened.number, merge: state.merge, failed: state.failed, repo });
    await postToSlack({ channel, ...breakerMessage({ text, issue: opened.number, pull: pullOfSubject(state.merge.subject), sha: state.merge.sha }) }, env('SLACK_BOT_TOKEN'));
    say('Told #web-pm once');
  } catch (e) {
    say(`::warning::#web-pm: couldn't post breaker #${opened.number}: ${(e as Error).message}`);
  }
}

async function main() {
  for (let look = 1; look <= MAX_LOOKS; look++) {
    const state = await readCanaryState(get, new Date());
    const opened = state.state === 'failed' ? breakerOpenedFor(await all<Issue>(`/issues?state=all&labels=${BREAKER}`, 300), state.merge.sha) : false;
    const step = watchStep(state, opened);
    if (step.do === 'wait') {
      if (look === 1 && state.state === 'pending') say(`Waiting for ${state.missing.join(' and ')} on ${state.merge.sha.slice(0, 7)}, until ${state.until}`);
      await new Promise((r) => setTimeout(r, POLL_MS));
      continue;
    }
    if (step.do === 'stop') return say(`Stopped: ${step.why}`);
    if (step.do === 'wake' && state.state === 'passed') {
      await dispatch(passedPayload(state.merge));
      return say(`Both canaries passed for ${state.merge.sha.slice(0, 7)}: the fill runs again`);
    }
    if (step.do === 'breaker' && state.state === 'failed') return openBreaker(state);
  }
  throw new Error(`The canaries were still pending after ${MAX_LOOKS} looks`);
}

try {
  await main();
} finally {
  if (env('GITHUB_STEP_SUMMARY')) appendFileSync(env('GITHUB_STEP_SUMMARY'), `## Canary watch (#1290)\n\n${log.map((l) => `- ${l}`).join('\n')}\n`);
}
