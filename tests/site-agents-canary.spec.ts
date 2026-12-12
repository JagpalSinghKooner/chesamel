import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import {
  CANARY_MAX_MINUTES,
  CANARY_MAX_TURNS,
  CANARY_MODE,
  CANARY_PROMPTS,
  CANARY_WORKFLOWS,
  builderAnswer,
  canaryCheck,
  canaryPlan,
  canaryRequestProblem,
  canaryStarts,
  checkRunBody,
  judgeCanary,
  reviewerAnswer,
  type CanaryRun,
} from '../.github/agents/canary-rules';
import { payloadProblem, roleTools, type Payload } from '../.github/agents/engine';
import { senderProblem } from '../.github/agents/dispatch-sender';
import { retryDecision, retryInputs, waitPayloadProblem, WAITING_WORKFLOWS, type WaitPayload } from '../.github/agents/usage-limit';
import type { RunSummary } from '../.github/agents/run-summary';

// #1289 (ADR-0020 decisions 1 and 3): a canary is a short, real agent run on
// main with no ticket and no pull request, for the Developer (role-developer.yml
// in mode `canary`) and the Reviewer (review.yml with `canary: true`). It posts
// one `Canary (<role>)` check on the commit it ran on, as chesamel-bot, and
// nothing on any issue or pull request.

const SHA = 'a'.repeat(40);
const summary = (finalMessage: string, extra: Partial<RunSummary> = {}): RunSummary => ({ finalMessage, turns: 6, refused: [], ...extra });
const passing = '{"canary":"builder","files":"pass","git_status":"pass","check":"pass"}';
const run = (over: Partial<CanaryRun> = {}): CanaryRun => ({ role: 'developer', outcome: 'success', cap: '', seconds: 180, summary: summary(`All three ran.\n${passing}`), answer: null, ...over });

test.describe('judging a canary', () => {
  test('caps are far below a real run: 20 turns and 10 minutes', () => {
    expect(CANARY_MAX_TURNS).toBe(20);
    expect(CANARY_MAX_MINUTES).toBe(10);
  });

  test('a Developer canary passes when its three commands passed and nothing was refused', () => {
    expect(judgeCanary(run())).toMatchObject({ conclusion: 'success' });
  });

  test('over 20 turns is a failure', () => {
    const v = judgeCanary(run({ cap: 'turns', outcome: 'failure' }));
    expect(v.conclusion).toBe('failure');
    expect(v.title).toContain('20 turns');
  });

  test('over 10 minutes is a failure, even when the model answered', () => {
    const v = judgeCanary(run({ seconds: CANARY_MAX_MINUTES * 60 }));
    expect(v.conclusion).toBe('failure');
    expect(v.title).toContain('10 minutes');
    // The step's own timeout stops it at 10 minutes: a failed step that long is the time cap too.
    expect(judgeCanary(run({ outcome: 'failure', seconds: 601, summary: null })).title).toContain('10 minutes');
  });

  test('a model step that failed, or never started, is a failure', () => {
    expect(judgeCanary(run({ outcome: 'failure', seconds: 40 }))).toMatchObject({ conclusion: 'failure' });
    const never = judgeCanary(run({ outcome: 'skipped', seconds: null, summary: null }));
    expect(never.conclusion).toBe('failure');
    expect(never.title).toMatch(/never started/);
  });

  test('a refused command or a Required step that could not run is a failure', () => {
    expect(judgeCanary(run({ summary: summary(passing, { refused: ['Bash: npm run check'] }) })).conclusion).toBe('failure');
    expect(judgeCanary(run({ summary: summary(passing, { blocked: [{ step: 'Checks', command: 'npm run check', error: 'denied' }] }) })).conclusion).toBe('failure');
  });

  test('a step the model reports failed, or an answer in the wrong shape, is a failure', () => {
    const v = judgeCanary(run({ summary: summary('{"canary":"builder","files":"pass","git_status":"pass","check":"fail"}') }));
    expect(v.conclusion).toBe('failure');
    expect(v.summary).toContain('`check`: fail');
    expect(judgeCanary(run({ summary: summary('I ran them all and they passed.') })).conclusion).toBe('failure');
  });

  test('the builder answer is the last JSON object of the final message, in the fixed shape', () => {
    expect(builderAnswer(`text {"x":1}\n${passing}`)).toEqual({ files: 'pass', git_status: 'pass', check: 'pass' });
    expect(builderAnswer('{"canary":"builder","files":"pass","git_status":"ok","check":"pass"}')).toBeNull();
    expect(builderAnswer('')).toBeNull();
  });

  test('a Reviewer canary passes on its fixed verdict shape with its one command passed', () => {
    const ok = '{"canary":"reviewer","command":"git diff --stat","result":"pass"}';
    expect(reviewerAnswer(ok)).toEqual({ result: 'pass' });
    expect(reviewerAnswer('{"canary":"reviewer","result":"maybe"}')).toBeNull();
    expect(judgeCanary(run({ role: 'reviewer', answer: ok, summary: summary('done') }))).toMatchObject({ conclusion: 'success' });
    expect(judgeCanary(run({ role: 'reviewer', answer: ok.replace('pass', 'fail'), summary: summary('done') })).conclusion).toBe('failure');
    expect(judgeCanary(run({ role: 'reviewer', answer: null, summary: summary('done') })).conclusion).toBe('failure');
  });
});

test.describe('the usage limit', () => {
  const hit = "You've hit your limit · resets 3pm (UTC)";
  const now = new Date('2026-12-10T13:00:00Z');

  test('a canary on the usage limit waits and records nothing, neither pass nor fail', () => {
    const p = canaryPlan(run({ outcome: 'failure', summary: summary(hit) }), now, 0);
    expect(p.do).toBe('wait');
  });

  test('the 4th limit hit records a failure', () => {
    const p = canaryPlan(run({ outcome: 'failure', summary: summary(hit) }), now, 3);
    expect(p).toMatchObject({ do: 'record', verdict: { conclusion: 'failure' } });
  });

  test('no limit: the judged result is recorded', () => {
    expect(canaryPlan(run(), now, 0)).toMatchObject({ do: 'record', verdict: { conclusion: 'success' } });
  });

  test('the wait workflow takes a canary, with no subject but its commit, and starts it again', () => {
    expect(WAITING_WORKFLOWS['role-developer.yml']).toContain(CANARY_MODE);
    expect(WAITING_WORKFLOWS['review.yml']).toContain(CANARY_MODE);
    const p: WaitPayload = { workflow: 'review.yml', subject: 0, mode: 'canary', head: SHA, waits: 1, until: now.toISOString(), run_id: 5 };
    expect(waitPayloadProblem(p)).toBeNull();
    expect(waitPayloadProblem({ ...p, head: 'main' })).toMatch(/commit/);
    expect(waitPayloadProblem({ ...p, mode: 'review' })).toMatch(/subject/);
    expect(retryInputs(p)).toEqual({ canary: 'true', waits: '1' });
    expect(retryInputs({ ...p, workflow: 'role-developer.yml' })).toEqual({ mode: 'canary', waits: '1' });
    expect(retryDecision(p, { open: false, labels: [], newerRuns: [] })).toEqual({ retry: true });
    expect(retryDecision(p, { open: false, labels: [], newerRuns: [{ id: 9, title: 'Agent review: canary' }] })).toMatchObject({ retry: false });
    expect(retryDecision(p, { open: false, labels: [], newerRuns: [{ id: 9, title: 'Agent review: #12' }] })).toEqual({ retry: true });
  });
});

test.describe('the record', () => {
  test('one check run named Canary (<role>) on the commit, linking the run', () => {
    expect(canaryCheck('developer')).toBe('Canary (developer)');
    expect(canaryCheck('reviewer')).toBe('Canary (reviewer)');
    const body = checkRunBody({ role: 'developer', sha: SHA, runUrl: 'https://run', verdict: { conclusion: 'failure', title: 't', summary: 's' } });
    expect(body).toMatchObject({ name: 'Canary (developer)', head_sha: SHA, status: 'completed', conclusion: 'failure', details_url: 'https://run' });
    expect(body.output.summary).toContain('https://run');
  });
});

test.describe('starting a canary', () => {
  test('kind canary comes from chesamel-bot only, naming the workflows and the commit', () => {
    const p: Payload = { kind: 'canary', ticket: null, actor: 'chesamel-bot[bot]', message: 'after #1', canary: { sha: SHA, workflows: ['developer', 'reviewer'] } };
    expect(payloadProblem(p)).toBeNull();
    expect(payloadProblem({ ...p, actor: 'JagpalSinghKooner' })).toMatch(/chesamel-bot/);
    expect(payloadProblem({ ...p, canary: undefined })).toMatch(/canary/);
    expect(senderProblem('canary', 'chesamel-bot[bot]')).toBeNull();
    expect(senderProblem('canary', 'github-actions[bot]')).toMatch(/only chesamel-bot/);
    expect(senderProblem('canary', 'JagpalSinghKooner')).toMatch(/only chesamel-bot/);
  });

  test('the request names known workflows and a 40-character commit', () => {
    expect(canaryRequestProblem({ sha: SHA, workflows: ['developer'] })).toBeNull();
    expect(canaryRequestProblem({ sha: 'abc', workflows: ['developer'] })).toMatch(/commit/);
    expect(canaryRequestProblem({ sha: SHA, workflows: [] })).toMatch(/workflow/);
    // #1291: the other six model workflows are known too.
    expect(canaryRequestProblem({ sha: SHA, workflows: ['designer'] })).toBeNull();
    expect(canaryRequestProblem({ sha: SHA, workflows: ['dispatcher'] })).toMatch(/dispatcher/);
    expect(canaryRequestProblem(null)).not.toBeNull();
  });

  test('each workflow starts by workflow_dispatch with its canary inputs', () => {
    expect(CANARY_WORKFLOWS).toMatchObject({ developer: 'role-developer.yml', reviewer: 'review.yml' });
    expect(canaryStarts({ sha: SHA, workflows: ['developer', 'reviewer'] })).toEqual([
      { file: 'role-developer.yml', inputs: { mode: 'canary' } },
      { file: 'review.yml', inputs: { canary: 'true' } },
    ]);
  });

  test("a builder canary's tools are the Role's own, with no ticket", () => {
    expect(roleTools('developer', 0)).toEqual(roleTools('developer', 1289));
  });

  test('the fixed prompts are kept in the repository', () => {
    const builder = readFileSync(CANARY_PROMPTS.builder, 'utf8');
    for (const c of ['`ls`', '`git status`', '`npm run check`']) expect(builder).toContain(c);
    expect(builder).toMatch(/never commit/i);
    const reviewer = readFileSync(CANARY_PROMPTS.reviewer, 'utf8');
    expect(reviewer).toContain('`git diff --stat`');
  });
});

type Step = { id?: string; name?: string; if?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, string>; 'timeout-minutes'?: string | number };
type Job = { if?: string; needs?: string | string[]; permissions?: Record<string, string>; environment?: string; steps: Step[]; outputs?: Record<string, string> };
const wf = (name: string) => parse(readFileSync(`.github/workflows/${name}`, 'utf8')) as { on: { workflow_dispatch: { inputs: Record<string, { required?: boolean; options?: string[] }> } }; jobs: Record<string, Job> };
const mintPermissions = (job: Job) => Object.keys(job.steps.find((s) => s.id === 'token')?.with ?? {}).filter((k) => k.startsWith('permission-'));

test.describe('role-developer.yml in mode canary', () => {
  const w = wf('role-developer.yml');
  const work = w.jobs.work;
  const step = (pred: (s: Step) => boolean) => work.steps.find(pred)!;

  test('mode canary needs no ticket', () => {
    expect(w.on.workflow_dispatch.inputs.mode.options).toContain('canary');
    expect(w.on.workflow_dispatch.inputs.ticket.required).toBe(false);
    // Every other mode still needs one.
    expect(step((s) => s.id === 'guard').run).toContain('needs a ticket');
  });

  test('the same steps as a real run, with the fixed prompt in place of the ticket', () => {
    expect(step((s) => s.id === 'guard').if).toBe("inputs.mode != 'canary'");
    expect(step((s) => s.id === 'context').if).toContain("inputs.mode != 'canary'");
    const prompt = step((s) => s.id === 'canary');
    expect(prompt.if).toBe("inputs.mode == 'canary'");
    expect(prompt.run).toContain(CANARY_PROMPTS.builder);
    expect(prompt.run).toContain('.site-agent/context.md');
    // Install, tools, the model step and the run summary run as in any run.
    for (const name of ['Install', 'Allowed commands', 'Developer', 'Run summary']) expect(step((s) => s.name === name).if ?? '').not.toContain('canary');
  });

  test('caps: 20 turns and 10 minutes for a canary, the real caps otherwise', () => {
    const claude = step((s) => s.id === 'claude');
    expect(claude.with!.claude_args).toContain("--max-turns ${{ inputs.mode == 'canary' && 20 || 300 }}");
    expect(claude['timeout-minutes']).toBe("${{ inputs.mode == 'canary' && 10 || 120 }}");
  });

  test('nothing is pushed or posted: no bundle, no push, no Report job, no pull request write', () => {
    expect(step((s) => s.id === 'bundle').if).toContain("inputs.mode != 'canary'");
    expect(w.jobs.push.if).toContain("needs.work.outputs.push == 'yes'");
    expect(w.jobs.report.if).toBe("always() && inputs.mode != 'canary'");
    expect(w.jobs['mark-rebase'].if).toContain("inputs.mode == 'rebase'");
    expect(w.jobs['review-again'].needs).toBe('report');
  });

  test('the canary job records the result with a token that can only post a check', () => {
    const c = w.jobs.canary;
    expect(c.if).toBe("always() && inputs.mode == 'canary'");
    expect(c.permissions).toEqual({});
    expect(mintPermissions(c)).toEqual(['permission-checks']);
    expect(c.steps.find((s) => s.id === 'token')!.with!['permission-checks']).toBe('write');
    // A work job that died before the canary's prompt step still records its failure, on the run's own commit.
    expect(c.steps.find((s) => s.run?.includes('canary-record.ts'))!.env).toMatchObject({ SHA: '${{ needs.work.outputs.canary_sha || github.sha }}', CAP: '${{ needs.work.outputs.cap }}' });
    expect(w.jobs['usage-limit'].needs).toEqual(['report', 'canary']);
  });
});

test.describe('review.yml with canary: true', () => {
  const w = wf('review.yml');

  test('canary needs no pull request', () => {
    expect(w.on.workflow_dispatch.inputs.canary).toBeDefined();
    expect(w.on.workflow_dispatch.inputs.pr.required).toBe(false);
  });

  test('no gate, no verdict, no Agent review: the Review job runs straight from the canary', () => {
    expect(w.jobs.gate.if).toContain('!inputs.canary');
    expect(w.jobs.review.if).toContain("inputs.canary && needs.gate.result == 'skipped'");
    // Only the Project Manager, chesamel-bot or the dispatcher's own token starts one.
    expect(w.jobs.review.if).toContain('github.actor');
    expect(w.jobs.verdict.if).toContain("needs.gate.outputs.go == 'review'");
    const steps = w.jobs.review.steps;
    expect(steps.find((s) => s.name === "The pull request's head, read only")!.if).toBe('!inputs.canary');
    expect(steps.find((s) => s.name === 'Write the prompt file')!.if).toBe('!inputs.canary');
    expect(steps.find((s) => s.id === 'canary')!.run).toContain(CANARY_PROMPTS.reviewer);
    expect(steps.find((s) => s.id === 'tools')!.env).toMatchObject({ CANARY: '${{ inputs.canary }}' });
    expect(steps.find((s) => s.id === 'claude')!['timeout-minutes']).toBe('${{ inputs.canary && 10 || 30 }}');
  });

  test('the canary job records the result with a token that can only post a check', () => {
    const c = w.jobs.canary;
    expect(c.if).toBe('always() && inputs.canary');
    expect(c.permissions).toEqual({ actions: 'read' });
    expect(mintPermissions(c)).toEqual(['permission-checks']);
    expect(c.steps.find((s) => s.id === 'record')!.env).toMatchObject({ SHA: '${{ needs.review.outputs.canary_sha || github.sha }}' });
    expect(w.jobs['usage-limit'].needs).toEqual(['verdict', 'canary']);
  });
});
