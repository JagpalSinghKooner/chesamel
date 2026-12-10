// "add @Priya" and "remove @Sam" in #web-pm (#971, ADR-0016 decision 38):
// the `slack` job's side, registered in slack-pm-receive.ts PM_COMMANDS. The
// rules are in slack-people.ts. No side effects on import.
//
// One change: read people.json on the open people-list pull request's branch
// (else on main), work out the new list, commit it to PEOPLE_BRANCH (made
// from main, or reset to it, when no pull request is open) and open or
// retitle the pull request, as chesamel-bot (Contents and Pull requests
// write). It never merges or approves: people.json is on the Project
// Manager's list. A remove also passes the leaver's open requests to the
// Project Manager (Q32), telling each thread and listing them in #web-pm.
// Nothing is written when the change, or the name, can't be worked out.

import { SLACK_REQUEST, SLACK_REQUEST_AUTHOR } from './engine.ts';
import { HttpError, all, api, post, repo } from './github.ts';
import { permalinkOf, postToSlack, slackForm } from './slack.ts';
import { parsePeople, parseRequest, type Person } from './slack-intake.ts';
import {
  PEOPLE_BRANCH,
  PEOPLE_PATH,
  PEOPLE_REPLY,
  firstNameOf,
  handedToPmComment,
  leaverRequests,
  parsePeopleCommand,
  peopleChange,
  peoplePr,
  renderPeople,
  type OpenIssue,
  type SlackUser,
} from './slack-people.ts';
import { slackSafe } from './slack-summary.ts';
import { withRequester } from './slack-handover.ts';
import type { PmCommand, PmContext } from './slack-pm-receive.ts';

const slackToken = () => process.env.SLACK_BOT_TOKEN ?? '';
type Pull = { number: number; html_url: string };

/** The first name Slack gives for a member (users.info, the bot's `users:read`), or why not. */
async function slackName(user: string): Promise<{ name: string } | { why: string }> {
  try {
    const data = await slackForm<{ user?: SlackUser }>('users.info', { user }, slackToken());
    const name = data.user ? firstNameOf(data.user) : null;
    return name ? { name } : { why: 'no first name in their profile' };
  } catch (e) {
    return { why: (e as Error).message };
  }
}

/** PEOPLE_BRANCH at main's head: made, or reset when a closed pull request left it behind. */
async function branchFromMain() {
  const main = await api<{ object: { sha: string } }>('/git/ref/heads/main');
  const sha = main.object.sha;
  const exists = await api(`/git/ref/heads/${PEOPLE_BRANCH}`).then(
    () => true,
    (e: HttpError) => {
      if (e.status === 404) return false;
      throw e;
    },
  );
  if (exists) await post(`/git/refs/heads/${PEOPLE_BRANCH}`, { sha, force: true }, 'PATCH');
  else await post('/git/refs', { ref: `refs/heads/${PEOPLE_BRANCH}`, sha });
}

/**
 * Q32 (settled 8 Dec 2026): each of the leaver's open requests passes to the
 * Project Manager, who then counts as its Requester (decision 32's handover):
 * its marker names them, the issue records it and its thread is told
 * "<first name> has this now". Returns one line per request, with its GitHub
 * and Slack links, for #web-pm. One that fails is said so and the rest go on.
 */
async function passToPm(leaver: string, pm: Person, say: (text: string) => Promise<void>): Promise<{ passed: string[]; failed: number }> {
  const issues = await all<OpenIssue>(`/issues?state=open&labels=${SLACK_REQUEST}`, 1000);
  const passed: string[] = [];
  let failed = 0;
  for (const r of leaverRequests(issues, leaver, SLACK_REQUEST_AUTHOR)) {
    try {
      const from = parseRequest(r.body)!.name;
      await post(`/issues/${r.number}`, { body: withRequester(r.body, pm) }, 'PATCH');
      await post(`/issues/${r.number}/comments`, { body: handedToPmComment({ from, pm: pm.name }) });
    } catch (e) {
      failed++;
      console.log(`::warning::#${r.number} couldn't pass to the Project Manager: ${(e as Error).message}`);
      await say(PEOPLE_REPLY.handFailed(r.number, slackSafe((e as Error).message.slice(0, 200))));
      continue;
    }
    // The request's own thread hears it; a Slack error there is a warning only.
    await postToSlack({ channel: r.channel, thread: r.thread, text: PEOPLE_REPLY.handedToPm(slackSafe(pm.name)) }, slackToken()).catch((e: Error) =>
      console.log(`::warning::#${r.number}: couldn't tell its thread: ${e.message}`),
    );
    const link = `<https://github.com/${repo}/issues/${r.number}|#${r.number}> ${slackSafe(r.title)}`;
    const thread = await permalinkOf(r.channel, r.thread, slackToken()).then(
      (url) => ` (<${url}|its thread>)`,
      () => '',
    );
    passed.push(`${link}${thread}`);
  }
  return { passed, failed };
}

async function run(ctx: PmContext): Promise<string> {
  const cmd = parsePeopleCommand(ctx.p.message);
  if (!cmd) return '#web-pm: recorded only: no people-list command';
  if (cmd.do === 'help') {
    await ctx.say(PEOPLE_REPLY.help);
    return '#web-pm: a people-list command that names nobody, so the Project Manager was shown how';
  }
  const owner = repo.split('/')[0];
  const open = (await api<Pull[]>(`/pulls?state=open&head=${owner}:${PEOPLE_BRANCH}&per_page=10`))[0] ?? null;
  const file = await api<{ content: string; sha: string }>(`/contents/${PEOPLE_PATH}?ref=${open ? PEOPLE_BRANCH : 'main'}`);
  const text = Buffer.from(file.content, 'base64').toString('utf8');
  const current = parsePeople(text);

  let name: string | null = null;
  if (cmd.do === 'add' && !current.some((p) => p.slack === cmd.user)) {
    const got = await slackName(cmd.user);
    if ('why' in got) {
      await ctx.say(PEOPLE_REPLY.noName(cmd.user, got.why));
      return `#web-pm: couldn't read ${cmd.user}'s first name from Slack (${got.why}), so nothing changed`;
    }
    name = got.name;
  }
  const step = peopleChange(current, cmd, name);
  if (step.do === 'reply') {
    await ctx.say(step.text);
    return `#web-pm: people list unchanged: ${step.text}`;
  }

  const pr = peoplePr(ctx.people, step.people);
  let pull: Pull;
  try {
    const content = Buffer.from(renderPeople(text, step.people)).toString('base64');
    if (!open) await branchFromMain();
    // The blob's sha makes a second change sent at the same moment fail (409) rather than overwrite this one.
    await post(`/contents/${PEOPLE_PATH}`, { message: `${step.line} (people list, from #web-pm, #971)`, content, sha: file.sha, branch: PEOPLE_BRANCH }, 'PUT');
    if (open && pr.changes === 0) {
      await post(`/pulls/${open.number}`, { state: 'closed' }, 'PATCH');
      await ctx.say(PEOPLE_REPLY.undone({ url: open.html_url, pr: open.number, line: step.line }));
      return `#web-pm: ${step.line}; the list matches main again, so pull request #${open.number} was closed`;
    }
    if (open) pull = await post<Pull>(`/pulls/${open.number}`, { title: pr.title, body: pr.body }, 'PATCH').then(() => open);
    else pull = await post<Pull>('/pulls', { title: pr.title, head: PEOPLE_BRANCH, base: 'main', body: pr.body });
  } catch (e) {
    // Told in the thread, then the run fails red, so a half-made change is never silent.
    await ctx.say(PEOPLE_REPLY.failed(slackSafe((e as Error).message.slice(0, 200))));
    throw e;
  }
  await ctx.say(PEOPLE_REPLY.opened({ url: pull.html_url, pr: pull.number, line: step.line, fresh: !open }));

  if (cmd.do === 'remove') {
    const leaver = current.find((p) => p.slack === cmd.user)!;
    const { passed, failed } = await passToPm(cmd.user, ctx.person, ctx.say);
    if (passed.length) await ctx.say(PEOPLE_REPLY.leaver(slackSafe(leaver.name), passed));
    return `#web-pm: ${step.line} on pull request #${pull.number}; ${passed.length} open request(s) passed to the Project Manager (Q32)${failed ? `, ${failed} couldn't be` : ''}`;
  }
  return `#web-pm: ${step.line} on pull request #${pull.number}`;
}

/** The people-list command, for PM_COMMANDS. */
export const PEOPLE_COMMANDS: PmCommand[] = [{ name: 'people list', match: (text) => parsePeopleCommand(text) !== null, run }];
