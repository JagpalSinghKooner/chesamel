// #1164 (ADR-0019 decision 3): the dispatcher's `slack` job checks a Slack
// dispatch before it acts (rules in slack-signed.ts). Two steps, two modes:
//
//   GITHUB_EVENT_PATH=event.json SLACK_SIGNING_SECRET=… SLACK_BOT_TOKEN=… node .github/agents/slack-signed-run.ts signature
//     Slack's signature, its age (30 minutes) and the payload against the
//     signed body. Holds no GitHub token. Writes `key` and `at` to
//     GITHUB_OUTPUT for the next step.
//
//   SLACK_KEY=… SLACK_AT=… GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SLACK_BOT_TOKEN=… node .github/agents/slack-signed-run.ts seen
//     Refuses a key another run already acted on, else records it on the
//     `slack-seen` branch (an orphan with seen.json, written as a
//     fast-forward, tried again when another run moved it first).
//
// A refusal posts one line to #web-pm (channels.json) and exits 1, so no
// later step of the job runs.

import { appendFileSync, readFileSync } from 'node:fs';
import { postToSlack } from './slack.ts';
import { parseChannels } from './slack-intake.ts';
import { pmChannelOf } from './slack-pm.ts';
import { SEEN_BRANCH, SEEN_FILE, SEEN_KEEP_SECONDS, checkSigned, parseSeen, refusedLine, seenStep, type Seen } from './slack-signed.ts';
import { SKIP_PAGES } from './slack-split.ts';

const mode = process.argv[2];
const now = () => Math.floor(Date.now() / 1000);
const runUrl = `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${process.env.GITHUB_REPOSITORY ?? ''}/actions/runs/${process.env.GITHUB_RUN_ID ?? ''}`;
const summary = (text: string) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
};

/** One line to #web-pm, then stop the job. A Slack failure is logged and still stops it. */
async function refuse(why: string): Promise<never> {
  summary(`## Slack check refused (#1164)\n\n${why}. Nothing was done.`);
  try {
    const channel = pmChannelOf(parseChannels(readFileSync('.github/policy/channels.json', 'utf8')));
    if (!channel) throw new Error('channels.json has no project-manager channel (#web-pm)');
    await postToSlack({ channel: channel.id, text: refusedLine(why, runUrl) }, process.env.SLACK_BOT_TOKEN ?? '');
  } catch (e) {
    console.log(`::warning::couldn't post the refusal to #web-pm: ${(e as Error).message}`);
  }
  console.log(`::error::Slack check refused: ${why}`);
  process.exit(1);
}

async function signature() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as { client_payload?: unknown };
  const checked = await checkSigned(event.client_payload, process.env.SLACK_SIGNING_SECRET ?? '', now());
  if (!checked.ok) return refuse(checked.why);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `key=${checked.key}\nat=${checked.at}\n`);
  summary(`Slack's signature checked (#1164): \`${checked.key}\`, signed ${now() - checked.at} seconds ago.`);
}

async function seen() {
  const key = process.env.SLACK_KEY ?? '';
  const at = Number(process.env.SLACK_AT ?? '');
  const run = process.env.GITHUB_RUN_ID ?? '';
  if (!key || !Number.isFinite(at) || !run) return refuse('the seen check got no key, time or run');
  const { HttpError, api, post } = await import('./github.ts');
  const ref = `/git/ref/heads/${SEEN_BRANCH}`;

  /** The branch's head, made the first time as an orphan, so no Preview of `main` builds. */
  async function head(): Promise<string> {
    try {
      return (await api<{ object: { sha: string } }>(ref)).object.sha;
    } catch (e) {
      if ((e as InstanceType<typeof HttpError>).status !== 404) throw e;
    }
    const readme = `# Slack requests acted on\n\nThe \`event_id\` or \`trigger_id\` of each Slack message or press the dispatcher's \`slack\` job acted on in the last ${SEEN_KEEP_SECONDS / 60} minutes, so a replay is refused (#1164, ADR-0019 decision 3). Written only by that job.\n`;
    const tree = await post<{ sha: string }>('/git/trees', {
      tree: [
        { path: 'README.md', mode: '100644', type: 'blob', content: readme },
        { path: SEEN_FILE, mode: '100644', type: 'blob', content: '[]\n' },
      ],
    });
    const commit = await post<{ sha: string }>('/git/commits', { message: `Start the ${SEEN_BRANCH} branch (#1164) ${SKIP_PAGES}`, tree: tree.sha, parents: [] });
    await post('/git/refs', { ref: `refs/heads/${SEEN_BRANCH}`, sha: commit.sha }).catch((e: InstanceType<typeof HttpError>) => {
      if (e.status !== 422) throw e; // another run made it first
    });
    return (await api<{ object: { sha: string } }>(ref)).object.sha;
  }

  async function read(sha: string): Promise<Seen[]> {
    try {
      const file = await api<{ content: string }>(`/contents/${SEEN_FILE}?ref=${sha}`);
      return parseSeen(Buffer.from(file.content, 'base64').toString('utf8'));
    } catch (e) {
      if ((e as InstanceType<typeof HttpError>).status === 404) return parseSeen(null);
      throw e;
    }
  }

  for (let attempt = 1; ; attempt++) {
    const sha = await head();
    const step = seenStep(await read(sha), key, run, at, now());
    if (step.do === 'replay') return refuse(`\`${key}\` was already acted on by run ${step.seen.run}, a replay`);
    if (step.do === 'again') return summary(`\`${key}\` was recorded by this run before: a re-run, carrying on.`);
    const base = await api<{ tree: { sha: string } }>(`/git/commits/${sha}`);
    const tree = await post<{ sha: string }>('/git/trees', { base_tree: base.tree.sha, tree: [{ path: SEEN_FILE, mode: '100644', type: 'blob', content: `${JSON.stringify(step.next, null, 1)}\n` }] });
    const commit = await post<{ sha: string }>('/git/commits', { message: `Acted on ${key} (#1164) ${SKIP_PAGES}`, tree: tree.sha, parents: [sha] });
    try {
      await post(`/git/refs/heads/${SEEN_BRANCH}`, { sha: commit.sha }, 'PATCH');
      return summary(`\`${key}\` recorded on \`${SEEN_BRANCH}\`: first time.`);
    } catch (e) {
      // Not a fast-forward: another run recorded a key first. Read again.
      if (attempt >= 5 || (e as InstanceType<typeof HttpError>).status !== 422) throw e;
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }
}

if (mode === 'signature') await signature();
else if (mode === 'seen') await seen();
else throw new Error(`mode must be signature or seen, not ${JSON.stringify(mode)}`);
