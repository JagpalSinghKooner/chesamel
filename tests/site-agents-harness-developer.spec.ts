import { test, expect } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { developerTools, harnessDeveloperTools, plan, prRole, roleTitle, roleTools } from '../.github/agents/engine';
import { ticket } from '../.github/agents/fixtures';
import { RUN_RULES, requiredSteps, roleFromWorkflowRef } from '../.github/agents/required-steps';
import { WAITING_WORKFLOWS } from '../.github/agents/usage-limit';

// The Harness Developer Role (#630, ADR-0013 decision 1): builds gate tickets
// on GitHub Actions. Its tools, its place in the engine's Role lists, and the
// dispatcher starting it.

test('harness developer: the Developer’s commands, and never a push', () => {
  const dev = developerTools(630);
  const { allowed, banned } = harnessDeveloperTools(630);
  // The push job opens the pull request and pushes the branch, never the model (every builder's since #1161).
  expect(allowed).not.toContain('Bash(gh pr create:*)');
  // #969: its own skills in place of the Developer's (tests/site-agents-skills.spec.ts).
  for (const a of dev.allowed.filter((a) => !a.startsWith('Skill('))) expect(allowed).toContain(a);
  expect(banned).toContain('Bash(git push:*)');
  for (const b of dev.banned) expect(banned).toContain(b);
  expect(allowed.some((a) => /WebFetch|WebSearch|gh api|curl|wget/.test(a))).toBe(false);
  expect(roleTools('harness-developer', 7)).toEqual(harnessDeveloperTools(7));
});

test('prRole and roleTitle: a harness-developer ticket gets its own fix rounds, under its run name', () => {
  expect(prRole(['role:harness-developer', 'agent-pr'])).toBe('harness-developer');
  expect(roleTitle('harness-developer')).toBe('Harness Developer');
});

test('the dispatcher starts a harness-developer ticket once its workflow exists', () => {
  const t = ticket(630, { labels: ['ready-for-agent', 'role:harness-developer'] });
  expect(plan([t], new Set(['role-developer.yml'])).skipped[0].reason).toBe('no role-harness-developer.yml yet');
  expect(plan([t], new Set(['role-developer.yml', 'role-harness-developer.yml'])).start).toEqual([{ ticket: 630, role: 'harness-developer' }]);
});

const yml = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');
const HARNESS = 'role-harness-developer.yml';

test('role-harness-developer.yml is role-developer.yml with the Role swapped, its own push job, and no Report-job auto-merge', () => {
  const h = yml(HARNESS);
  expect(h).toMatch(/^name: Harness Developer$/m);
  expect(h).toMatch(/^permissions: \{\}$/m);
  expect(h.match(/^\s+ROLE: harness-developer$/gm)).toHaveLength(3);
  // dispatch.ts finds a running fix by `${roleTitle(role)}: fix #<n>`.
  expect(h).toContain(`run-name: "${roleTitle('harness-developer')}: \${{ inputs.mode }}`);
  // A Harness pull request is judged by its files (#658, ADR-0014).
  // chesamel-bot can't merge a workflow change, so the Report job's `gh pr merge`
  // is dropped; the push job turns auto-merge on with chesamel-maintainer's
  // token instead (#653, tests/site-agents-harness-auto-merge.spec.ts).
  expect(h).not.toContain('gh pr merge');
  const body = (s: string) =>
    s
      .slice(s.indexOf('\non:'))
      // #1161: each push job, compared on its own below and in tests/site-agents-builder-push.spec.ts.
      .replace(/\n {2}# The push job \(#1161[\s\S]*?\n {2}# end push job/, '')
      // The Developer's auto-merge step, which the Harness Developer drops.
      .replace(/\n {6}# #24 item 6:[\s\S]*?(?=\n {6}- name: API budget at the end)/, '')
      // #1293: the Harness Developer's own no-model `undo` mode (tests/site-agents-agent-undo.spec.ts): its revert step, and what skips the model for it.
      .replace(/\n {6}# #1293: an undo runs no model[\s\S]*?(?=\n {6}- name: Allowed commands)/, '')
      .replace(/\n {8}if: inputs\.mode != 'undo'(?=\n)/g, '')
      .replaceAll(" && inputs.mode != 'undo'", '')
      .replace('options: [build, rebase, fix, canary, undo]', 'options: [build, rebase, fix, canary]')
      .replace(' || [ "$MODE" = undo ]', '')
      .replace("(steps.claude.outputs.execution_file != '' || steps.revert.outcome == 'success')", "steps.claude.outputs.execution_file != ''")
      .replace("(steps.claude.outcome == 'success' || steps.revert.outcome == 'success')", "steps.claude.outcome == 'success'")
      .split('\n')
      .filter((l) => !/#1293/.test(l) && l !== '            .site-agent/undo.json')
      // #969: each Role installs its own plugin.
      .filter((l) => !/^\s+ROLE: (developer|harness-developer)$/.test(l) && !/^\s+- name: (Developer|Harness Developer)$/.test(l) && !/^ {10}plugins: (developer|harness-developer)@mattpocock-copy$/.test(l))
      .join('\n');
  expect(body(h)).toBe(body(yml('role-developer.yml')));
  expect(h).toContain('timeout-minutes: 120');
  expect(h).toContain("--max-turns ${{ inputs.mode == 'canary' && 20 || 300 }}");
});

test('the push job: gated, then chesamel-maintainer pushes, chesamel-bot opens the pull request', () => {
  const wf = parse(yml(HARNESS));
  const push = wf.jobs.push;
  expect(push.needs).toBe('work');
  expect(push.if).toBe("needs.work.result == 'success' && (needs.work.outputs.push == 'yes' || needs.work.outputs.outbox == 'yes')");
  expect(push.environment).toBe('agents');
  expect(push.permissions).toEqual({ actions: 'read' });
  const ids = push.steps.map((s: { id?: string; name?: string }) => s.id ?? s.name);
  const at = (id: string) => ids.indexOf(id);
  expect(at('token')).toBe(0);
  expect(at('gate')).toBeGreaterThan(at('token'));
  expect(at('workflows')).toBeGreaterThan(at('gate'));
  expect(at('maintainer')).toBeGreaterThan(at('workflows'));
  const maintainer = push.steps[at('maintainer')];
  expect(maintainer.if).toBe("steps.gate.outputs.ok == 'true' && steps.workflows.outputs.ok == 'true'");
  expect(maintainer.with).toEqual({
    'app-id': '${{ secrets.CHESAMEL_MAINTAINER_APP_ID }}',
    'private-key': '${{ secrets.CHESAMEL_MAINTAINER_PRIVATE_KEY }}',
    'permission-contents': 'write',
    'permission-pull-requests': 'write', // #653: auto-merge
    'permission-workflows': 'write',
  });
  const gate = push.steps[at('gate')];
  expect(gate.run).toBe('node .github/agents/harness-push.ts gate');
  // #1161: a run with nothing to push (a stop, a body-only fix) mints no key.
  expect(gate.if).toBe("needs.work.outputs.push == 'yes'");
  expect(gate.env.JOB_TOKEN).toBe('${{ github.token }}');
  const pushStep = push.steps.find((s: { run?: string }) => s.run === 'node .github/agents/builder-push.ts push');
  expect(pushStep.if).toBe("steps.gate.outputs.ok == 'true' && steps.workflows.outputs.ok == 'true'");
  expect(pushStep.env.PUSH_URL).toContain('${{ steps.maintainer.outputs.token }}');
  const outbox = push.steps.find((s: { run?: string }) => s.run === 'node .github/agents/builder-push.ts outbox');
  expect(outbox.env.GITHUB_TOKEN).toBe('${{ steps.token.outputs.token }}');
  // A branch the gate or the workflow check refused gets only their stop.
  expect(outbox.if).toBe("needs.work.outputs.push != 'yes' || steps.push.outputs.pushed == 'yes'");
  expect(push.steps.some((s: { if?: string }) => s.if === 'failure()')).toBe(true);
  // The Report job reads the push job's labels, and a rebase is marked only once pushed.
  expect(wf.jobs.report.needs).toEqual(['work', 'push']);
  expect(wf.jobs['mark-rebase'].if).toContain("needs.push.result == 'success'");
  // The model never pushes: the work job's checkout keeps no credentials.
  const checkout = wf.jobs.work.steps.find((s: { uses?: string; with?: { 'fetch-depth'?: number } }) => s.uses?.startsWith('actions/checkout') && s.with?.['fetch-depth'] === 0);
  expect(checkout.with['persist-credentials']).toBe(false);
  const bundle = wf.jobs.work.steps.find((s: { id?: string }) => s.id === 'bundle');
  expect(bundle.run).toBe('node .run-summary/.github/agents/builder-push.ts bundle');
});

// ADR-0013 decision 2: only the Harness Developer's push step mints chesamel-maintainer's key.
test('no workflow but the Harness Developer’s push step names the maintainer secrets', () => {
  const sites: string[] = [];
  const files = [
    ...readdirSync('.github/workflows').map((f) => `.github/workflows/${f}`),
    ...readdirSync('.github/actions', { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => `${d.parentPath}/${d.name}`),
  ];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes('CHESAMEL_MAINTAINER_')) continue;
    expect(file).toBe(`.github/workflows/${HARNESS}`);
    const jobs = parse(text).jobs as Record<string, { steps?: { id?: string; with?: Record<string, string>; env?: Record<string, string>; run?: string }[] }>;
    for (const [job, j] of Object.entries(jobs)) {
      for (const step of j.steps ?? []) if (JSON.stringify(step).includes('CHESAMEL_MAINTAINER_')) sites.push(`${job}:${step.id}`);
    }
    // Twice, both on the one mint step: no other line, comment included.
    expect(text.match(/CHESAMEL_MAINTAINER_/g)).toHaveLength(2);
  }
  expect(sites).toEqual(['push:maintainer']);
});

test('the Harness Developer has its Role folder and run rules, with Required steps the backstop reads', () => {
  for (const f of ['site-agents/harness-developer/role.md', 'site-agents/harness-developer/lessons.md', '.github/agents/run-harness-developer.md']) {
    expect(existsSync(f), f).toBe(true);
  }
  const rules = readFileSync('.github/agents/run-harness-developer.md', 'utf8');
  expect(rules).toContain('You are the Harness Developer');
  expect(rules).toContain('{TICKET}');
  // The push job, not the model, pushes and opens the pull request.
  expect(rules).toContain('.site-agent/pr-title.txt');
  expect(rules).toContain('.site-agent/pr.md');
  expect(rules).toContain('Never run `git push`');
  // Decisions are the Decider's with the Project Manager (ADR-0013 decision 1).
  expect(rules).toContain('`docs/adr/**`');
  expect(rules).toContain('`GLOSSARY.md`');
  expect(RUN_RULES['harness-developer']).toBe('run-harness-developer.md');
  expect(requiredSteps('harness-developer').flatMap((s) => s.commands)).toEqual(['npm run check', 'npx playwright test <specs>']);
  expect(roleFromWorkflowRef(`o/r/.github/workflows/${HARNESS}@refs/heads/main`)).toBe('harness-developer');
});

test('a Harness Developer run waits out the usage limit like every Role', () => {
  // #1289: its copy of the Developer's canary waits too.
  expect(WAITING_WORKFLOWS[HARNESS]).toEqual(['build', 'fix', 'rebase', 'canary']);
});

test('the status issue updates when a Harness Developer run finishes', () => {
  const on = parse(yml('status.yml')).on.workflow_run.workflows as string[];
  expect(on).toContain(parse(yml(HARNESS)).name);
});

test('a body-only fix makes no commit, and its review starts again on the same head (#793, was #348)', () => {
  const md = readFileSync('.github/agents/run-harness-developer.md', 'utf8');
  const fix = md.slice(md.indexOf('### Mode `fix`'), md.indexOf('## Required steps'));
  expect(fix).not.toContain('--allow-empty');
  expect(fix).toContain('the Report job starts `Agent review` again on the same head, with no CI re-run on an unchanged tree');
  expect(fix).not.toContain('git push origin');
});
