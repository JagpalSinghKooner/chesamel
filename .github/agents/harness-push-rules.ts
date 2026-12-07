// The Harness Developer's push job (#630, ADR-0013 decision 2), as pure rules.
// harness-push.ts runs them in role-harness-developer.yml's `push` job, the one
// place chesamel-maintainer's key is minted, so a gate ticket's branch (which
// may change .github/workflows/**) is pushed from Actions, never from the Mac.
//
// Before it mints the key, the job reads the `agents` environment's deployment
// branches: the key is safe there only while `main` alone may use it, so a
// branch's copy of a workflow can never mint it. Anything else stops with
// `needs-human`; a token that can't read the setting stops with `needs-info`
// and asks the Project Manager (the ticket's Settled decisions).
//
// Pure, no network: tests/site-agents-harness-push.spec.ts runs it on fixtures.

import { NEEDS_HUMAN, NEEDS_INFO, PROJECT_MANAGER } from './engine.ts';

/** One read's answer: its HTTP status and, on 200, its JSON. */
export interface Read {
  status: number;
  body?: unknown;
}

export type Gate = { ok: true } | { stop: typeof NEEDS_HUMAN | typeof NEEDS_INFO; why: string };

interface Environment {
  deployment_branch_policy?: { protected_branches?: boolean; custom_branch_policies?: boolean } | null;
}
interface Policies {
  branch_policies?: { name?: string; type?: string }[];
}

/** No token this job holds may read the setting: ask, never guess. */
const UNREADABLE = [401, 403, 404];

/**
 * Whether the key may be minted: `GET /environments/agents` must allow only
 * selected branches (not protected branches, not every branch), and
 * `GET /environments/agents/deployment-branch-policies` must list exactly one
 * rule, the branch `main`.
 */
export function deploymentGate(env: Read, policies: Read): Gate {
  for (const [what, read] of [
    ['the `agents` environment', env],
    ["the `agents` environment's deployment branches", policies],
  ] as const) {
    if (UNREADABLE.includes(read.status)) return { stop: NEEDS_INFO, why: `reading ${what} answered ${read.status}, so the push job can't check that only \`main\` may use chesamel-maintainer's key.` };
    if (read.status !== 200) return { stop: NEEDS_HUMAN, why: `reading ${what} answered ${read.status}, so the push job didn't mint chesamel-maintainer's key.` };
  }
  const rule = (env.body as Environment | undefined)?.deployment_branch_policy;
  if (!rule) return { stop: NEEDS_HUMAN, why: 'the `agents` environment lets every branch deploy, so a branch could mint chesamel-maintainer\'s key. Set its deployment branches to `main` only.' };
  if (rule.protected_branches || !rule.custom_branch_policies)
    return { stop: NEEDS_HUMAN, why: 'the `agents` environment allows protected branches, not `main` alone. Set its deployment branches to the selected branch `main` only.' };
  const list = (policies.body as Policies | undefined)?.branch_policies ?? [];
  const named = list.map((p) => `${p.type ?? 'branch'} \`${p.name ?? ''}\``).join(', ') || 'none';
  if (list.length !== 1 || list[0].name !== 'main' || (list[0].type ?? 'branch') !== 'branch')
    return { stop: NEEDS_HUMAN, why: `the \`agents\` environment's deployment branches are ${named}, not the branch \`main\` alone.` };
  return { ok: true };
}

/** The comment the push job posts on the ticket when the gate stops. */
export function gateComment(gate: Exclude<Gate, { ok: true }>, run: string): string {
  if (gate.stop === NEEDS_INFO)
    return [
      'Audience: Project Manager',
      `@${PROJECT_MANAGER}, the Harness Developer's push job didn't push: ${gate.why} Which token should read the \`agents\` environment's deployment branches before chesamel-maintainer's key is minted? Until then nothing is pushed.`,
      '',
      `Run: ${run}`,
    ].join('\n');
  return `@${PROJECT_MANAGER}, the Harness Developer's push job didn't push and didn't mint chesamel-maintainer's key: ${gate.why}\n\nRun: ${run}\n\nTake \`${NEEDS_HUMAN}\` off, or comment here, to restart it from the latest \`main\` (Q14).`;
}

/** Null when the push job may push `branch` for `ticket`: `<ticket>-<slug>`, lower case, never `main`. */
export function checkBranch(branch: string, ticket: number): string | null {
  if (!Number.isInteger(ticket) || ticket <= 0) return `bad ticket ${ticket}`;
  if (new RegExp(`^${ticket}-[a-z0-9]+(?:-[a-z0-9]+)*$`).test(branch)) return null;
  return `the branch \`${branch || '(none)'}\` isn't \`${ticket}-<slug>\` (lower case letters, digits and hyphens)`;
}

// #653: the push job turns on auto-merge (squash) with chesamel-maintainer's
// token, so the Project Manager's approval alone merges a Harness Developer
// pull request. Never for a diff that adds, changes or removes a `cron:` line
// (AGENTS.md, Schedules, #294) and never on a blocked run (#247).

/** Opens the push job's comment on a pull request it won't auto-merge for a `cron:` line, so it posts once. */
export const CRON_MARKER = '<!-- harness-auto-merge: cron -->';

/** A file header of a unified diff, never a changed line. */
const HEADER = /^(?:\+\+\+|---) (?:a\/|b\/|\/dev\/null)/;
/** A YAML `cron:` key, as a list item or a plain key, its name optionally quoted. */
const CRON = /^\s*(?:-\s+)?["']?cron["']?\s*:/;

/** Each line a unified diff adds (`+`) or removes (`-`) that is a YAML `cron:` key. */
export function cronLines(diff: string): string[] {
  return diff.split('\n').filter((l) => /^[+-]/.test(l) && !HEADER.test(l) && CRON.test(l.slice(1)));
}

export type AutoMerge = { on: true } | { on: false; why: string; cron?: string[] };

/**
 * Whether the push job turns on auto-merge for pull request `pr`. Labels and
 * the diff are null when they couldn't be read. A `cron:` line wins over every
 * other reason, so its comment is always posted and auto-merge turned off.
 */
export function autoMergePlan(input: { pr: number; ticket: number; prLabels: string[] | null; ticketLabels: string[] | null; diff: string | null }): AutoMerge {
  const { pr, ticket, prLabels, ticketLabels, diff } = input;
  const cron = diff === null ? [] : cronLines(diff);
  if (cron.length) return { on: false, why: `its diff adds, changes or removes a \`cron:\` line, so the Project Manager merges it by hand (#294)`, cron };
  if (prLabels === null || ticketLabels === null) return { on: false, why: `the labels of #${pr} or #${ticket} couldn't be read` };
  if ([...prLabels, ...ticketLabels].includes(NEEDS_HUMAN)) return { on: false, why: `the run is blocked (${NEEDS_HUMAN} on #${ticket} or #${pr})` };
  if (diff === null) return { on: false, why: `the diff of #${pr} against main couldn't be read, so a \`cron:\` line can't be ruled out` };
  return { on: true };
}

/** The push job's comment on a pull request it won't auto-merge for a `cron:` line. */
export function cronComment(pr: number, lines: string[]): string {
  const shown = lines.slice(0, 10);
  const more = lines.length > shown.length ? `\n\n…and ${lines.length - shown.length} more.` : '';
  return [
    CRON_MARKER,
    `@${PROJECT_MANAGER}, auto-merge stays off for #${pr}: its diff adds, changes or removes a \`cron:\` line, so you merge it by hand from your own account once you've approved it and every check is green. A scheduled run belongs to whoever last changed its \`cron:\` line, so it is never auto-merged and never merged by a bot (AGENTS.md, Schedules, #294).`,
    '',
    '~~~diff',
    ...shown,
    '~~~',
  ].join('\n') + more;
}

/**
 * Null when the model's pull request files may open the pull request: a
 * title, and a body with the `Ticket: #<n>` line and a `## Handoff` section
 * (docs/agents/handoff.md), which the after-merge workflow needs.
 */
export function prProblem(title: string, body: string, ticket: number): string | null {
  if (!title.trim()) return 'the pull request title (`.site-agent/pr-title.txt`) is empty';
  if (!new RegExp(`^Ticket:\\s*#${ticket}\\b`, 'm').test(body)) return `the pull request body (\`.site-agent/pr.md\`) has no \`Ticket: #${ticket}\` line`;
  if (!/^## Handoff\b/m.test(body)) return 'the pull request body (`.site-agent/pr.md`) has no `## Handoff` section';
  return null;
}
