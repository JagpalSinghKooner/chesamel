// security-events.yml's script (#1170, ADR-0019 decision 10): one message in
// #web-pm for a security event GitHub sends this workflow. The rules and the
// messages are in security-events.ts. No GitHub API call and no App token:
// everything comes from the event (GITHUB_EVENT_PATH) and main's checkout.
// A Slack error, or no SLACK_BOT_TOKEN, is a warning, never a failed run.
//
// - MODE=merge, on a push to main: the files the push changed (`git diff
//   --name-only <before> <after>`, else the commit against its first parent,
//   else the event's own file lists), and a message when any is watched.
// - MODE=branch-protection, on `branch_protection_rule`: names the rule, what
//   happened to it and who did it.
//
//   MODE=merge GITHUB_EVENT_PATH=event.json GITHUB_REPOSITORY=o/r RUN_URL=… SLACK_BOT_TOKEN=… node .github/agents/security-events-run.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { branchProtectionAlert, mergeAlert, pullOfSubject } from './security-events.ts';
import { pmChannelOf } from './slack-pm.ts';
import { parseChannels } from './slack-intake.ts';
import { postToSlack } from './slack.ts';

const env = (k: string) => process.env[k] ?? '';
const say = (text: string) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n\n`);
};
const repo = env('GITHUB_REPOSITORY');
const run = env('RUN_URL');

/** One top-level message in #web-pm; never throws. */
async function tellPm(text: string) {
  const token = env('SLACK_BOT_TOKEN');
  if (!token) return say('::warning::#web-pm: no SLACK_BOT_TOKEN, so nothing was posted.');
  try {
    const channel = pmChannelOf(parseChannels(readFileSync('.github/policy/channels.json', 'utf8')));
    if (!channel) throw new Error('channels.json has no project-manager channel (#web-pm)');
    await postToSlack({ channel: channel.id, text }, token);
    say('#web-pm: posted.');
  } catch (e) {
    say(`::warning::#web-pm: couldn't post: ${(e as Error).message}`);
  }
}

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const isSha = (s: string) => /^[0-9a-f]{40}$/.test(s) && !/^0+$/.test(s);

type Push = {
  before?: string;
  after?: string;
  pusher?: { name?: string };
  head_commit?: { message?: string } | null;
  commits?: { added?: string[]; modified?: string[]; removed?: string[] }[];
};

/** The paths the push changed, read with git; the event's lists when git can't. */
function changed(e: Push): string[] {
  const after = e.after ?? '';
  const lines = (out: string) => out.split('\n').map((l) => l.trim()).filter(Boolean);
  if (isSha(after)) {
    if (isSha(e.before ?? ''))
      try {
        return lines(git('diff', '--no-renames', '--name-only', e.before!, after));
      } catch (err) {
        say(`git couldn't compare ${e.before!.slice(0, 7)} with ${after.slice(0, 7)} (${(err as Error).message.split('\n')[0]}): reading the commit against its first parent.`);
      }
    try {
      return lines(git('diff-tree', '--no-commit-id', '--no-renames', '--name-only', '-r', '-m', '--first-parent', after));
    } catch (err) {
      say(`git couldn't read ${after.slice(0, 7)} (${(err as Error).message.split('\n')[0]}): using the event's file lists.`);
    }
  }
  return (e.commits ?? []).flatMap((c) => [...(c.added ?? []), ...(c.modified ?? []), ...(c.removed ?? [])]);
}

async function merge() {
  const e = JSON.parse(readFileSync(env('GITHUB_EVENT_PATH'), 'utf8')) as Push;
  const subject = (e.head_commit?.message ?? '').split('\n')[0];
  const text = mergeAlert({ files: changed(e), sha: e.after ?? '', pull: pullOfSubject(subject), pusher: e.pusher?.name ?? '', repo, run });
  if (!text) return say('No workflow, policy, agent code, action or Worker file changed: nothing to post.');
  say(text);
  await tellPm(text);
}

async function branchProtection() {
  const e = JSON.parse(readFileSync(env('GITHUB_EVENT_PATH'), 'utf8')) as { action?: string; rule?: { name?: string }; sender?: { login?: string } };
  const text = branchProtectionAlert({ action: e.action ?? '', pattern: e.rule?.name ?? '', sender: e.sender?.login ?? '', repo, run });
  say(text);
  await tellPm(text);
}

const mode = env('MODE');
if (mode === 'merge') await merge();
else if (mode === 'branch-protection') await branchProtection();
else throw new Error('MODE must be merge or branch-protection');
