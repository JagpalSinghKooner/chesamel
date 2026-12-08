import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SESSION_TOOLS, SESSION_TOOLS_ARG, allowRules, allowedToolNames, missingTools, renderTools, sessionTools } from '../.github/agents/session-tools';
import { roleTools } from '../.github/agents/engine';
import { reviewerTools } from '../.github/agents/review-rules';
import { coordinatorTools } from '../.github/agents/coordinator-rules';
import { designerTools } from '../.github/agents/designer-rules';
import { consolidationTools } from '../.github/agents/consolidation-rules';

// #659: Claude Code on Linux leaves Glob and Grep out of a session unless
// they are named in `--allowedTools` at session start; an allow rule in the
// settings file doesn't bring them back. Every claude-code-action step names
// them, and the run summary shows which allowed tools the session lacked.

const WORKFLOWS = '.github/workflows';
const workflows = readdirSync(WORKFLOWS).filter((f) => f.endsWith('.yml'));

/** Each claude-code-action step in a workflow, from its `uses:` line to the next step. */
function actionSteps(text: string): string[] {
  const steps: string[] = [];
  let at = text.indexOf('uses: anthropics/claude-code-action');
  while (at !== -1) {
    const next = text.indexOf('\n      - ', at);
    steps.push(text.slice(at, next === -1 ? undefined : next));
    at = text.indexOf('uses: anthropics/claude-code-action', at + 1);
  }
  return steps;
}

/** The `args=` line a workflow's "tools" step prints, run as the workflow runs it. */
function generatedArgs(text: string): string {
  const tools = text.slice(text.indexOf('id: tools'));
  const script = /run: node (\.github\/agents\/[a-z-]+\.ts)/.exec(tools)?.[1];
  expect(script, 'the tools step runs one script').toBeTruthy();
  const out = execFileSync('node', [script!], { encoding: 'utf8', env: { ...process.env, MODEL: 'claude-opus-5-5', MODE: 'split', DIARIES: '', TICKET: '659', GITHUB_OUTPUT: '' } });
  const line = out.split('\n').find((l) => l.startsWith('--model '));
  expect(line, `${script} prints its arguments`).toBeTruthy();
  return line!;
}

test.describe('every session names Glob and Grep at its start', () => {
  test('the argument names exactly Glob and Grep, as one --allowedTools value', () => {
    expect(SESSION_TOOLS).toEqual(['Glob', 'Grep']);
    expect(SESSION_TOOLS_ARG).toBe('--allowedTools Glob,Grep');
  });

  test('there is a claude-code-action step to check', () => {
    expect(workflows.flatMap((f) => actionSteps(readFileSync(join(WORKFLOWS, f), 'utf8'))).length).toBeGreaterThanOrEqual(8);
  });

  for (const f of workflows) {
    const text = readFileSync(join(WORKFLOWS, f), 'utf8');
    const steps = actionSteps(text);
    if (!steps.length) continue;
    test(`${f}: each claude-code-action step passes it in claude_args`, () => {
      for (const step of steps) {
        const args = /\n\s+claude_args: (.*)/.exec(step)?.[1];
        expect(args, `${f} sets claude_args`).toBeTruthy();
        const line = args === '${{ steps.tools.outputs.args }}' ? generatedArgs(text) : args!;
        // The action reads every value after --allowedTools up to the next flag, so the next word must be a flag or nothing.
        expect(line, `${f}'s claude_args`).toMatch(/--allowedTools Glob,Grep( --|$)/);
      }
    });
  }
});

test.describe('nothing is widened', () => {
  const lists: [string, { allowed: string[]; banned: string[] }][] = [
    ...['developer', 'content-writer', 'seo-specialist', 'harness-developer'].map((r) => [r, roleTools(r, 659)] as [string, { allowed: string[]; banned: string[] }]),
    ['reviewer', reviewerTools(null)],
    ['coordinator split', coordinatorTools('split')],
    ['coordinator check', coordinatorTools('check')],
    ['designer', designerTools()],
    ['consolidation', consolidationTools()],
  ];
  for (const [name, { allowed, banned }] of lists) {
    test(`${name} already allows Glob and Grep and bans neither`, () => {
      for (const tool of SESSION_TOOLS) {
        expect(allowed).toContain(tool);
        expect(banned).not.toContain(tool);
      }
    });
  }
});

const init = (tools?: unknown) => ({ type: 'system', subtype: 'init', ...(tools === undefined ? {} : { tools }) });
const result = { type: 'result', subtype: 'success', num_turns: 3, result: 'Done.', permission_denials: [] };
const file = (...m: unknown[]) => JSON.stringify(m);

test.describe('the run summary lists the session tools', () => {
  test("reads the tools from the init message, else null", () => {
    expect(sessionTools(file(init(['Bash', 'Read', 'Glob']), result))).toEqual(['Bash', 'Read', 'Glob']);
    expect(sessionTools(file(init(), result))).toBeNull();
    expect(sessionTools(file(result))).toBeNull();
    expect(sessionTools('')).toBeNull();
    expect(sessionTools([JSON.stringify(init(['Read', 7, 'Grep'])), JSON.stringify(result)].join('\n'))).toEqual(['Read', 'Grep']);
  });

  test('allowed rules become tool names, once each', () => {
    expect(allowedToolNames(['Read', 'Bash(git:*)', 'Bash(ls:*)', 'WebFetch(domain:chesamel.com)', 'Grep'])).toEqual(['Read', 'Bash', 'WebFetch', 'Grep']);
  });

  test('the settings JSON gives the allow rules, else Glob and Grep alone', () => {
    expect(allowRules(JSON.stringify({ permissions: { allow: ['Read', 'Glob'], deny: [] } }))).toEqual(['Read', 'Glob']);
    expect(allowRules(undefined)).toEqual(['Glob', 'Grep']);
    expect(allowRules('')).toEqual(['Glob', 'Grep']);
    expect(allowRules('{{')).toEqual(['Glob', 'Grep']);
    expect(allowRules(JSON.stringify({ permissions: { allow: [1] } }))).toEqual(['Glob', 'Grep']);
  });

  test('flags each allowed tool the session lacked', () => {
    const allowed = roleTools('developer', 659).allowed;
    // #969: the Developer also allows its skills, so a session has the Skill tool too.
    expect(missingTools(['Bash', 'Read', 'Edit', 'MultiEdit', 'Write', 'TodoWrite', 'Skill'], allowed)).toEqual(['Glob', 'Grep']);
    expect(missingTools(['Bash', 'Read', 'Glob', 'Grep', 'Edit', 'MultiEdit', 'Write', 'TodoWrite', 'Skill'], allowed)).toEqual([]);
    expect(missingTools(['Bash', 'Read', 'Glob', 'Grep', 'Edit', 'MultiEdit', 'Write', 'TodoWrite'], allowed)).toEqual(['Skill']);
  });

  test('renders the tools and what is missing, or says it is unknown', () => {
    const md = renderTools(['Read', 'Bash'], ['Read', 'Glob', 'Grep', 'Bash(git:*)']);
    expect(md).toContain('**Session tools** (2): Bash, Read');
    expect(md).toContain('**Allowed but missing from the session** (2, #659): Glob, Grep');
    expect(renderTools(['Read', 'Glob', 'Grep'], ['Read', 'Glob', 'Grep'])).toContain('**Allowed but missing from the session:** none');
    expect(renderTools(null, ['Glob'])).toContain('unknown');
  });

  test('run-summary-step.ts writes it to the step summary and warns on a missing tool', () => {
    const dir = mkdtempSync(join(tmpdir(), 'session-tools-'));
    const exec = join(dir, 'execution.json');
    const summary = join(dir, 'summary.md');
    writeFileSync(exec, file(init(['Bash', 'Read']), result));
    writeFileSync(summary, '');
    const settings = JSON.stringify({ permissions: { allow: ['Read', 'Glob', 'Grep', 'Bash(git:*)'], deny: [] } });
    const out = execFileSync('node', ['.github/agents/run-summary-step.ts'], { encoding: 'utf8', env: { ...process.env, EXECUTION_FILE: exec, SETTINGS: settings, ROLE: 'developer', GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: '' } });
    expect(out).toContain('::warning::Allowed but missing from the session (#659): Glob, Grep');
    const md = readFileSync(summary, 'utf8');
    expect(md).toContain('## Run summary');
    expect(md).toContain('**Refused commands:** none');
    expect(md).toContain('**Session tools** (2): Bash, Read');
    expect(md).toContain('Glob, Grep');

    writeFileSync(exec, file(init(['Bash', 'Read', 'Glob', 'Grep']), result));
    const clean = execFileSync('node', ['.github/agents/run-summary-step.ts'], { encoding: 'utf8', env: { ...process.env, EXECUTION_FILE: exec, SETTINGS: settings, ROLE: 'developer', GITHUB_STEP_SUMMARY: '', GITHUB_OUTPUT: '' } });
    expect(clean).not.toContain('::warning::Allowed but missing');
    expect(clean).toContain('**Allowed but missing from the session:** none');
  });

  for (const f of workflows) {
    const text = readFileSync(join(WORKFLOWS, f), 'utf8');
    if (!text.includes('run-summary-step.ts')) continue;
    test(`${f}: the Run summary step gets the Role's settings`, () => {
      const step = text.slice(text.indexOf('- name: Run summary'));
      const end = step.indexOf('run-summary-step.ts');
      expect(step.slice(0, end)).toContain('SETTINGS: ${{ steps.tools.outputs.settings }}');
    });
  }
});
