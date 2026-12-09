// The weekly skills update check (#972, ADR-0016 decision 31): run by the
// dispatcher's `slack-due` job, so on every normal dispatcher run, with no
// `cron:` line. The rules are in skills-update.ts.
//
// The last check is kept in SKILLS_CHECK_DIR/state.json, which the job
// restores from the Actions cache (the newest `skills-check-*`) before this
// step and saves after it when this step says `save=true`. Not due (a week
// since the last check, a day since a failed one): nothing is read. Due: his
// default branch and our copy on main are read (4 calls), and when they
// differ and this change of his wasn't asked about already (the state, else
// #web-pm's recent messages), #web-pm is asked "Update?" with Update and Skip.
// It writes nothing to GitHub, and never fails its job: a failure is a warning.
//
//   SKILLS_CHECK_DIR=.skills-check GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SLACK_BOT_TOKEN=… node .github/agents/skills-update-check.ts

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseChannels } from './slack-intake.ts';
import { pmChannelOf } from './slack-pm.ts';
import { postToSlack, slackForm } from './slack.ts';
import { askedBefore, checkDue, checkStep, fingerprintOf, parseCheckState, skillsDiff, skillsMessage, type CheckState } from './skills-update.ts';
import { readCopy, readUpstream } from './skills-read.ts';

const say = (text: string) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
};
const output = (line: string) => {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
};

const dir = process.env.SKILLS_CHECK_DIR || '.skills-check';
const file = join(dir, 'state.json');
const now = process.env.NOW ? new Date(process.env.NOW) : new Date();
const token = process.env.SLACK_BOT_TOKEN ?? '';
const before = parseCheckState(existsSync(file) ? readFileSync(file, 'utf8') : null);

function save(state: CheckState) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, `${JSON.stringify(state)}\n`);
  output('save=true');
}

async function run() {
  if (!checkDue(before, now)) {
    output('save=false');
    return say(`Skills update check: not due (last checked ${before!.checkedAt}; at most once a week, #972)`);
  }
  let asked = before?.asked;
  try {
    const upstream = await readUpstream();
    const copy = await readCopy('main');
    const diff = skillsDiff(copy.tree, upstream.tree);
    const fingerprint = fingerprintOf(copy.tree, upstream.tree);
    const step = checkStep({ diff, fingerprint, asked });
    if (step.do === 'none') {
      if (diff.changes.length) asked = fingerprint;
      save({ checkedAt: now.toISOString(), ok: true, ...(asked ? { asked } : {}) });
      return say(`Skills update check: nothing to ask: ${step.why}`);
    }
    const channel = pmChannelOf(parseChannels(readFileSync('.github/policy/channels.json', 'utf8')));
    if (!channel) throw new Error('channels.json has no project-manager channel (#web-pm)');
    try {
      const history = await slackForm<{ messages?: Parameters<typeof askedBefore>[0] }>('conversations.history', { channel: channel.id, limit: '200', include_all_metadata: 'true' }, token);
      if (askedBefore(history.messages ?? [], fingerprint)) {
        save({ checkedAt: now.toISOString(), ok: true, asked: fingerprint });
        return say(`Skills update check: this change of his (${fingerprint}) is already asked in #web-pm`);
      }
    } catch (e) {
      say(`::warning::Skills update check: couldn't read #web-pm's recent messages, so it asks without looking: ${(e as Error).message}`);
    }
    try {
      await postToSlack({ channel: channel.id, ...skillsMessage({ from: copy.commit, to: upstream.commit, diff, fingerprint }) }, token);
      asked = fingerprint;
      say(`Skills update check: asked in #web-pm about ${diff.changes.length} changed file(s), his ${upstream.commit.slice(0, 7)} (${fingerprint})`);
    } catch (e) {
      say(`::warning::Skills update check: couldn't ask in #web-pm, so it asks again next week: ${(e as Error).message}`);
    }
    save({ checkedAt: now.toISOString(), ok: true, ...(asked ? { asked } : {}) });
  } catch (e) {
    say(`::warning::Skills update check: couldn't compare our copy with his repository; tried again in a day: ${(e as Error).message}`);
    save({ checkedAt: now.toISOString(), ok: false, ...(asked ? { asked } : {}) });
  }
}

await run();
