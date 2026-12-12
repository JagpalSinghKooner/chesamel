// Canary runs (#1289, ADR-0020 decisions 1 and 3): a short, real agent run on
// `main` with no ticket and no pull request, which proves the agents can still
// start and run commands after a change to how they run. The Developer's is
// role-developer.yml in mode `canary` (its copies, the other builder Roles'
// workflows, carry the same mode, since they must stay copies); the
// Reviewer's is review.yml with `canary: true`. Each goes through the same
// steps, settings, tools and actions as a real run of its workflow, with a
// fixed prompt kept in the repository (CANARY_PROMPTS) in place of the ticket
// or pull request, and each records one check run, `Canary (<role>)`, on the
// commit it ran on, posted by chesamel-bot (canary-record.ts). Nothing is
// committed, pushed or posted on any issue or pull request.
//
// Started by repository_dispatch kind `canary` (chesamel-bot only, its
// payload naming the workflows and the commit; dispatch.ts), or by hand
// (workflow_dispatch). A canary that ends on the Claude usage limit waits
// through usage-limit-wait.yml like any run (#322) and records nothing until
// it ends.
//
// #1291: the other six model workflows carry a canary too. The builder copies
// (Content Writer, SEO Specialist, Harness Developer) run the Developer's;
// role-coordinator.yml and role-designer.yml in mode `canary`, and
// consolidation.yml with `canary: true`, run the reader canary
// (canary-reader.md): one read-only command, answered in a fixed shape through
// the workflow's own structured output.
//
// Pure rules, no network: tests/site-agents-canary.spec.ts and
// tests/site-agents-canary-own-files.spec.ts run them.

import { WAITING_WORKFLOWS, limitPlan } from './usage-limit.ts';
import { render, type RunSummary } from './run-summary.ts';
import { CANARY_MODE, CANARY_WORKFLOWS, type CanaryRole } from './canary-request.ts';

export {
  ALWAYS_CANARIES,
  CANARY_MODE,
  CANARY_ROLES,
  CANARY_WORKFLOWS,
  OWN_FILES,
  canaryRequestProblem,
  canaryRoleOf,
  canaryRolesFor,
  canaryStarts,
  type CanaryRequest,
  type CanaryRole,
} from './canary-request.ts';

/** Caps far below a real run's (300 or 80 turns, 120 or 30 minutes). Hitting either is a failure. */
export const CANARY_MAX_TURNS = 20;
export const CANARY_MAX_MINUTES = 10;

/** The fixed prompts, copied to where the workflow's own prompt tells the model to read. */
export const CANARY_PROMPTS = { builder: '.github/agents/canary-builder.md', reviewer: '.github/agents/canary-reviewer.md', reader: '.github/agents/canary-reader.md' } as const;

/** The fixed answer shapes the structured-output canaries answer in (--json-schema). */
export const CANARY_SCHEMAS = { reviewer: '.github/agents/canary-verdict.schema.json', reader: '.github/agents/canary-reader.schema.json' } as const;

/** #1291: the canaries that run the reader prompt: the Coordinator, the Designer and Consolidation. */
export const READER_CANARIES: readonly string[] = ['coordinator', 'designer', 'consolidation'];

/** The reader canary's one command: every reader workflow allows `git log` and nothing more in common. */
export const READER_COMMAND = 'git log -1 --oneline';

/**
 * Whether a canary's workflow can wait for the Claude usage limit: it lists
 * mode `canary` in WAITING_WORKFLOWS, so it has a job that starts the wait.
 * Consolidation has none (that job needs `actions: write`, a new write the
 * ticket doesn't name), so its canary records the limit as a failure.
 */
export const canaryWaits = (role: string) => !!WAITING_WORKFLOWS[CANARY_WORKFLOWS[role as CanaryRole] ?? '']?.includes(CANARY_MODE);

/** The check run a canary records on its commit; #1290 reads it. */
export const canaryCheck = (role: string) => `Canary (${role})`;

type Result = 'pass' | 'fail';
const isResult = (v: unknown): v is Result => v === 'pass' || v === 'fail';

/** The builder canary's three steps, in the order its prompt runs them. */
export const BUILDER_STEPS = ['files', 'git_status', 'check'] as const;
export type BuilderAnswer = Record<(typeof BUILDER_STEPS)[number], Result>;

/** The last JSON object in the final message, in the fixed shape (canary-builder.md), or null. */
export function builderAnswer(finalMessage: string | null | undefined): BuilderAnswer | null {
  const objects = (finalMessage ?? '').match(/\{[^{}]*\}/g) ?? [];
  const last = objects.at(-1);
  if (!last) return null;
  try {
    const o = JSON.parse(last) as Record<string, unknown>;
    if (o.canary !== 'builder' || !BUILDER_STEPS.every((k) => isResult(o[k]))) return null;
    return Object.fromEntries(BUILDER_STEPS.map((k) => [k, o[k]])) as BuilderAnswer;
  } catch {
    return null;
  }
}

/** The Reviewer canary's structured output (canary-verdict.schema.json), or null. */
export function reviewerAnswer(json: string | null | undefined): { result: Result } | null {
  try {
    const o = JSON.parse(json ?? '') as Record<string, unknown>;
    return o && o.canary === 'reviewer' && isResult(o.result) ? { result: o.result } : null;
  } catch {
    return null;
  }
}

/** #1291: the reader canary's structured output (canary-reader.schema.json), or null. */
export function readerAnswer(json: string | null | undefined): { result: Result } | null {
  try {
    const o = JSON.parse(json ?? '') as Record<string, unknown>;
    return o && o.canary === 'reader' && o.command === READER_COMMAND && isResult(o.result) ? { result: o.result } : null;
  } catch {
    return null;
  }
}

export interface CanaryRun {
  /** The canary's Role: `developer` (or another builder), `reviewer`, or (#1291) `coordinator`, `designer` or `consolidation`. */
  role: string;
  /** The model step's outcome: success, failure, cancelled, skipped or '' (never ran). */
  outcome: string;
  /** `turns` when the run hit its turn cap (the workflow's "Which cap was hit" step). */
  cap: string;
  /** How long the model step ran, or null when it never started. */
  seconds: number | null;
  summary: RunSummary | null;
  /** The structured output (the Reviewer's verdict file, a reader canary's answer file); a builder answers in its final message. */
  answer: string | null;
}

export interface CanaryVerdict {
  conclusion: 'success' | 'failure';
  title: string;
  summary: string;
}

const fail = (title: string, detail: string): CanaryVerdict => ({ conclusion: 'failure', title, summary: detail });

/** Pass or fail, and why. Every cap, refusal or failed step is a failure (the ticket's Settled decisions). */
export function judgeCanary(r: CanaryRun): CanaryVerdict {
  const ran = r.summary ? `\n\n${render(r.summary)}` : '';
  if (r.cap === 'turns') return fail(`Over ${CANARY_MAX_TURNS} turns`, `The canary hit its cap of ${CANARY_MAX_TURNS} turns.${ran}`);
  if (r.seconds !== null && r.seconds >= CANARY_MAX_MINUTES * 60)
    return fail(`Over ${CANARY_MAX_MINUTES} minutes`, `The model step ran ${Math.floor(r.seconds / 60)} minutes, at or over the canary's cap of ${CANARY_MAX_MINUTES}.${ran}`);
  if (r.outcome !== 'success') {
    if (r.seconds === null || r.outcome === 'skipped' || r.outcome === '')
      return fail('The agent never started', `The model step didn't run (${r.outcome || 'no outcome'}): a step before it failed. The run's log says which.${ran}`);
    return fail('The agent run failed', `The model step ended ${r.outcome}.${ran}`);
  }
  if (r.summary?.blocked?.length) return fail("A Required step couldn't run", `A command was refused and never ran afterwards.${ran}`);
  if (r.summary?.refused.length) return fail('A command was refused', `The canary's commands must all be allowed.${ran}`);
  if (r.role === 'reviewer') {
    const a = reviewerAnswer(r.answer);
    if (!a) return fail('No answer in the fixed shape', `The Reviewer canary's verdict wasn't \`{ "canary": "reviewer", "result": "pass" | "fail" }\`.${ran}`);
    if (a.result !== 'pass') return fail('Its shell command failed', `The Reviewer canary's one shell command failed.${ran}`);
    return { conclusion: 'success', title: 'The Reviewer started and ran a command', summary: `The Reviewer canary ran its one shell command, and it passed.${ran}` };
  }
  if (READER_CANARIES.includes(r.role)) {
    const a = readerAnswer(r.answer);
    if (!a) return fail('No answer in the fixed shape', `The ${r.role} canary's answer wasn't \`{ "canary": "reader", "command": "${READER_COMMAND}", "result": "pass" | "fail" }\`.${ran}`);
    if (a.result !== 'pass') return fail('Its shell command failed', `The ${r.role} canary's one shell command failed.${ran}`);
    return { conclusion: 'success', title: 'The agent started and ran a command', summary: `The ${r.role} canary ran its one shell command, \`${READER_COMMAND}\`, and it passed.${ran}` };
  }
  const a = builderAnswer(r.summary?.finalMessage);
  if (!a) return fail('No answer in the fixed shape', `The final message held no \`{ "canary": "builder", ${BUILDER_STEPS.map((k) => `"${k}": …`).join(', ')} }\`.${ran}`);
  const lines = BUILDER_STEPS.map((k) => `- \`${k}\`: ${a[k]}`).join('\n');
  if (BUILDER_STEPS.some((k) => a[k] !== 'pass')) return fail('A command failed', `${lines}${ran}`);
  return { conclusion: 'success', title: 'The agent started and ran its commands', summary: `${lines}${ran}` };
}

/**
 * What the canary job does: wait for the Claude usage limit (record nothing:
 * neither pass nor fail until it ends, #322), or record the judged result. A
 * limit it may no longer wait for (a 4th hit, a reset too far away or
 * unreadable) records a failure, and so does any limit for a canary whose
 * workflow can't wait (canaryWaits(), #1291).
 */
export function canaryPlan(r: CanaryRun, now: Date, waits: number): { do: 'wait'; plan: Extract<ReturnType<typeof limitPlan>, { do: 'wait' }> } | { do: 'record'; verdict: CanaryVerdict } {
  const plan = limitPlan(r.summary?.finalMessage, now, waits);
  if (plan.do === 'wait' && !canaryWaits(r.role))
    return {
      do: 'record',
      verdict: fail('The usage limit', `The canary hit the usage limit (${plan.line}). Its workflow has no job that may wait for the reset (#1291), so this is recorded as a failure: run the canary again by hand after the reset.`),
    };
  if (plan.do === 'wait') return { do: 'wait', plan };
  if (plan.do === 'escalate') return { do: 'record', verdict: fail('The usage limit', `The canary ${plan.why}.`) };
  return { do: 'record', verdict: judgeCanary(r) };
}

/** The check run's body (POST /repos/{owner}/{repo}/check-runs), linking the run. */
export function checkRunBody(o: { role: string; sha: string; runUrl: string; verdict: CanaryVerdict }) {
  return {
    name: canaryCheck(o.role),
    head_sha: o.sha,
    status: 'completed' as const,
    conclusion: o.verdict.conclusion,
    details_url: o.runUrl,
    output: { title: o.verdict.title, summary: `${o.verdict.summary}\n\nRun: ${o.runUrl}`.slice(0, 60_000) },
  };
}
