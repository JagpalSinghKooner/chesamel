// An App's API allowance (#433, part of #432): one reading of GitHub's
// rate_limit endpoint, which costs nothing against the limit, and the words
// every job summary and the status issue use for it. #465: a job's token is
// chesamel-bot's or chesamel-ops's (.github/agents/apps.ts); the job passes
// the token step's `app-slug` output as APP, so naming the App costs no call.
//
// Plain JavaScript, not TypeScript: the action runs it with whatever Node the
// runner has, before any setup-node step. status-rules.ts imports the pure
// part, so the status issue and the job summaries say the same thing.
//
// The 5,000 calls an hour belong to the App installation, so any token minted
// from it, whatever its permissions, reads the same allowance.
//
//   TOKEN=… APP=chesamel-ops WHEN=start node .github/actions/api-budget/budget.mjs

import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Under this many calls left, the line becomes a warning (#433 decision 3). */
export const API_WARN = 500;

/** @typedef {{ limit: number, remaining: number, reset: number }} Budget  `reset` in epoch seconds, as GitHub gives it. */

/** `4,321`: thousands separated without relying on the runner's locale data. */
const count = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** `21:45 UTC`: the reset, in UTC like every other time on the status issue. */
export function resetTime(reset) {
  const d = new Date(reset * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** Whether the allowance is low enough to warn about. */
export const low = (b) => b.remaining < API_WARN;

/**
 * `API: 4,321 of 5,000 left, resets 21:45 UTC`, with a warning in front and
 * behind under 500 left, naming the App. Null (the reading failed) says so instead.
 * @param {Budget | null} b
 * @param {string} [app] the App's slug
 */
export function apiText(b, app = 'chesamel-bot') {
  if (!b) return 'API: the allowance could not be read.';
  const line = `API: ${count(b.remaining)} of ${count(b.limit)} left, resets ${resetTime(b.reset)}`;
  if (!low(b)) return line;
  return b.remaining > 0
    ? `⚠️ ${line}. Under ${count(API_WARN)} left: ${app}'s calls may soon be refused (#432).`
    : `⚠️ ${line}. Spent: ${app}'s calls are refused until the reset (#432).`;
}

/** Reads the installation's core allowance. Throws on any failure. */
export async function readBudget(token, fetchImpl = fetch) {
  const res = await fetchImpl('https://api.github.com/rate_limit', {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
  });
  if (!res.ok) throw new Error(`GET /rate_limit: ${res.status}`);
  const { limit, remaining, reset } = (await res.json()).resources.core;
  return { limit, remaining, reset };
}

// The action's entry point: one line in the run summary, and never a failed
// job, since a missing reading must not stop the work it measures.
async function main() {
  const when = process.env.WHEN === 'end' ? 'end' : 'start';
  // The App that minted the job's token: chesamel-bot for an ops job until chesamel-ops exists.
  const app = process.env.APP || 'this job\'s App';
  let text;
  try {
    if (!process.env.TOKEN) throw new Error('no token');
    text = apiText(await readBudget(process.env.TOKEN), app);
  } catch (e) {
    console.log(`::warning::Couldn't read ${app}'s API allowance: ${e.message}`);
    text = apiText(null);
  }
  console.log(`At the ${when} of this job, ${app}: ${text}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n**${app} at the ${when} of this job.** ${text}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
