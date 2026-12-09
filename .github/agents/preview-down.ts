// review.yml's `preview-down` job (#1063 decision 6). CI's Preview wait ran
// out on a later attempt too (about an hour after the first wait began: two
// 30-minute waits and the Cloudflare deploy retry between them), with nothing
// else red, so Previews are down: an outage, or Cloudflare's build limit. This
// posts one message in #web-pm, through slack.ts, saying so and that work
// carries on by itself. Once per outage: it finds its last such message in
// #web-pm's recent messages (by its metadata), and posts again only if
// Cloudflare's own `Cloudflare Pages` went green on main's head or an open pull
// request's head after that message (that outage ended). Nothing else waits on
// it: preview-late.yml re-runs CI once Cloudflare finishes.
//
// Main's code; the job's own token (reads only) and SLACK_BOT_TOKEN from
// `agents`. A Slack or GitHub error is a warning, never a red job.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo PR=12 SLACK_BOT_TOKEN=… node .github/agents/preview-down.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { all, api } from './github.ts';
import { BOT_SLUG, CLOUDFLARE_PAGES, PREVIEW_DOWN_EVENT, previewDownText, shouldPostOutage } from './preview-retry.ts';
import { postToSlack, slackForm } from './slack.ts';

const say = (line: string) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
};
const pr = Number(process.env.PR);
const token = process.env.SLACK_BOT_TOKEN ?? '';

interface Message {
  ts?: string;
  bot_id?: string;
  metadata?: { event_type?: string };
}
interface Check {
  status: string;
  conclusion: string | null;
  completed_at?: string | null;
  app?: { slug?: string | null } | null;
}

/** When Cloudflare's own check last went green on main's head or an open pull request's head; null if never seen. */
async function lastGreen(): Promise<number | null> {
  const pulls = await all<{ head: { sha: string } }>('/pulls?state=open', 100);
  const main = await api<{ sha: string }>('/commits/main');
  let latest: number | null = null;
  for (const sha of [main.sha, ...pulls.map((p) => p.head.sha)]) {
    const { check_runs } = await api<{ check_runs: Check[] }>(`/commits/${sha}/check-runs?check_name=${encodeURIComponent(CLOUDFLARE_PAGES)}&per_page=20`);
    for (const c of check_runs) {
      if (c.app?.slug === BOT_SLUG || c.conclusion !== 'success' || !c.completed_at) continue;
      const at = Date.parse(c.completed_at);
      if (latest === null || at > latest) latest = at;
    }
  }
  return latest;
}

try {
  if (!pr) throw new Error('PR is required');
  const channels = (JSON.parse(readFileSync('.github/policy/channels.json', 'utf8')) as { channels: { name: string; id: string }[] }).channels;
  const channel = channels.find((c) => c.name === 'web-pm')?.id;
  if (!channel) throw new Error("#web-pm isn't in .github/policy/channels.json");
  const history = await slackForm<{ messages?: Message[] }>('conversations.history', { channel, limit: '200', include_all_metadata: 'true' }, token);
  const ours = (history.messages ?? []).filter((m) => !!m.bot_id && m.metadata?.event_type === PREVIEW_DOWN_EVENT && m.ts);
  const postedAt = ours.length ? Math.max(...ours.map((m) => Number(m.ts) * 1000)) : null;
  const green = postedAt === null ? null : await lastGreen();
  if (!shouldPostOutage(postedAt, green)) {
    say(`#${pr}: Previews are still down; #web-pm was already told (#1063)`);
  } else {
    await postToSlack({ channel, text: previewDownText(pr), metadata: { event_type: PREVIEW_DOWN_EVENT, event_payload: { pr } } }, token);
    say(`#${pr}: Previews are down; told #web-pm once (#1063)`);
  }
} catch (e) {
  say(`::warning::#web-pm: couldn't tell it Previews are down: ${(e as Error).message}`);
}
