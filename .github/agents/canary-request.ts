// What starts a canary (#1289, ADR-0020 decisions 1 and 3): repository_dispatch
// kind `canary`, from chesamel-bot only, naming the commit and the canaries,
// which dispatch.ts starts by workflow_dispatch; or a start by hand. No
// imports, so engine.ts and usage-limit.ts can read it without a cycle; the
// rest of the canary's rules are in canary-rules.ts, which re-exports these.
//
// #1291 (ADR-0020 decision 3): the Developer's and the Reviewer's canaries run
// after every merge that changes how agents run; each of the other six model
// workflows' canary runs too when the merge touches that workflow's own files
// (OWN_FILES): its workflow file, its tools or settings script, its run rules
// and any action only it uses. A shared file starts only the first two.

/** The builder Roles' mode, and the wait payload's mode for any canary. */
export const CANARY_MODE = 'canary';

/** Every canary kind `canary` may start: the two that always run, then the six that run on their own files (#1291). */
export const CANARY_ROLES = ['developer', 'reviewer', 'content-writer', 'seo-specialist', 'harness-developer', 'coordinator', 'designer', 'consolidation'] as const;
export type CanaryRole = (typeof CANARY_ROLES)[number];

/** The canaries every merge that changes how agents run starts (ADR-0020 decision 3). */
export const ALWAYS_CANARIES: readonly CanaryRole[] = ['developer', 'reviewer'];

export const CANARY_WORKFLOWS: Record<CanaryRole, string> = {
  developer: 'role-developer.yml',
  reviewer: 'review.yml',
  'content-writer': 'role-content-writer.yml',
  'seo-specialist': 'role-seo-specialist.yml',
  'harness-developer': 'role-harness-developer.yml',
  coordinator: 'role-coordinator.yml',
  designer: 'role-designer.yml',
  consolidation: 'consolidation.yml',
};

/**
 * #1291: each other canary's own files, whose change starts it. Only files no
 * other model workflow runs: the builders share tools.ts and engine.ts's tool
 * lists, and every workflow shares .github/actions/*, so those start only the
 * Developer's and the Reviewer's (the Project Manager's choice; #1292's
 * breaker catches the rest).
 */
export const OWN_FILES: Record<Exclude<CanaryRole, 'developer' | 'reviewer'>, readonly string[]> = {
  'content-writer': ['.github/workflows/role-content-writer.yml', '.github/agents/run-content-writer.md'],
  'seo-specialist': ['.github/workflows/role-seo-specialist.yml', '.github/agents/run-seo-specialist.md'],
  'harness-developer': ['.github/workflows/role-harness-developer.yml', '.github/agents/run-harness-developer.md'],
  coordinator: ['.github/workflows/role-coordinator.yml', '.github/agents/coordinator-tools.ts', '.github/agents/run-coordinator.md'],
  designer: ['.github/workflows/role-designer.yml', '.github/agents/designer-tools.ts', '.github/agents/run-designer.md'],
  consolidation: ['.github/workflows/consolidation.yml', '.github/agents/consolidation-tools.ts', '.github/agents/run-consolidation.md'],
};

/** The canaries a merge changing these files (both names of a rename) starts: always the first two, plus each whose own files it touches. */
export function canaryRolesFor(files: readonly string[]): CanaryRole[] {
  const touched = new Set(files);
  const own = (Object.keys(OWN_FILES) as (keyof typeof OWN_FILES)[]).filter((role) => OWN_FILES[role].some((f) => touched.has(f)));
  return [...ALWAYS_CANARIES, ...CANARY_ROLES.filter((r) => (own as string[]).includes(r))];
}

/** The canaries started with `canary: true` (a boolean input); the rest take `mode: canary`. */
const FLAG_CANARIES: readonly CanaryRole[] = ['reviewer', 'consolidation'];

/** The canary a workflow runs, from its file name or GITHUB_WORKFLOW_REF (`owner/repo/.github/workflows/<file>@ref`), or null. */
export function canaryRoleOf(ref: string | null | undefined): CanaryRole | null {
  const file = (ref ?? '').split('@')[0].split('/').pop() ?? '';
  return CANARY_ROLES.find((r) => CANARY_WORKFLOWS[r] === file) ?? null;
}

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
    const inputs: Record<string, string> = FLAG_CANARIES.includes(role) ? { canary: 'true' } : { mode: CANARY_MODE };
    return { file: CANARY_WORKFLOWS[role], inputs };
  });
}
