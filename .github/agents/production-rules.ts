// The production safety net's rules (#175, ADR-0010 decisions 6 and 7), as
// pure functions with no network, so tests/site-agents-production.spec.ts can
// run them on fixtures. The scripts beside this file call them:
//
//   production-rollback.ts  .github/workflows/production-check.yml  finds the last good deploy, rolls back
//   production-red.ts       .github/workflows/production-check.yml  opens or updates the production-red issue
//
// The page check itself is tests/production.spec.ts, run against production:
// smoke.spec.ts's checks (status 200, a visible h1, no console error), except
// that a slow `load` doesn't fail a page, and every page carries a
// cache-busting `check` query (checkUrl(), #216).
// While production is held (.github/policy/hold.ts: a `production-red` issue
// is open, or closed before a production check passed on main's head, #218),
// plan() in engine.ts starts no ticket and policy.ts holds every pull request
// but the Project Manager's.

import { PRODUCTION_RED, PROJECT_MANAGER } from './engine.ts';

export { PRODUCTION_RED };

/**
 * The production deploy the check loads. Before the DNS switch it is the
 * Pages project's production alias; #21 changes it to https://chesamel.com.
 */
export const PRODUCTION_URL = 'https://chesamel.pages.dev';
/** The same file as CHECK_WORKFLOW in .github/policy/hold.ts, which this folder can't import everywhere. */
export const CHECK_WORKFLOW = 'production-check.yml';

/**
 * The URL the production check loads for a page: the path with a
 * cache-busting `check=<run id>` query (#216). On `chesamel.pages.dev`,
 * Cloudflare answers a path missing from the current deploy from its edge
 * cache of an earlier deploy for up to 7 days (`cf-cache-status: HIT`,
 * `s-maxage=604800`), while the same path with a query answers 404. A
 * redirect keeps the query (`/who-we-are?check=1` answers 308 to
 * `/who-we-are/?check=1`). The run id is the workflow's `GITHUB_RUN_ID` and
 * `GITHUB_RUN_ATTEMPT` (`<id>-<attempt>`), so a manual "Re-run failed jobs"
 * loads fresh URLs; a local run has neither and uses a timestamp.
 */
export function checkUrl(path: string, runId: string | number): string {
  return `${path}${path.includes('?') ? '&' : '?'}check=${encodeURIComponent(String(runId))}`;
}

/** The run id for checkUrl(): the workflow run's id and attempt, or a timestamp for a local run. */
export const checkRunId = (env: Record<string, string | undefined> = process.env): string =>
  env.GITHUB_RUN_ID ? `${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT || '1'}` : String(Date.now());
/** Marks the comment a later run adds to an open production-red issue, one per commit. */
export const RED_MARKER = (sha: string) => `<!-- production-check: ${sha} -->`;

export interface PageFailure {
  page: string;
  error: string;
}

// Only the fields of Playwright's JSON report this reads.
interface JsonSuite {
  suites?: JsonSuite[];
  specs?: { title: string; ok: boolean; tests: { results: { status: string; error?: { message?: string } }[] }[] }[];
}
export interface JsonReport {
  suites: JsonSuite[];
  errors?: { message?: string }[];
}

// eslint-disable-next-line no-control-regex
const stripAnsi = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, '');

/** The pages that failed in a smoke run's JSON report, each with its first error line. */
export function failedPages(report: JsonReport): PageFailure[] {
  const out: PageFailure[] = [];
  const walk = (suite: JsonSuite) => {
    for (const spec of suite.specs ?? []) {
      if (spec.ok) continue;
      const results = spec.tests.flatMap((t) => t.results);
      const message = results.map((r) => r.error?.message).find((m) => !!m) ?? 'failed with no error message';
      const firstLine = stripAnsi(message).split('\n').find((l) => l.trim()) ?? '';
      out.push({ page: spec.title.replace(/ loads without errors$/, ''), error: firstLine.trim().slice(0, 300) });
    }
    for (const s of suite.suites ?? []) walk(s);
  };
  for (const s of report.suites) walk(s);
  // A run that broke before any test (a config or network error) still fails loudly.
  if (!out.length) for (const e of report.errors ?? []) out.push({ page: '(the whole run)', error: stripAnsi(e.message ?? '').split('\n')[0].slice(0, 300) });
  return out;
}

export interface Run {
  head_sha: string;
  conclusion: string | null;
  event: string;
  created_at: string;
}

/**
 * The last deploy whose check passed: the newest successful run of the
 * production check after a merge (a push to main), other than the commit that
 * just failed. A manual run may check another URL, so it is never evidence.
 */
export function lastGood(runs: Run[], failedSha: string): string | null {
  const good = runs
    .filter((r) => r.event === 'push' && r.conclusion === 'success' && r.head_sha !== failedSha)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return good[0]?.head_sha ?? null;
}

export interface Deployment {
  id: string;
  short_id?: string;
  environment: string;
  created_on: string;
  deployment_trigger?: { metadata?: { commit_hash?: string } };
  latest_stage?: { name: string; status: string };
}

/** The newest finished production deployment of commit `sha`, or null. */
export function pickDeployment(deployments: Deployment[], sha: string): Deployment | null {
  const matching = deployments
    .filter(
      (d) =>
        d.environment === 'production' &&
        d.deployment_trigger?.metadata?.commit_hash === sha &&
        d.latest_stage?.name === 'deploy' &&
        d.latest_stage.status === 'success',
    )
    .sort((a, b) => b.created_on.localeCompare(a.created_on));
  return matching[0] ?? null;
}

export interface Rollback {
  rolledBack: boolean;
  /** The last good commit, when one was found. */
  goodSha?: string;
  deployment?: string;
  /** Why nothing was rolled back, or what went wrong. */
  reason?: string;
  /** Pages still not answering 200 once the rollback was live. */
  stillFailing?: string[];
}

export interface RedInput {
  sha: string;
  /** The merged pull request that made this commit, if any. */
  pull?: { number: number; title: string } | null;
  failures: PageFailure[];
  rollback: Rollback;
  runUrl: string;
  url: string;
}

const short = (sha: string) => sha.slice(0, 7);

function rollbackLine(r: Rollback): string {
  if (!r.rolledBack) return `**Not rolled back:** ${r.reason ?? 'no reason given'}. Production may still be broken.`;
  const after = r.stillFailing?.length
    ? ` After it, these pages still didn't answer 200: ${r.stillFailing.map((p) => `\`${p}\``).join(', ')}.`
    : ' After it, every page answered 200.';
  return `**Rolled back** to deployment \`${r.deployment}\` (commit ${r.goodSha}, the last deploy whose check passed).${after}`;
}

/** The production-red issue's title and body, or the comment a later failure adds to it. */
export function redReport(input: RedInput): { title: string; body: string } {
  const merge = input.pull ? `#${input.pull.number} (${input.pull.title}), commit ${short(input.sha)}` : `commit ${input.sha}`;
  const pages = input.failures.map((f) => `- \`${f.page}\`: ${f.error}`).join('\n') || '- (no page named: see the run)';
  const body = [
    RED_MARKER(input.sha),
    `@${PROJECT_MANAGER}, production (${input.url}) failed its check twice after ${merge}.`,
    '',
    rollbackLine(input.rollback),
    '',
    `**Failing pages** (status 200, a visible h1, no console error):`,
    pages,
    '',
    "**While this issue is open,** the dispatcher starts no ticket and the `Policy check` holds every pull request but yours, so your fix can merge. Closing it lifts both and re-runs the held checks once a production check has passed on main's newest commit; closed before that, the hold stays until one does (ADR-0010 decision 7, #218).",
    '',
    `**Run:** ${input.runUrl}`,
  ].join('\n');
  return { title: `Production is red after ${input.pull ? `#${input.pull.number}` : short(input.sha)}`, body };
}

/** The comment a green run adds to an open production-red issue. It never closes it: the Project Manager does. */
export function greenComment(sha: string, runUrl: string): string {
  return `${RED_MARKER(sha)}\nProduction passed its check on commit ${short(sha)} (${runUrl}). If that is the fix, close this issue to lift the hold.`;
}

/**
 * The Production section for the status issue (#77, Q1 on #175): red while
 * production is held (an open production-red issue, or a closed one still
 * waiting for a passing check on main's head, #218), else green, with the
 * last good deploy.
 */
export function productionSection(state: { redIssue: number | null; waitsFor?: string | null; lastGoodSha: string | null; lastGoodAt?: string | null }): string {
  const good = state.lastGoodSha ? `commit ${short(state.lastGoodSha)}${state.lastGoodAt ? `, checked ${state.lastGoodAt}` : ''}` : 'none yet';
  const status = !state.redIssue
    ? '**Green.**'
    : state.waitsFor
      ? `**Red:** #${state.redIssue} is closed, but no production check has passed on main's head (commit ${short(state.waitsFor)}) yet. No ticket starts and pull requests are held until one does.`
      : `**Red:** #${state.redIssue}. No ticket starts and pull requests are held until it is closed and a production check passes on main's head.`;
  return `## Production\n\n${status}\nLast good deploy: ${good}.`;
}

/**
 * Whether a production check run may act on production: roll it back, open or
 * comment on a `production-red` issue (#256, the Project Manager's option B).
 * Only the check after a merge (`push`; a re-run keeps `push`) acts. A manual
 * run (`workflow_dispatch`), with or without `url`, only reports in its run
 * summary: production may serve something other than main's head (a hand
 * rollback in Cloudflare, or a manual check after an automatic rollback), so
 * blaming main's head would roll back past a good merge, as #244 did. With no
 * event (a local run of the scripts) it acts, as before.
 */
export function actsOnProduction(event: string | undefined): boolean {
  return !event || event === 'push';
}

export interface ManualReport {
  url: string;
  /** The page step's outcome: success, failure, cancelled or skipped. */
  outcome: string;
  /** The page step's `red` output: 'true' when pages failed twice. */
  red: string;
  failures: PageFailure[];
}

/** The run summary a manual production check writes (#256): what it found, and that it changed nothing. */
export function manualSummary(r: ManualReport): string {
  const status =
    r.red === 'true'
      ? `**Red:** pages failed twice on ${r.url}:\n\n${r.failures.map((f) => `- \`${f.page}\`: ${f.error}`).join('\n') || '- (no page named: see the log)'}`
      : r.outcome === 'success'
        ? `**Green:** every page passed on ${r.url}.`
        : `**Not finished:** the page check ended \`${r.outcome || 'skipped'}\` before it could report on ${r.url}. See the log.`;
  return [
    '## Manual production check',
    '',
    status,
    '',
    'A manual run only reports (#256): it rolled nothing back, opened or commented on no `production-red` issue, and never counts as the last good deploy or lifts the hold. Only the check after a merge does those.',
    '',
  ].join('\n');
}
