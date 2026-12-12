import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import {
  ALWAYS_CANARIES,
  CANARY_MAX_TURNS,
  CANARY_PROMPTS,
  CANARY_ROLES,
  CANARY_SCHEMAS,
  CANARY_WORKFLOWS,
  OWN_FILES,
  READER_COMMAND,
  canaryPlan,
  canaryRequestProblem,
  canaryRoleOf,
  canaryRolesFor,
  canaryStarts,
  canaryWaits,
  judgeCanary,
  readerAnswer,
  type CanaryRun,
} from '../.github/agents/canary-rules';
import { CANARY_PREFIXES, canaryHold, canaryPayload, canaryState, commitFiles, breakerIssue, type CanaryCheckRun, type MainCommit } from '../.github/agents/canary-hold';
import { payloadProblem } from '../.github/agents/engine';
import { retryInputs, waitPayloadProblem, WAITING_WORKFLOWS, type WaitPayload } from '../.github/agents/usage-limit';
import { JOBS } from '../.github/agents/apps';
import type { RunSummary } from '../.github/agents/run-summary';

// #1291 (ADR-0020 decision 3): the other six model workflows (the Content
// Writer, the SEO Specialist, the Harness Developer, the Coordinator, the
// Designer and Consolidation) each get a canary like #1289's, started after a
// merge that touches that workflow's own files; a shared file starts only the
// Developer's and the Reviewer's. #1290's hold waits for every canary a merge
// started.

const SHA = 'a'.repeat(40);
const SIX = ['content-writer', 'seo-specialist', 'harness-developer', 'coordinator', 'designer', 'consolidation'] as const;

test.describe('which canaries a merge starts', () => {
  test('a merge touching role-designer.yml starts the Developer, Reviewer and Designer canaries', () => {
    expect(canaryRolesFor(['.github/workflows/role-designer.yml'])).toEqual(['developer', 'reviewer', 'designer']);
    const p = canaryPayload({ sha: SHA, pull: 1400, roles: canaryRolesFor(['.github/workflows/role-designer.yml', 'src/pages/index.astro']) });
    expect(p.canary!.workflows).toEqual(['developer', 'reviewer', 'designer']);
    expect(payloadProblem(p)).toBeNull();
    expect(canaryStarts(p.canary!)).toEqual([
      { file: 'role-developer.yml', inputs: { mode: 'canary' } },
      { file: 'review.yml', inputs: { canary: 'true' } },
      { file: 'role-designer.yml', inputs: { mode: 'canary' } },
    ]);
  });

  test('a merge touching only engine.ts starts only the first two', () => {
    expect(canaryRolesFor(['.github/agents/engine.ts'])).toEqual(['developer', 'reviewer']);
    expect(canaryPayload({ sha: SHA, pull: 1400, roles: canaryRolesFor(['.github/agents/engine.ts']) }).canary!.workflows).toEqual(['developer', 'reviewer']);
  });

  test('shared files start only the first two: the builders’ tools, the shared actions, the run summary', () => {
    for (const f of ['.github/agents/tools.ts', '.github/actions/api-budget/budget.mjs', '.github/actions/gh-api-limit/gh.sh', '.github/agents/run-summary.ts', '.github/agents/canary-rules.ts', '.github/agents/coordinator-rules.ts'])
      expect(canaryRolesFor([f]), f).toEqual([...ALWAYS_CANARIES]);
  });

  test("each of the six starts on its workflow file, its tools or settings script and its run rules", () => {
    expect(OWN_FILES).toEqual({
      'content-writer': ['.github/workflows/role-content-writer.yml', '.github/agents/run-content-writer.md'],
      'seo-specialist': ['.github/workflows/role-seo-specialist.yml', '.github/agents/run-seo-specialist.md'],
      'harness-developer': ['.github/workflows/role-harness-developer.yml', '.github/agents/run-harness-developer.md'],
      coordinator: ['.github/workflows/role-coordinator.yml', '.github/agents/coordinator-tools.ts', '.github/agents/run-coordinator.md'],
      designer: ['.github/workflows/role-designer.yml', '.github/agents/designer-tools.ts', '.github/agents/run-designer.md'],
      consolidation: ['.github/workflows/consolidation.yml', '.github/agents/consolidation-tools.ts', '.github/agents/run-consolidation.md'],
    });
    for (const role of SIX)
      for (const f of OWN_FILES[role]) {
        expect(existsSync(f), f).toBe(true);
        // Every own file is a system file, so its merge starts the canaries at all.
        expect(CANARY_PREFIXES.some((p) => f.startsWith(p)), f).toBe(true);
        expect(canaryRolesFor([f]), f).toEqual(['developer', 'reviewer', role]);
      }
    // No action under .github/actions is used by one model workflow alone today.
    for (const action of ['api-budget', 'gh-api-limit']) {
      const users = Object.values(CANARY_WORKFLOWS).filter((w) => readFileSync(`.github/workflows/${w}`, 'utf8').includes(`.github/actions/${action}@`));
      expect(users.length, action).toBeGreaterThan(1);
    }
  });

  test('a merge touching several starts each once, in a fixed order', () => {
    expect(canaryRolesFor(['.github/agents/run-designer.md', '.github/workflows/consolidation.yml', '.github/agents/coordinator-tools.ts', '.github/workflows/role-developer.yml'])).toEqual([
      'developer',
      'reviewer',
      'coordinator',
      'designer',
      'consolidation',
    ]);
  });

  test('kind canary may name any of the eight', () => {
    expect(CANARY_ROLES).toEqual(['developer', 'reviewer', ...SIX]);
    expect(canaryRequestProblem({ sha: SHA, workflows: [...SIX] })).toBeNull();
    expect(canaryRequestProblem({ sha: SHA, workflows: ['watch'] })).toMatch(/watch/);
    expect(canaryStarts({ sha: SHA, workflows: ['consolidation', 'coordinator'] })).toEqual([
      { file: 'consolidation.yml', inputs: { canary: 'true' } },
      { file: 'role-coordinator.yml', inputs: { mode: 'canary' } },
    ]);
  });

  test("each workflow's canary records under its own Role", () => {
    for (const role of CANARY_ROLES) {
      expect(canaryRoleOf(CANARY_WORKFLOWS[role])).toBe(role);
      expect(canaryRoleOf(`o/r/.github/workflows/${CANARY_WORKFLOWS[role]}@refs/heads/main`)).toBe(role);
    }
    expect(canaryRoleOf('o/r/.github/workflows/dispatcher.yml@refs/heads/main')).toBeNull();
  });
});

test.describe('the hold waits for every canary the merge started', () => {
  const merge: MainCommit = { sha: SHA, at: new Date(Date.now() - 5 * 60_000).toISOString(), subject: 'Change the Designer (#1400)' };
  let id = 1;
  const check = (role: string, conclusion: string): CanaryCheckRun => ({ id: id++, name: `Canary (${role})`, status: 'completed', conclusion, app: { slug: 'chesamel-bot' }, details_url: `https://run/${id}` });
  const roles = canaryRolesFor(['.github/workflows/role-designer.yml']);

  test('the Designer canary missing: pending, naming it; red: failed; all green: passed', () => {
    const now = new Date();
    const two = [check('developer', 'success'), check('reviewer', 'success')];
    expect(canaryState({ merge, checks: two, now, roles })).toMatchObject({ state: 'pending', missing: ['designer'] });
    expect(canaryHold(canaryState({ merge, checks: two, now, roles }), [])).toContain('`Canary (designer)`');
    expect(canaryState({ merge, checks: [...two, check('designer', 'failure')], now, roles })).toMatchObject({ state: 'failed', failed: [{ role: 'designer', why: 'failed' }] });
    expect(canaryState({ merge, checks: [...two, check('designer', 'success')], now, roles }).state).toBe('passed');
    // A merge that started only the two passes on them alone.
    expect(canaryState({ merge, checks: two, now }).state).toBe('passed');
  });

  test("the merge's files come from the single-commit API, both names of a rename", () => {
    expect(commitFiles({ files: [{ filename: 'a' }, { filename: 'b', previous_filename: '.github/workflows/role-designer.yml' }] })).toEqual(['a', 'b', '.github/workflows/role-designer.yml']);
    expect(commitFiles({})).toEqual([]);
    expect(commitFiles(null)).toEqual([]);
  });

  test('the breaker issue names how to run each failed canary again by hand', () => {
    const failed = canaryState({ merge, checks: [check('developer', 'success'), check('reviewer', 'success'), check('designer', 'failure')], now: new Date(), roles });
    if (failed.state !== 'failed') throw new Error('expected failed');
    const body = breakerIssue({ merge, failed: failed.failed, repo: 'o/r', run: 'https://run' }).body;
    expect(body).toContain('`role-designer.yml` in mode `canary`');
    const consolidation = canaryState({ merge, checks: [check('developer', 'success'), check('reviewer', 'success'), check('consolidation', 'failure')], now: new Date(), roles: ['developer', 'reviewer', 'consolidation'] });
    if (consolidation.state !== 'failed') throw new Error('expected failed');
    expect(breakerIssue({ merge, failed: consolidation.failed, repo: 'o/r', run: 'https://run' }).body).toContain('`consolidation.yml` with `canary` ticked');
  });
});

const summary = (finalMessage: string, extra: Partial<RunSummary> = {}): RunSummary => ({ finalMessage, turns: 3, refused: [], ...extra });
const ok = `{"canary":"reader","command":"${READER_COMMAND}","result":"pass"}`;
const reader = (role: string, over: Partial<CanaryRun> = {}): CanaryRun => ({ role, outcome: 'success', cap: '', seconds: 90, summary: summary('done'), answer: ok, ...over });

test.describe('each of the six records pass or fail', () => {
  const builder = '{"canary":"builder","files":"pass","git_status":"pass","check":"pass"}';

  for (const role of ['content-writer', 'seo-specialist', 'harness-developer'])
    test(`the ${role} canary (a builder copy) passes on the builder answer and fails on a failed step`, () => {
      const run: CanaryRun = { role, outcome: 'success', cap: '', seconds: 200, summary: summary(`ran\n${builder}`), answer: null };
      expect(judgeCanary(run).conclusion).toBe('success');
      expect(judgeCanary({ ...run, summary: summary(builder.replace('"check":"pass"', '"check":"fail"')) }).conclusion).toBe('failure');
      expect(judgeCanary({ ...run, outcome: 'failure' }).conclusion).toBe('failure');
    });

  for (const role of ['coordinator', 'designer', 'consolidation'])
    test(`the ${role} canary passes on the reader answer and fails otherwise`, () => {
      expect(judgeCanary(reader(role))).toMatchObject({ conclusion: 'success' });
      expect(judgeCanary(reader(role, { answer: ok.replace('pass', 'fail') }))).toMatchObject({ conclusion: 'failure', title: 'Its shell command failed' });
      expect(judgeCanary(reader(role, { answer: null })).title).toBe('No answer in the fixed shape');
      expect(judgeCanary(reader(role, { answer: '{"canary":"reviewer","command":"git diff --stat","result":"pass"}' })).conclusion).toBe('failure');
      expect(judgeCanary(reader(role, { summary: summary('done', { refused: ['Bash: git log -1 --oneline'] }) })).conclusion).toBe('failure');
      expect(judgeCanary(reader(role, { cap: 'turns' })).conclusion).toBe('failure');
      expect(judgeCanary(reader(role, { outcome: 'skipped', seconds: null })).conclusion).toBe('failure');
    });

  test('the reader answer is the fixed shape only', () => {
    expect(readerAnswer(ok)).toEqual({ result: 'pass' });
    expect(readerAnswer('{"canary":"reader","command":"ls","result":"pass"}')).toBeNull();
    expect(readerAnswer('not json')).toBeNull();
  });

  test('the reader prompt and schema are kept in the repository, and ask for a command every reader workflow allows', async () => {
    const prompt = readFileSync(CANARY_PROMPTS.reader, 'utf8');
    expect(prompt).toContain(`\`${READER_COMMAND}\``);
    expect(prompt).toContain(ok);
    const { $comment: _, ...schema } = JSON.parse(readFileSync(CANARY_SCHEMAS.reader, 'utf8'));
    expect(schema.properties.command).toEqual({ const: READER_COMMAND });
    // claude_args holds it in single quotes; `$comment` is dropped before.
    expect(JSON.stringify(schema)).not.toContain("'");
    const { coordinatorTools } = await import('../.github/agents/coordinator-rules');
    const { designerTools } = await import('../.github/agents/designer-rules');
    const { consolidationTools } = await import('../.github/agents/consolidation-rules');
    for (const tools of [coordinatorTools('split'), designerTools(), consolidationTools()]) expect(tools.allowed).toContain('Bash(git log:*)');
  });
});

test.describe('the usage limit', () => {
  const hit = "You've hit your limit · resets 3pm (UTC)";
  const now = new Date('2026-12-12T13:00:00Z');

  test('the Coordinator and Designer canaries wait as their runs do', () => {
    for (const role of ['coordinator', 'designer']) {
      expect(canaryWaits(role)).toBe(true);
      expect(canaryPlan(reader(role, { outcome: 'failure', summary: summary(hit), answer: null }), now, 0).do).toBe('wait');
    }
    for (const file of ['role-coordinator.yml', 'role-designer.yml']) {
      expect(WAITING_WORKFLOWS[file]).toContain('canary');
      const p: WaitPayload = { workflow: file, subject: 0, mode: 'canary', head: SHA, waits: 1, until: now.toISOString(), run_id: 5 };
      expect(waitPayloadProblem(p)).toBeNull();
      expect(retryInputs(p)).toEqual({ mode: 'canary', waits: '1' });
    }
  });

  test("Consolidation's canary can't wait (no job may start the wait), so the limit records a failure", () => {
    expect(canaryWaits('consolidation')).toBe(false);
    expect(WAITING_WORKFLOWS['consolidation.yml']).toBeUndefined();
    const p = canaryPlan(reader('consolidation', { outcome: 'failure', summary: summary(hit), answer: null }), now, 0);
    expect(p).toMatchObject({ do: 'record', verdict: { conclusion: 'failure', title: 'The usage limit' } });
  });
});

// ---------------------------------------------------------------------------
// The workflows

type Step = { id?: string; name?: string; if?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, string>; 'timeout-minutes'?: string | number };
type Job = { if?: string; needs?: string | string[]; permissions?: Record<string, string>; environment?: string; steps: Step[]; outputs?: Record<string, string> };
type Workflow = { on: { workflow_dispatch: { inputs: Record<string, { required?: boolean; options?: string[]; type?: string }> } }; concurrency?: { group: string }; jobs: Record<string, Job> };
const wf = (name: string) => parse(readFileSync(`.github/workflows/${name}`, 'utf8')) as Workflow;
const mintPermissions = (job: Job) => Object.keys(job.steps.find((s) => s.id === 'token')?.with ?? {}).filter((k) => k.startsWith('permission-'));
const writes = (w: Workflow) =>
  Object.entries(w.jobs)
    .flatMap(([name, j]) => Object.entries(j.permissions ?? {}).filter(([, v]) => v === 'write').map(([k]) => `${name}:${k}`))
    .sort();

/** The canary job every reader workflow adds: Checks write only, the answer artifact, canary-record.ts. */
function expectCanaryJob(w: Workflow, file: string, modelJob: string, ifCanary: string) {
  const c = w.jobs.canary;
  expect(c.if).toBe(`always() && ${ifCanary}`);
  expect(c.needs).toBe(modelJob);
  expect(c.permissions).toEqual({ actions: 'read' });
  expect(mintPermissions(c)).toEqual(['permission-checks']);
  expect(c.steps.find((s) => s.id === 'token')!.with!['permission-checks']).toBe('write');
  expect(c.steps.find((s) => s.uses?.startsWith('actions/download-artifact'))!.with).toMatchObject({ name: 'answer' });
  const record = c.steps.find((s) => s.id === 'record')!;
  expect(record.run).toBe('node .github/agents/canary-record.ts');
  expect(record.env).toMatchObject({ SHA: `\${{ needs.${modelJob}.outputs.canary_sha || github.sha }}`, OUTCOME: `\${{ needs.${modelJob}.outputs.outcome }}`, VERDICT_FILE: 'answer/answer.json' });
  expect(JOBS[`${file}:canary`]).toBe('bot');
}

/** The model job's canary steps: the fixed prompt in place of the context file, the reader shape, 10 minutes. */
function expectCanarySteps(job: Job, ifCanary: string, ifNot: string) {
  const step = (pred: (s: Step) => boolean) => job.steps.find(pred)!;
  expect(step((s) => s.name === 'Write the context file').if).toBe(ifNot);
  const prompt = step((s) => s.id === 'canary');
  expect(prompt.if).toBe(ifCanary);
  expect(prompt.run).toContain(CANARY_PROMPTS.reader);
  expect(prompt.run).toContain('.site-agent/context.md');
  expect(step((s) => s.id === 'claude')['timeout-minutes']).toBe(`\${{ ${ifCanary} && 10 || 30 }}`);
  for (const k of ['canary_sha', 'outcome', 'model_started', 'model_ended', 'summary']) expect(job.outputs?.[k], k).toBeDefined();
}

test.describe('role-designer.yml in mode canary', () => {
  const w = wf('role-designer.yml');

  test('mode canary needs no ticket, and has a group of its own', () => {
    expect(w.on.workflow_dispatch.inputs.mode.options).toEqual(['build', 'canary']);
    expect(w.on.workflow_dispatch.inputs.ticket.required).toBe(false);
    expect(w.concurrency!.group).toContain("inputs.mode == 'canary' && 'canary'");
  });

  test('the same steps as a real run, with the fixed prompt, the reader shape and 20 turns', () => {
    expectCanarySteps(w.jobs.work, "inputs.mode == 'canary'", "inputs.mode != 'canary'");
    expect(w.jobs.work.steps.find((s) => s.id === 'tools')!.env).toMatchObject({ CANARY: "${{ inputs.mode == 'canary' }}" });
    expect(w.jobs.work.steps.find((s) => s.name === 'Install the measuring tools')!.if).toBeUndefined();
  });

  test('no apply job: nothing is posted, closed or pushed; the canary job records it', () => {
    expect(w.jobs.apply.if).toBe("always() && inputs.mode != 'canary'");
    expectCanaryJob(w, 'role-designer.yml', 'work', "inputs.mode == 'canary'");
    expect(w.jobs['usage-limit'].needs).toEqual(['apply', 'canary']);
    expect(w.jobs['usage-limit'].if).toContain('needs.canary.outputs.wait');
  });

  test('no new write permission', () => {
    expect(writes(w)).toEqual(['usage-limit:actions']);
  });
});

test.describe('role-coordinator.yml in mode canary', () => {
  const w = wf('role-coordinator.yml');

  test('mode canary needs no ticket, and has a group of its own', () => {
    expect(w.on.workflow_dispatch.inputs.mode.options).toContain('canary');
    expect(w.jobs.work.steps.find((s) => s.name === 'A split or check names its ticket')!.if).toContain("inputs.mode != 'canary'");
    expect(w.concurrency!.group).toContain("inputs.mode == 'canary'");
  });

  test("the same steps as a split, with the fixed prompt, the reader shape and 20 turns", () => {
    expectCanarySteps(w.jobs.work, "inputs.mode == 'canary'", "inputs.mode != 'canary'");
    expect(w.jobs.preview.if).toBe("inputs.mode == 'check'");
    expect(w.jobs.work.steps.find((s) => s.id === 'tools')!.env).toMatchObject({ MODE: '${{ inputs.mode }}' });
  });

  test('no apply job: nothing is posted, split or closed; the canary job records it', () => {
    expect(w.jobs.apply.if).toBe("always() && inputs.mode != 'canary'");
    expect(w.jobs['slack-due'].if).toBe("inputs.mode == 'watch'");
    expectCanaryJob(w, 'role-coordinator.yml', 'work', "inputs.mode == 'canary'");
    expect(w.jobs['usage-limit'].needs).toEqual(['apply', 'canary']);
  });

  test('no new write permission', () => {
    expect(writes(w)).toEqual(['fix-round:actions', 'request-done:actions', 'usage-limit:actions']);
  });
});

test.describe('consolidation.yml with canary: true', () => {
  const w = wf('consolidation.yml');
  const source = readFileSync('.github/workflows/consolidation.yml', 'utf8');

  test('a boolean canary input on workflow_dispatch; the daily schedule is untouched', () => {
    expect(w.on.workflow_dispatch.inputs.canary).toMatchObject({ type: 'boolean', required: false });
    expect(source.match(/^\s*-?\s*cron:.*$/gm)).toEqual(["    - cron: '7 6 * * *'"]);
  });

  test('no check, no Apply, no Alert: the Consolidate job runs straight from the canary', () => {
    expect(w.jobs.decide.if).toContain('!inputs.canary');
    expect(w.jobs.work.if).toContain("inputs.canary && needs.decide.result == 'skipped'");
    expect(w.jobs.work.if).toContain('github.actor');
    expect(w.jobs.apply.if).toContain("needs.decide.outputs.due == 'true'");
    expectCanarySteps(w.jobs.work, 'inputs.canary', '!inputs.canary');
    expect(w.jobs.work.steps.find((s) => s.id === 'tools')!.env).toMatchObject({ CANARY: '${{ inputs.canary }}' });
    expect(w.jobs.work.steps.find((s) => s.id === 'summary')!.run).toBe('node .github/agents/run-summary-step.ts');
  });

  test('the canary job records it, and no job may start the usage-limit wait', () => {
    expectCanaryJob(w, 'consolidation.yml', 'work', 'inputs.canary');
    expect(w.jobs['usage-limit']).toBeUndefined();
    expect(writes(w)).toEqual([]);
  });
});

test.describe('the builder copies already carry the canary', () => {
  for (const role of ['content-writer', 'seo-specialist', 'harness-developer'] as const)
    test(`${CANARY_WORKFLOWS[role]} has mode canary and a canary job`, () => {
      const w = wf(CANARY_WORKFLOWS[role]);
      expect(w.on.workflow_dispatch.inputs.mode.options).toContain('canary');
      expect(w.jobs.canary.if).toBe("always() && inputs.mode == 'canary'");
      expect(JOBS[`${CANARY_WORKFLOWS[role]}:canary`]).toBe('bot');
    });
});

test.describe('the tools scripts', () => {
  const run = async (script: string, env: Record<string, string>) => {
    const { spawnSync } = await import('node:child_process');
    const r = spawnSync(process.execPath, [script], { env: { PATH: process.env.PATH ?? '', MODEL: 'claude-test', ...env }, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    return r.stdout;
  };

  test('a canary gets the reader shape and 20 turns from each reader tools script', async () => {
    for (const [script, env] of [
      ['.github/agents/coordinator-tools.ts', { MODE: 'canary' }],
      ['.github/agents/designer-tools.ts', { CANARY: 'true' }],
      ['.github/agents/consolidation-tools.ts', { CANARY: 'true' }],
    ] as const) {
      const out = await run(script, env);
      expect(out, script).toContain(`--max-turns ${CANARY_MAX_TURNS} `);
      expect(out, script).toContain(`"const":"${READER_COMMAND}"`);
    }
  });

  test('a real run keeps its own shape and caps', async () => {
    expect(await run('.github/agents/coordinator-tools.ts', { MODE: 'split' })).toContain('--max-turns 80 ');
    expect(await run('.github/agents/designer-tools.ts', { CANARY: 'false' })).toContain('--max-turns 80 ');
    expect(await run('.github/agents/designer-tools.ts', {})).not.toContain(READER_COMMAND);
  });
});
