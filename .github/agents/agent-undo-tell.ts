// role-harness-developer.yml's push job in mode `undo` (#1293), after the
// outbox step: no model, chesamel-bot's token (Issues and Pull requests write,
// already the push job's) and SLACK_BOT_TOKEN. It reads the undo ticket again
// from GitHub (chesamel-records' and both markers, else it does nothing) and
// .site-agent/undo.json from the work job:
//
// - a conflict: the breaker issue gets a comment naming the files, the item's
//   thread in #web-pm is told, and the undo ticket closes (not planned);
// - a pull request opened: the item's thread is told its number.
//
// A Slack error is a warning: GitHub holds the record.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo TICKET=<n> BRANCH=<branch> DIR=<artifact dir> SLACK_BOT_TOKEN=… node .github/agents/agent-undo-tell.ts

import { existsSync, readFileSync } from 'node:fs';
import { all, api, post, type Issue } from './github.ts';
import { trustedUndoOf } from './slack-undo-mark.ts';
import { postToSlack } from './slack.ts';
import { AGENT_UNDO_REPLY, agentUndoOf, breakerConflictComment } from './agent-undo.ts';

const env = (k: string) => process.env[k] ?? '';
const ticket = Number(env('TICKET'));

/** The conflicting files the work job named, strings only. */
function conflictOf(dir: string): string[] {
  const file = `${dir}/undo.json`;
  if (!existsSync(file)) return [];
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as { conflict?: unknown };
  return Array.isArray(parsed.conflict) ? parsed.conflict.filter((f): f is string => typeof f === 'string').map((f) => f.slice(0, 300)) : [];
}

async function tellThread(thread: string, text: string) {
  try {
    const channels = (JSON.parse(readFileSync('.github/policy/channels.json', 'utf8')) as { channels: { id: string; kind: string }[] }).channels;
    const channel = channels.find((c) => c.kind === 'project-manager')?.id;
    if (!channel) throw new Error('channels.json has no project-manager channel (#web-pm)');
    await postToSlack({ channel, thread, text }, env('SLACK_BOT_TOKEN'));
    console.log(`Told the item's thread in #web-pm: ${text}`);
  } catch (e) {
    console.log(`::warning::#${ticket}: the item's thread in #web-pm couldn't be told: ${(e as Error).message}`);
  }
}

async function main() {
  const issue = await api<Issue>(`/issues/${ticket}`);
  const undo = issue.pull_request ? null : trustedUndoOf({ author: issue.user?.login, body: issue.body });
  const agent = agentUndoOf(issue.body);
  if (!undo || !agent) return console.log(`#${ticket} isn't an agent undo ticket: nothing to tell`);
  const files = conflictOf(env('DIR'));
  if (files.length) {
    await post(`/issues/${agent.breaker}/comments`, { body: breakerConflictComment({ pr: undo.pr, sha: undo.sha, ticket, files }) });
    await tellThread(undo.thread, AGENT_UNDO_REPLY.conflict(undo.pr, files));
    await post(`/issues/${ticket}`, { state: 'closed', state_reason: 'not_planned' }, 'PATCH');
    return console.log(`#${ticket}: the revert conflicted in ${files.join(', ')}; #${agent.breaker} told, ticket closed`);
  }
  const open = (await all<{ number: number; head: { ref: string } }>('/pulls?state=open', 500)).find((p) => p.head.ref === env('BRANCH'));
  if (!open) return console.log(`#${ticket}: no open pull request on ${env('BRANCH')} to tell about`);
  await tellThread(undo.thread, AGENT_UNDO_REPLY.opened(undo.pr, open.number));
}

await main();
