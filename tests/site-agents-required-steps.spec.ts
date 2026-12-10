import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  RUN_RULES,
  blockedSteps,
  commandKey,
  parseRequiredSteps,
  requiredSteps,
  requiredStepsSection,
  roleFromWorkflowRef,
  runsCommand,
  type RequiredRole,
} from '../.github/agents/required-steps';
import { decode, encode, render } from '../.github/agents/run-summary';
import { parseOutput } from '../.github/agents/coordinator-rules';
import { parseOutput as parseDesignerOutput } from '../.github/agents/designer-rules';
import { TITLES, nextAction, outcomeOf, parseVerdict, posted, roundsUsed, type Schema } from '../.github/agents/review-rules';
import { PASS, SEND_BACK } from '../.github/agents/review-fixtures';

// Loud failures (#171, ADR-0010 decision 1): each Role's `## Required steps`,
// read by one module; the backstop that stops a run whose Required command was
// refused and never ran (Q2); and the `blocked` answer of the Reviewer and the
// Coordinator (Q3), and the Designer (Q5). The scripts that post to GitHub run here against a fake
// fetch, so what they would post is checked, not only their source.

const ROLES = Object.keys(RUN_RULES) as RequiredRole[];
const REFUSAL = "Claude requested permissions to use Bash, but you haven't granted it yet.";

// ---------------------------------------------------------------------------
// Execution-file fixtures, in claude-code-action's shape

type Msg = Record<string, unknown>;
let ids = 0;
/** One Bash call and its result: `refused`, `ok`, or `error` (ran and failed). */
function bash(command: string, outcome: 'refused' | 'ok' | 'error'): { msgs: Msg[]; denial?: Msg } {
  const id = `toolu_${++ids}`;
  const text = outcome === 'refused' ? REFUSAL : outcome === 'ok' ? 'Wrote 4 files' : 'Error: page.goto: net::ERR_NAME_NOT_RESOLVED';
  return {
    msgs: [
      { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: outcome !== 'ok', content: text }] } },
    ],
    denial: outcome === 'refused' ? { tool_name: 'Bash', tool_use_id: id, tool_input: { command } } : undefined,
  };
}
/** A whole run: the calls in order, then the result message listing every refusal (left out with `killed`, as a capped run has none). */
function run(calls: ReturnType<typeof bash>[], o: { killed?: boolean; text?: string } = {}): string {
  const msgs: Msg[] = [{ type: 'system', subtype: 'init' }, ...calls.flatMap((c) => c.msgs)];
  if (!o.killed) msgs.push({ type: 'result', subtype: 'success', num_turns: 12, result: o.text ?? 'Opened the pull request.', permission_denials: calls.flatMap((c) => (c.denial ? [c.denial] : [])) });
  return JSON.stringify(msgs);
}

const dev = requiredSteps('developer');
const SHOTS = 'node scripts/measure-live/shots.mjs /who-we-are/';

// ---------------------------------------------------------------------------

test.describe('the Required steps list (Q1)', () => {
  test('every Role has a ## Required steps section that parses', () => {
    for (const role of ROLES) {
      const steps = requiredSteps(role);
      expect(steps.length, role).toBeGreaterThan(0);
      for (const s of steps) {
        expect(s.step, role).not.toBe('');
        expect(s.when, role).not.toBe('');
        expect(s.commands.length, `${role}: ${s.step}`).toBeGreaterThan(0);
        for (const c of s.commands) expect(commandKey(c), c).not.toBe('');
      }
    }
  });

  const commandsOf = (role: RequiredRole) => requiredSteps(role).flatMap((s) => s.commands);

  test('the Developer, Content Writer and SEO Specialist: screenshots, measurement table, check and touched tests', () => {
    for (const role of ['developer', 'content-writer', 'seo-specialist'] as const) {
      const cmds = commandsOf(role);
      expect(cmds, role).toContain('node scripts/measure-live/shots.mjs <paths>');
      expect(cmds, role).toContain('node scripts/measure-live/shots.mjs --ours <paths>');
      expect(cmds.some((c) => c.startsWith('python3 scripts/measure-live/compare.py')), role).toBe(true);
      expect(cmds, role).toContain('node scripts/measure-live/measure.mjs <paths>');
      expect(cmds, role).toContain('npm run check');
      expect(cmds, role).toContain('npx playwright test <specs>');
    }
    expect(commandsOf('developer').some((c) => c.includes('text.mjs'))).toBe(false);
    for (const role of ['content-writer', 'seo-specialist'] as const) {
      const sources = requiredSteps(role).find((s) => s.step.includes('## Sources'));
      expect(sources?.commands, role).toEqual(['node scripts/measure-live/text.mjs <paths>']);
    }
  });

  test('the Designer measures, colours and screenshots live, and times interactions', () => {
    const keys = commandsOf('designer').map(commandKey);
    expect(keys).toEqual(['measure-live/measure.mjs', 'measure-live/colours.mjs', 'measure-live/shots.mjs', 'measure-live/motion.mjs']);
    expect(requiredSteps('designer').find((s) => s.commands.some((c) => c.includes('motion.mjs')))?.when).toMatch(/hover|interaction/);
  });

  test('the Coordinator, in mode check, measures or screenshots the Preview: either is enough', () => {
    const [look] = requiredSteps('coordinator');
    expect(look.when).toContain('mode `check`');
    expect(look.anyOf).toBe(true);
    expect(look.commands.map(commandKey)).toEqual(['measure-live/measure.mjs', 'measure-live/shots.mjs']);
    for (const c of look.commands) expect(c).toContain('--base={PREVIEW} --tag=preview');
  });

  test('the Reviewer measures the Preview for a layout or colour change', () => {
    expect(requiredSteps('reviewer')).toEqual([
      { step: 'Measure the Preview', when: 'for a layout or colour change', commands: ['node tools/scripts/measure-live/measure.mjs --base={PREVIEW} --tag=preview <paths>'], anyOf: false },
    ]);
  });

  test('each run rules file tells the Role to stop, never to work around a Required step', () => {
    for (const role of ROLES) {
      const text = readFileSync(`.github/agents/${RUN_RULES[role]}`, 'utf8');
      const section = text.slice(text.indexOf('## Required steps'));
      expect(section, role).toMatch(/If you can't do a Required step/);
      expect(section, role).toMatch(/never work around/i);
      expect(section, role).toContain('#171 Q2');
    }
    for (const role of ['developer', 'content-writer', 'seo-specialist'] as const) {
      const text = readFileSync(`.github/agents/${RUN_RULES[role]}`, 'utf8');
      // #1161: the stop is a file the push job reads, never a gh call.
      expect(text, role).toContain('`needs-human` in `.site-agent/stop.txt`');
      expect(text, role).toContain('never write "No visible change" in its place');
    }
    expect(readFileSync('.github/agents/run-reviewer.md', 'utf8')).toContain('answer `blocked`, never `pass`');
    expect(readFileSync('.github/agents/run-coordinator.md', 'utf8')).toContain('answer `blocked`, never `match`');
  });

  test('the parser reads only the section, one bullet per step, and ends at the next heading', () => {
    const md = [
      '## How this run works',
      '- **Not a step**, ever: `rm -rf /`',
      '## Required steps (#171)',
      'Intro text.',
      '- **One**, always: `npm run check`, `npx playwright test <specs>`',
      '- **Either**, sometimes: `node a/b.mjs` or `node c/d.mjs`',
      '- not a step line',
      '### Mode `build`',
      '- **After**, never: `git push`',
    ].join('\n');
    expect(parseRequiredSteps(md)).toEqual([
      { step: 'One', when: 'always', commands: ['npm run check', 'npx playwright test <specs>'], anyOf: false },
      { step: 'Either', when: 'sometimes', commands: ['node a/b.mjs', 'node c/d.mjs'], anyOf: true },
    ]);
    expect(parseRequiredSteps('no section here')).toEqual([]);
  });
});

test.describe('the Reviewer gets the same list (#171 item 3)', () => {
  test("its prompt section lists each step of the ticket Role's run rules, read from the same file", () => {
    for (const role of ['developer', 'content-writer', 'seo-specialist', 'harness-developer', 'designer', 'coordinator'] as const) {
      const section = requiredStepsSection(role);
      expect(section).toContain(RUN_RULES[role]);
      for (const s of requiredSteps(role)) {
        expect(section).toContain(`**${s.step}**`);
        for (const c of s.commands) expect(section).toContain(`\`${c}\``);
      }
      expect(section).toContain('`blocking` finding (rule `ADR-0010 decision 1`)');
    }
    expect(requiredStepsSection(null)).toContain('no single `role:` label');
  });

  test('review-context.ts adds it for an agent pull request, from the ticket\'s one role: label', () => {
    const text = readFileSync('.github/agents/review-context.ts', 'utf8');
    expect(text).toContain("import { requiredStepsSection } from './required-steps.ts';");
    expect(text).toContain('requiredStepsSection(ticketRole)');
    expect(text).toMatch(/ticketRole = roleOf\(/);
  });

  test('run-reviewer.md: a missing Required step blocks; "No visible change" passes only with evidence', () => {
    const text = readFileSync('.github/agents/run-reviewer.md', 'utf8');
    expect(text).toContain("The ticket Role's Required steps");
    expect(text).toContain('a visible change with no screenshots');
    expect(text).toContain('`blocking` finding (rule `ADR-0010 decision 1`), never a note');
    expect(text).toContain('"No visible change" passes only with evidence:');
    expect(text).toContain('a test in the pull request showing the change isn\'t visible, or the measured output showing no difference');
    expect(text).toMatch(/"No visible change" with only a reason[^.]*is a `blocking` finding/);
  });
});

test.describe('matching commands', () => {
  test('a script matches from any folder, with any arguments', () => {
    expect(runsCommand('node scripts/measure-live/shots.mjs --ours /a/', 'node scripts/measure-live/shots.mjs <paths>')).toBe(true);
    expect(runsCommand('cd x && node tools/scripts/measure-live/measure.mjs --base=https://0123abcd.chesamel.pages.dev --tag=preview /', 'node tools/scripts/measure-live/measure.mjs --base={PREVIEW} --tag=preview <paths>')).toBe(true);
    expect(runsCommand('node scripts/measure-live/measure.mjs /a/', 'node scripts/measure-live/shots.mjs <paths>')).toBe(false);
  });

  test('npm run check never matches npm run check:toolkit', () => {
    expect(runsCommand('npm run check', 'npm run check')).toBe(true);
    expect(runsCommand('npm run check && npm run check:toolkit', 'npm run check')).toBe(true);
    expect(runsCommand('npm run check:toolkit', 'npm run check')).toBe(false);
  });

  test('the Role comes from ROLE or the workflow file', () => {
    expect(roleFromWorkflowRef('o/r/.github/workflows/role-developer.yml@refs/heads/main')).toBe('developer');
    expect(roleFromWorkflowRef('o/r/.github/workflows/role-seo-specialist.yml@refs/heads/main')).toBe('seo-specialist');
    expect(roleFromWorkflowRef('o/r/.github/workflows/review.yml@refs/heads/main')).toBe('reviewer');
    expect(roleFromWorkflowRef('o/r/.github/workflows/dispatcher.yml@refs/heads/main')).toBeNull();
    expect(roleFromWorkflowRef(undefined)).toBeNull();
  });
});

test.describe('the backstop: a Required command refused and never run (Q2)', () => {
  test('refused and never run again: blocked, naming the step and quoting the refusal', () => {
    const blocked = blockedSteps(run([bash(SHOTS, 'refused'), bash('npm run check', 'ok')]), dev);
    expect(blocked).toEqual([{ step: 'Screenshots of live and ours', command: SHOTS, error: REFUSAL }]);
  });

  test('refused, then run successfully: no stop', () => {
    expect(blockedSteps(run([bash(SHOTS, 'refused'), bash(SHOTS, 'ok')]), dev)).toEqual([]);
  });

  test('refused, then run but erroring: still blocked (an error is not a success)', () => {
    expect(blockedSteps(run([bash(SHOTS, 'refused'), bash(SHOTS, 'error')]), dev).map((b) => b.step)).toEqual(['Screenshots of live and ours']);
  });

  test('a success before the refusal does not recover it', () => {
    expect(blockedSteps(run([bash(SHOTS, 'ok'), bash(SHOTS, 'refused')]), dev)).toHaveLength(1);
  });

  test('a refused command that is not Required stops nothing here', () => {
    expect(blockedSteps(run([bash('git push --force origin x', 'refused'), bash('curl https://example.com', 'refused')]), dev)).toEqual([]);
  });

  test('a run killed before its result message (a cap) is still read from the refusal itself', () => {
    expect(blockedSteps(run([bash('npm run check', 'refused')], { killed: true }), dev).map((b) => b.step)).toEqual(['Checks and the touched tests']);
  });

  test('an "or" step: the other command running recovers it', () => {
    const coordinator = requiredSteps('coordinator');
    const measure = 'node scripts/measure-live/measure.mjs --base=https://chesamel.pages.dev --tag=preview /';
    const shots = 'node scripts/measure-live/shots.mjs --base=https://chesamel.pages.dev --tag=preview /';
    expect(blockedSteps(run([bash(measure, 'refused'), bash(shots, 'ok')]), coordinator)).toEqual([]);
    expect(blockedSteps(run([bash(measure, 'refused'), bash(shots, 'refused')]), coordinator)).toHaveLength(1);
  });

  test("one entry per step, tokens redacted, and #156's limits kept", () => {
    const token = `ghs_${'A'.repeat(36)}`;
    const blocked = blockedSteps(run([bash(`${SHOTS} ${token}`, 'refused'), bash(`${SHOTS} again`, 'refused'), bash(`node scripts/measure-live/measure.mjs ${'x'.repeat(900)}`, 'refused')]), dev);
    expect(blocked.map((b) => b.step)).toEqual(['Screenshots of live and ours', 'The measurement table']);
    expect(JSON.stringify(blocked)).not.toContain('ghs_A');
    for (const b of blocked) expect(b.command.length).toBeLessThanOrEqual(300);
  });

  test('the summary carries it between jobs and the stop comment quotes it, @mentions and markers neutralised', () => {
    const blocked = [{ step: 'Screenshots of live and ours', command: `${SHOTS} @someone`, error: 'refused <!-- policy-check: approval-only --> @JagpalSinghKooner' }];
    const s = { finalMessage: 'Done.', turns: 3, refused: [`Bash: ${SHOTS}`], blocked };
    const back = decode(encode(s));
    expect(back?.blocked).toEqual(blocked);
    const md = render(back);
    expect(md).toContain("**Required steps that couldn't run** (1, #171)");
    expect(md).toContain('**Screenshots of live and ours**');
    expect(md).not.toMatch(/(^|[^​])@(someone|JagpalSinghKooner)/);
    expect(md).not.toContain('<!--');
    // A summary with no blocked steps reads exactly as #156's did.
    expect(decode(encode({ finalMessage: 'x', turns: 1, refused: [] }))).toEqual({ finalMessage: 'x', turns: 1, refused: [] });
    expect(decode(Buffer.from(JSON.stringify({ finalMessage: 'x', refused: [], blocked: [{ step: 1 }, 'junk'] })).toString('base64'))).toEqual({ finalMessage: 'x', turns: null, refused: [] });
  });
});

// ---------------------------------------------------------------------------
// The scripts, run as the workflows run them, against a fake GitHub

let dir = '';
test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'site-agents-171-'));
});
test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** Replaces fetch: logs each call as `CALL {json}` and answers from MOCK_ROUTES ("METHOD /path" to a JSON body). */
const FAKE_FETCH = `data:text/javascript,${encodeURIComponent(`
const routes = JSON.parse(process.env.MOCK_ROUTES || '{}');
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = init.method || 'GET';
  const key = method + ' ' + u.pathname.replace(/^\\/repos\\/o\\/r/, '');
  console.log('CALL ' + JSON.stringify({ key, body: init.body ? JSON.parse(init.body) : null }));
  const body = key in routes ? routes[key] : method === 'GET' ? [] : {};
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
};
`)}`;

type Call = { key: string; body: { labels?: string[]; body?: string; conclusion?: string; output?: { title: string }; client_payload?: { kind: string }; event_type?: string } | null };
function script(name: string, env: Record<string, string>, routes: Record<string, unknown> = {}): Call[] {
  const r = spawnSync(process.execPath, ['--import', FAKE_FETCH, `.github/agents/${name}`], {
    env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't', DISPATCH_TOKEN: 't', RUN_URL: 'https://run', MOCK_ROUTES: JSON.stringify(routes), ...env },
    encoding: 'utf8',
  });
  expect(r.status, `${name}: ${r.stderr}`).toBe(0);
  return r.stdout
    .split('\n')
    .filter((l) => l.startsWith('CALL '))
    .map((l) => JSON.parse(l.slice(5)));
}
const labelled = (calls: Call[], n: number) => calls.some((c) => c.key === `POST /issues/${n}/labels` && c.body?.labels?.includes('needs-human'));
const comments = (calls: Call[], n: number) => calls.filter((c) => c.key === `POST /issues/${n}/comments`).map((c) => c.body!.body!);

/** The run-summary step, run on a fixture execution file as a Role's workflow runs it. */
function summaryStep(execution: string, workflowRef: string, env: Record<string, string> = {}): string {
  const file = join(dir, `exec-${++ids}.json`);
  const out = join(dir, `out-${ids}.txt`);
  writeFileSync(file, execution);
  writeFileSync(out, '');
  const r = spawnSync(process.execPath, ['.github/agents/run-summary-step.ts'], {
    env: { PATH: process.env.PATH ?? '', EXECUTION_FILE: file, GITHUB_OUTPUT: out, GITHUB_WORKFLOW_REF: workflowRef, ...env },
    encoding: 'utf8',
  });
  expect(r.status, r.stderr).toBe(0);
  return readFileSync(out, 'utf8').match(/^summary=(.*)$/m)![1];
}

const DEV_REF = 'o/r/.github/workflows/role-developer.yml@refs/heads/main';
const PULLS = [{ number: 300, html_url: 'https://pr/300', head: { ref: '171-x' }, labels: [{ name: 'agent-pr' }] }];

test.describe('a refused Required command stops the run with needs-human (Q2)', () => {
  test('the Developer: even with its pull request open, the ticket and the pull request get needs-human, naming the step and quoting the refusal', () => {
    const summary = summaryStep(run([bash(SHOTS, 'refused'), bash('npm run check', 'ok')]), DEV_REF);
    expect(decode(summary)?.blocked?.[0].step).toBe('Screenshots of live and ours');
    const calls = script('report.ts', { TICKET: '171', MODE: 'build', RESULT: 'success', SUMMARY: summary, MINUTES: '20' }, { 'GET /issues/171': { number: 171, labels: [{ name: 'in-progress' }] }, 'GET /pulls': PULLS });
    expect(labelled(calls, 171)).toBe(true);
    expect(labelled(calls, 300)).toBe(true);
    const [comment] = comments(calls, 171);
    expect(comment).toContain('Screenshots of live and ours');
    expect(comment).toContain(REFUSAL);
    expect(comment).toContain('@JagpalSinghKooner');
    // The slot is freed, as on any stop.
    expect(calls.some((c) => c.key === 'POST /dispatches' && c.body?.client_payload?.kind === 'freed')).toBe(true);
  });

  test('refused then run successfully: the run carries on, no needs-human', () => {
    const summary = summaryStep(run([bash(SHOTS, 'refused'), bash(SHOTS, 'ok')]), DEV_REF);
    expect(decode(summary)?.blocked).toBeUndefined();
    const calls = script('report.ts', { TICKET: '171', MODE: 'build', RESULT: 'success', SUMMARY: summary, MINUTES: '20' }, { 'GET /issues/171': { number: 171, labels: [{ name: 'in-progress' }] }, 'GET /pulls': PULLS });
    expect(labelled(calls, 171)).toBe(false);
    expect(labelled(calls, 300)).toBe(false);
    expect(comments(calls, 171)).toEqual([]);
  });

  test("the step reads the Role's own list: a Designer refused colours.mjs is blocked, a Developer is not", () => {
    const colours = 'node scripts/measure-live/colours.mjs /a/';
    expect(decode(summaryStep(run([bash(colours, 'refused')]), 'o/r/.github/workflows/role-designer.yml@refs/heads/main'))?.blocked).toHaveLength(1);
    expect(decode(summaryStep(run([bash(colours, 'refused')]), DEV_REF))?.blocked).toBeUndefined();
    expect(decode(summaryStep(run([bash(colours, 'refused')]), DEV_REF, { ROLE: 'designer' }))?.blocked).toHaveLength(1);
  });

  test('the Designer: a refused Required command posts no Brief and adds needs-human', () => {
    const summary = summaryStep(run([bash('node scripts/measure-live/shots.mjs /a/', 'refused')]), 'o/r/.github/workflows/role-designer.yml@refs/heads/main');
    const out = join(dir, 'designer.json');
    writeFileSync(out, JSON.stringify({ action: 'brief', summary: 's', brief: 'b', screenshots: [] }));
    const calls = script('designer-apply.ts', { TICKET: '81', RUN_ID: '1', RESULT: 'success', SUMMARY: summary, OUTPUT_FILE: out, SHOTS_DIR: dir });
    expect(labelled(calls, 81)).toBe(true);
    expect(comments(calls, 81).join('\n')).toContain("Live's screenshots");
    expect(calls.some((c) => c.key.startsWith('POST /git/'))).toBe(false);
    expect(calls.some((c) => c.key === 'PATCH /issues/81')).toBe(false);
  });
});

test.describe('the blocked answer (Q3)', () => {
  const schema = JSON.parse(readFileSync('.github/agents/review-verdict.schema.json', 'utf8')) as Schema;
  const BLOCKED = { ...SEND_BACK, blocked: { step: 'Measure the Preview', error: 'Error: page.goto: net::ERR_CONNECTION_REFUSED' } };

  test('the Reviewer: a verdict with blocked is blocked, never a pass, even if verdict says pass', () => {
    expect(parseVerdict(JSON.stringify(BLOCKED), schema)).toMatchObject({ ok: true, outcome: 'blocked' });
    expect(parseVerdict(JSON.stringify({ ...PASS, blocked: BLOCKED.blocked }), schema)).toMatchObject({ ok: true, outcome: 'blocked' });
    expect(parseVerdict(JSON.stringify({ ...PASS, blocked: { step: 'x' } }), schema).ok).toBe(false);
    expect(parseVerdict(JSON.stringify({ ...PASS, blocked: { step: 'x', error: 'y', more: 1 } }), schema).ok).toBe(false);
    expect(parseVerdict(JSON.stringify(PASS), schema)).toMatchObject({ outcome: 'pass' });
  });

  test('the Reviewer: blocked escalates on an agent pull request, never wakes a fix round, and never counts as one', () => {
    expect(nextAction({ outcome: 'blocked', agentPr: true, rebaseHead: false, roundsBefore: 0 })).toEqual({ do: 'escalate', why: 'blocked' });
    expect(nextAction({ outcome: 'blocked', agentPr: true, rebaseHead: true, roundsBefore: 0 })).toEqual({ do: 'escalate', why: 'blocked' });
    expect(nextAction({ outcome: 'blocked', agentPr: false, rebaseHead: false, roundsBefore: 0 })).toEqual({ do: 'comment' });
    const p = posted({ outcome: 'blocked', verdict: { ...BLOCKED, blocked: { step: 'Measure the Preview', error: '@someone <!-- x -->' } }, action: { do: 'escalate', why: 'blocked' }, run: 'r' });
    expect(p.conclusion).toBe('failure');
    expect(p.title).toBe(TITLES.blocked);
    expect(outcomeOf(p.title)).toBe('blocked');
    expect(p.comment).toContain('Measure the Preview');
    expect(p.comment).not.toMatch(/(^|[^​])@someone/);
    expect(p.comment).not.toContain('<!--');
    expect(roundsUsed([{ sha: 'a', reviews: [TITLES.blocked], rebase: false }])).toBe(0);
  });

  const VERDICT_ROUTES = {
    'GET /pulls/300': { state: 'open', head: { sha: 'abc1234' } },
    'GET /pulls/300/commits': [{ sha: 'abc1234' }],
    'GET /commits/abc1234/check-runs': { check_runs: [] },
    'POST /pulls/300/reviews': { id: 1, html_url: 'https://review', submitted_at: null },
    'GET /issues/171': { number: 171, labels: [{ name: 'role:developer' }] },
  };
  const verdictEnv = (extra: Record<string, string>) => ({ PR_NUMBER: '300', SHA: 'abc1234', GO: 'review', TICKET: '171', AGENT_PR: 'true', RESULT: 'success', MINUTES: '5', ...extra });

  test('verdict.ts: a blocked verdict posts Agent review red as Blocked, adds needs-human to the ticket and the pull request, and starts no fix round', () => {
    const file = join(dir, 'verdict-blocked.json');
    writeFileSync(file, JSON.stringify(BLOCKED));
    const calls = script('verdict.ts', verdictEnv({ VERDICT_FILE: file }), VERDICT_ROUTES);
    const check = calls.find((c) => c.key === 'POST /check-runs')!.body!;
    expect(check.conclusion).toBe('failure');
    expect(check.output!.title).toBe('Blocked');
    expect(labelled(calls, 171)).toBe(true);
    expect(labelled(calls, 300)).toBe(true);
    expect(comments(calls, 171).join('\n')).toContain('Measure the Preview');
    const kinds = calls.filter((c) => c.key === 'POST /dispatches').map((c) => c.body?.client_payload?.kind);
    expect(kinds).not.toContain('fix');
  });

  test("verdict.ts: the review job's own summary blocks a pass too (Q2 covers the Reviewer)", () => {
    const file = join(dir, 'verdict-pass.json');
    writeFileSync(file, JSON.stringify(PASS));
    const measure = 'node tools/scripts/measure-live/measure.mjs --base=https://0123abcd.chesamel.pages.dev --tag=preview /';
    const summary = summaryStep(run([bash(measure, 'refused')]), 'o/r/.github/workflows/review.yml@refs/heads/main', { ROLE: 'reviewer' });
    const calls = script('verdict.ts', verdictEnv({ VERDICT_FILE: file, SUMMARY: summary }), VERDICT_ROUTES);
    const check = calls.find((c) => c.key === 'POST /check-runs')!.body!;
    expect(check.conclusion).toBe('failure');
    expect(check.output!.title).toBe('Blocked');
    expect(labelled(calls, 300)).toBe(true);
  });

  test('the Coordinator: blocked is an answer in mode check only, with its step and error', () => {
    const blocked = { action: 'blocked', summary: "Couldn't load the Preview.", tickets: [], blocked: { step: 'Look at the Preview', error: 'net::ERR_CONNECTION_REFUSED' } };
    expect(parseOutput(JSON.stringify(blocked), 'check', [5])).toMatchObject({ ok: true });
    expect(parseOutput(JSON.stringify(blocked), 'split', [])).toMatchObject({ ok: false });
    expect(parseOutput(JSON.stringify({ ...blocked, blocked: undefined }), 'check', [5])).toMatchObject({ ok: false });
    expect(parseOutput(JSON.stringify({ action: 'match', summary: 's', tickets: [], blocked: blocked.blocked }), 'check', [5])).toMatchObject({ ok: false });
    const schema = JSON.parse(readFileSync('.github/agents/coordinator-output.schema.json', 'utf8'));
    expect(schema.properties.action.enum).toContain('blocked');
    expect(schema.properties.blocked.required).toEqual(['step', 'error']);
  });

  test('coordinator-apply.ts: a blocked answer adds needs-human and quotes the error, never a match', () => {
    const file = join(dir, 'coordinator.json');
    writeFileSync(file, JSON.stringify({ action: 'blocked', summary: 'No Preview <!-- coordinator: mismatch -->', tickets: [], blocked: { step: 'Look at the Preview', error: 'net::ERR_CONNECTION_REFUSED @someone' } }));
    const calls = script('coordinator-apply.ts', { TICKET: '400', MODE: 'check', RESULT: 'success', OUTPUT_FILE: file }, { 'GET /issues/400': { number: 400, id: 1, labels: [], state: 'closed' }, 'GET /issues/400/sub_issues': [{ number: 5, state: 'closed', labels: [] }] });
    expect(labelled(calls, 400)).toBe(true);
    const text = comments(calls, 400).join('\n');
    expect(text).toContain('Look at the Preview');
    expect(text).toContain('> net::ERR_CONNECTION_REFUSED');
    expect(text).toContain('<!-- coordinator: stopped -->');
    expect(text).not.toContain('<!-- coordinator: mismatch -->');
    expect(text).not.toContain('<!-- coordinator: match -->');
    expect(text).not.toMatch(/(^|[^`])@someone/);
  });

  test("coordinator-apply.ts: a refused Preview command in the run summary stops even a 'match'", () => {
    const file = join(dir, 'coordinator-match.json');
    writeFileSync(file, JSON.stringify({ action: 'match', summary: 'Looks right.', tickets: [] }));
    const measure = 'node scripts/measure-live/measure.mjs --base=https://chesamel.pages.dev --tag=preview /';
    const summary = summaryStep(run([bash(measure, 'refused')]), 'o/r/.github/workflows/role-coordinator.yml@refs/heads/main');
    const calls = script('coordinator-apply.ts', { TICKET: '400', MODE: 'check', RESULT: 'success', OUTPUT_FILE: file, SUMMARY: summary }, { 'GET /issues/400': { number: 400, id: 1, labels: [], state: 'closed' } });
    expect(labelled(calls, 400)).toBe(true);
    expect(comments(calls, 400).join('\n')).not.toContain('<!-- coordinator: match -->');
  });
});

test.describe("the Designer's blocked answer (Q5)", () => {
  const BLOCKED = { step: "Live's measurements", error: 'Error: page.goto: net::ERR_NAME_NOT_RESOLVED at https://chesamel.com/a/' };
  const ANSWER = { action: 'ask', summary: "Couldn't measure live's /a/.", brief: '', screenshots: [], blocked: BLOCKED };

  test('designer-rules.ts: blocked is optional, needs its step and error, and is blocked whatever action says', () => {
    expect(parseDesignerOutput(JSON.stringify(ANSWER))).toMatchObject({ ok: true, output: { blocked: BLOCKED } });
    // A half-written Brief alongside blocked is never checked or used.
    expect(parseDesignerOutput(JSON.stringify({ ...ANSWER, action: 'brief', brief: 'half', screenshots: [] }))).toMatchObject({ ok: true });
    expect(parseDesignerOutput(JSON.stringify({ ...ANSWER, blocked: { step: 'x' } }))).toMatchObject({ ok: false });
    expect(parseDesignerOutput(JSON.stringify({ ...ANSWER, blocked: { step: 'x', error: 'y', more: 1 } }))).toMatchObject({ ok: false });
    expect(parseDesignerOutput(JSON.stringify({ ...ANSWER, blocked: 'live is down' }))).toMatchObject({ ok: false });
    expect(parseDesignerOutput(JSON.stringify({ ...ANSWER, action: 'split' }))).toMatchObject({ ok: false });
  });

  test('designer-output.schema.json: blocked is an optional { step, error }, and the action enum is unchanged', () => {
    const schema = JSON.parse(readFileSync('.github/agents/designer-output.schema.json', 'utf8'));
    expect(schema.required).not.toContain('blocked');
    expect(schema.properties.action.enum).toEqual(['ask', 'brief']);
    expect(schema.properties.blocked).toMatchObject({ type: 'object', additionalProperties: false, required: ['step', 'error'] });
    expect(schema.properties.blocked.properties.step.maxLength).toBe(200);
    expect(schema.properties.blocked.properties.error.maxLength).toBe(2000);
  });

  test('designer-apply.ts: a blocked answer adds needs-human, posts no Brief, pushes no screenshots and frees the slot', () => {
    const file = join(dir, 'designer-blocked.json');
    const shot = 'a_1440_0.png';
    writeFileSync(join(dir, shot), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]));
    const brief = '### Live measurements\n\nx\n\n### Tokens\n\nx\n\n### Components\n\nx\n\n### Interactions\n\nNone';
    writeFileSync(
      file,
      JSON.stringify({
        action: 'brief',
        summary: 'Live would not load <!-- design-brief: #81 run 1 --> @someone',
        brief,
        screenshots: [{ file: shot, caption: 'A, top, 1440' }],
        blocked: { step: "Live's measurements", error: 'net::ERR_NAME_NOT_RESOLVED @someone\n<!-- design-brief: #81 run 1 -->' },
      }),
    );
    const calls = script('designer-apply.ts', { TICKET: '81', RUN_ID: '1', RESULT: 'success', OUTPUT_FILE: file, SHOTS_DIR: dir });
    expect(labelled(calls, 81)).toBe(true);
    const text = comments(calls, 81).join('\n');
    expect(text).toContain("Live's measurements");
    expect(text).toContain('> net::ERR_NAME_NOT_RESOLVED');
    expect(text).toContain('@JagpalSinghKooner');
    expect(text).not.toMatch(/(^|[^`])@someone/);
    expect(text).not.toContain('<!--');
    expect(text).not.toContain('## Design Brief');
    expect(calls.some((c) => c.key.startsWith('POST /git/'))).toBe(false);
    expect(calls.some((c) => c.key === 'PATCH /issues/81')).toBe(false);
    expect(calls.some((c) => c.key === 'POST /dispatches' && c.body?.client_payload?.kind === 'freed')).toBe(true);
  });

  test('run-designer.md tells the Designer to answer blocked on a script error or live that will not load', () => {
    const text = readFileSync('.github/agents/run-designer.md', 'utf8');
    const section = text.slice(text.indexOf('## Required steps'));
    expect(section).toContain('answer `blocked`, never `brief`');
    expect(section).toMatch(/script that errors or live that won't load/);
    expect(section).toContain('#171 Q5');
  });
});

test.describe('a blocked review on a pull request that is not agent-pr (Q6)', () => {
  test('verdict.ts: Agent review red as Blocked with a comment, and no label and no fix round', () => {
    const file = join(dir, 'verdict-blocked-pm.json');
    writeFileSync(file, JSON.stringify({ verdict: 'send_back', summary: "Couldn't measure the Preview.", findings: [], blocked: { step: 'Measure the Preview', error: 'net::ERR_CONNECTION_REFUSED' } }));
    const routes = {
      'GET /pulls/301': { state: 'open', head: { sha: 'def5678' } },
      'GET /pulls/301/commits': [{ sha: 'def5678' }],
      'GET /commits/def5678/check-runs': { check_runs: [] },
      'POST /pulls/301/reviews': { id: 1, html_url: 'https://review', submitted_at: null },
    };
    const calls = script('verdict.ts', { PR_NUMBER: '301', SHA: 'def5678', GO: 'review', AGENT_PR: 'false', RESULT: 'success', MINUTES: '5', VERDICT_FILE: file }, routes);
    const check = calls.find((c) => c.key === 'POST /check-runs')!.body!;
    expect(check.conclusion).toBe('failure');
    expect(check.output!.title).toBe('Blocked');
    expect(calls.some((c) => c.key === 'POST /pulls/301/reviews' || c.key === 'POST /issues/301/comments')).toBe(true);
    expect(calls.some((c) => c.key.endsWith('/labels'))).toBe(false);
    expect(calls.filter((c) => c.key === 'POST /dispatches').map((c) => c.body?.client_payload?.kind)).not.toContain('fix');
  });
});

test.describe('the workflows', () => {
  test('review.yml runs main\'s run-summary step as the Reviewer and hands it to the verdict job', () => {
    const text = readFileSync('.github/workflows/review.yml', 'utf8');
    expect(text).toContain('summary: ${{ steps.summary.outputs.summary }}');
    expect(text).toContain('SUMMARY: ${{ needs.review.outputs.summary }}');
    const step = text.slice(text.indexOf('- name: Run summary'), text.indexOf('- name: Run summary') + 400);
    expect(step).toContain('continue-on-error: true');
    expect(step).toContain('ROLE: reviewer');
    expect(step).toContain('run: node .github/agents/run-summary-step.ts');
    expect(text).not.toMatch(/upload-artifact[\s\S]{0,200}execution/);
  });

  test("each Role workflow's run-summary step runs from main's checkout of .github/agents, which holds the run rules it reads", () => {
    for (const role of ['developer', 'content-writer', 'seo-specialist', 'harness-developer', 'designer', 'coordinator']) {
      const text = readFileSync(`.github/workflows/role-${role}.yml`, 'utf8');
      expect(text).toContain('sparse-checkout: .github/agents');
      expect(roleFromWorkflowRef(`o/r/.github/workflows/role-${role}.yml@refs/heads/main`)).toBe(role);
    }
  });
});
