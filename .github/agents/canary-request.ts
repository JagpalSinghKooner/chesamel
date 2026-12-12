// What starts a canary (#1289, ADR-0020 decisions 1 and 3): repository_dispatch
// kind `canary`, from chesamel-bot only, naming the commit and the canaries,
// which dispatch.ts starts by workflow_dispatch; or a start by hand. No
// imports, so engine.ts and usage-limit.ts can read it without a cycle; the
// rest of the canary's rules are in canary-rules.ts, which re-exports these.

/** The builder Roles' mode, and the wait payload's mode for any canary. */
export const CANARY_MODE = 'canary';

/** The canaries kind `canary` may start (#1291 adds the other model workflows). */
export const CANARY_ROLES = ['developer', 'reviewer'] as const;
export type CanaryRole = (typeof CANARY_ROLES)[number];
export const CANARY_WORKFLOWS: Record<CanaryRole, string> = { developer: 'role-developer.yml', reviewer: 'review.yml' };

/** What a kind `canary` payload carries: the commit the merge left on main, and the canaries to run. */
export interface CanaryRequest {
  sha: string;
  workflows: CanaryRole[];
}

/** Why a payload's `canary` can't be used, or null. */
export function canaryRequestProblem(c: unknown): string | null {
  if (!c || typeof c !== 'object') return 'a canary needs `canary: { sha, workflows }`';
  const { sha, workflows } = c as Partial<CanaryRequest>;
  if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha)) return 'a canary needs the 40-character commit it tests';
  if (!Array.isArray(workflows) || !workflows.length) return 'a canary needs at least one workflow to test';
  const unknown = workflows.filter((w) => !(CANARY_ROLES as readonly string[]).includes(w));
  if (unknown.length) return `no canary for ${unknown.map((w) => JSON.stringify(w)).join(', ')} (only ${CANARY_ROLES.join(', ')})`;
  return null;
}

/** The workflow_dispatch starts a canary request makes, each workflow once. */
export function canaryStarts(c: CanaryRequest): { file: string; inputs: Record<string, string> }[] {
  return [...new Set(c.workflows)].map((role) => {
    const inputs: Record<string, string> = role === 'reviewer' ? { canary: 'true' } : { mode: CANARY_MODE };
    return { file: CANARY_WORKFLOWS[role], inputs };
  });
}
