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
