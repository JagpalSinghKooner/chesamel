import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  ALERT_LABEL,
  COMPANY,
  alertAction,
  alertPlan,
  claudeArgs,
  dropUnknownHiccups,
  dropsSection,
  failureText,
  numbered,
  parseOutput,
  prBody,
  runSchema,
  type Repeat,
} from '../.github/agents/consolidation-rules';
import { batchAndHistory, rolesOnMain, runHiccups } from '../.github/agents/consolidation-git';

// #323: Consolidation's first scheduled run (47356446747) failed because the
// model miscopied one hiccup path among 60+. The schema now carries this
// run's ids as enums, a bad hiccup citation is dropped rather than failing
// the run, and any failed run alerts the Project Manager.

const base = JSON.parse(readFileSync('.github/agents/consolidation-output.schema.json', 'utf8'));
const yml = readFileSync('.github/workflows/consolidation.yml', 'utf8');
const rules = readFileSync('.github/agents/run-consolidation.md', 'utf8');

const A = 'docs/agents/hiccups/2026-12-01-120-a.md';
const B = 'docs/agents/hiccups/2026-12-02-121-b.md';
const C = 'docs/agents/hiccups/2026-12-03-122-c.md';
const CLOSED = 'docs/agents/hiccups/2026-12-02-140-closed-since.md';
const MISCOPIED = 'docs/agents/hiccups/2026-12-02-120-a.md';
const NEW = 'site-agents/developer/diary/2026-12-04-1-a.md';
const OLD = 'site-agents/developer/diary/2026-12-01-1-b.md';
const body = ['## Parent', '## What to build', '## Settled decisions', '## Live measurements', '## Approved deviations from live', '## Acceptance criteria', '## Out of scope'].join('\n\nx\n\n');
const repeat = (hiccups: string[], title = 'One cause'): Repeat => ({ title, cause: 'The same refusal.', hiccups, body });
const ctx = { roles: ['designer', 'developer'], batch: [NEW], history: [OLD], hiccups: [A, B, C].map((id) => ({ id })) };
const answer = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ outcome: 'lessons', summary: 'One Lesson.', lessons: [{ role: 'developer', title: 'Do X', text: 'Before X, do Y.', entries: [NEW] }], flagged: [], repeats: [], ...over });

test.describe('the schema the model gets carries enums (#323 Q1, Q5)', () => {
  const s = runSchema(base, { roles: ['designer', 'developer'], entries: [NEW, OLD], hiccups: [A, B, C] }) as typeof base;

  test("repeats cite only this run's open hiccups", () => {
    expect(s.properties.repeats.items.properties.hiccups.items).toEqual({ type: 'string', enum: [A, B, C] });
    expect(s.properties.repeats.items.properties.hiccups.minItems).toBe(2);
  });

  test("Lessons and flagged ones cite only this run's batch and older entries, for a Role on main or company", () => {
    for (const list of ['lessons', 'flagged']) {
      expect(s.properties[list].items.properties.entries.items).toEqual({ type: 'string', enum: [NEW, OLD] });
      expect(s.properties[list].items.properties.role).toEqual({ type: 'string', enum: ['designer', 'developer', COMPANY] });
    }
  });

  test('an empty list caps its items at 0 instead of an empty enum; the file itself is untouched', () => {
    const empty = runSchema(base, { roles: ['developer'], entries: [], hiccups: [] }) as typeof base;
    expect(empty.properties.lessons.maxItems).toBe(0);
    expect(empty.properties.flagged.maxItems).toBe(0);
    expect(empty.properties.repeats.maxItems).toBe(0);
    expect(empty.$comment).toBeUndefined();
    expect(base.$comment).toBeDefined();
    expect(base.properties.repeats.items.properties.hiccups.items.enum).toBeUndefined();
  });

  test('the step refuses a schema holding a single quote, such as a hiccup filename with one', () => {
    const quoted = runSchema(base, { roles: ['developer'], entries: [NEW], hiccups: [A, "docs/agents/hiccups/2026-12-04-1-it's.md"] });
    expect(() => claudeArgs('claude-opus-5-5', quoted)).toThrow('single quote');
    expect(() => claudeArgs('', s)).toThrow('MODEL');
  });

  test('it handles 150 hiccup ids', () => {
    const ids = Array.from({ length: 150 }, (_, i) => `docs/agents/hiccups/2026-12-${String((i % 28) + 1).padStart(2, '0')}-${i + 100}-a-fairly-long-slug-for-the-hiccup.md`);
    const args = claudeArgs('claude-opus-5-5', runSchema(base, { roles: ['developer'], entries: [NEW], hiccups: ids }));
    const json = /--json-schema '(.*)'$/.exec(args)?.[1];
    expect(json).toBeTruthy();
    expect(JSON.parse(json!).properties.repeats.items.properties.hiccups.items.enum).toEqual(ids);
  });

  test("consolidation-tools.ts builds it from main's checkout, reading the same batch as the context file", () => {
    const out = execFileSync('node', ['.github/agents/consolidation-tools.ts'], { encoding: 'utf8', env: { ...process.env, MODEL: 'claude-opus-5-5', DIARIES: '', GITHUB_OUTPUT: '' } });
    const json = JSON.parse(/--json-schema '(.*)'$/m.exec(out)![1]);
    const hiccups = runHiccups().map((h) => h.id);
    if (hiccups.length) expect(json.properties.repeats.items.properties.hiccups.items.enum).toEqual(hiccups);
    expect(json.properties.lessons.items.properties.role.enum).toEqual([...rolesOnMain(), COMPANY]);
    const { history } = batchAndHistory('');
    if (history.length) expect(json.properties.lessons.items.properties.entries.items.enum).toEqual(history);
    expect(yml).toMatch(/name: Allowed commands and arguments[\s\S]*?DIARIES: \$\{\{ needs\.decide\.outputs\.diaries \}\}\n[\s\S]*?run: node \.github\/agents\/consolidation-tools\.ts/);
  });

  test('the run rules tell the model to copy each id and path exactly', () => {
    expect(rules).toMatch(/Cite every entry[^\n]*Copy each path exactly/);
    expect(rules).toMatch(/Cite each hiccup[^\n]*Copy each id exactly/);
  });
});

test.describe('a bad hiccup citation is dropped, never a failure (#323 Q2)', () => {
  test('a miscopied id among 2 or more valid ones is dropped; the repeat stays', () => {
    const parsed = parseOutput(answer({ repeats: [repeat([A, MISCOPIED, B, C])] }), ctx);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.output.repeats).toEqual([repeat([A, B, C])]);
    expect(parsed.drops).toEqual([{ repeat: 1, title: 'One cause', dropped: [MISCOPIED], kept: [A, B, C], repeatDropped: false }]);
  });

  test('a hiccup closed on main since the model read it, leaving fewer than 2, drops the whole repeat', () => {
    const parsed = parseOutput(answer({ repeats: [repeat([A, B], 'Kept'), repeat([C, CLOSED], 'Gone')] }), ctx);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.output.repeats!.map((r) => r.title)).toEqual(['Kept']);
    expect(parsed.drops).toEqual([{ repeat: 2, title: 'Gone', dropped: [CLOSED], kept: [C], repeatDropped: true }]);
  });

  test('every drop is listed in the run summary and the Lesson pull request', () => {
    const { drops } = dropUnknownHiccups([repeat([A, MISCOPIED, B]), repeat([C, CLOSED], 'Gone')], ctx.hiccups);
    const section = dropsSection(drops);
    expect(section).toContain('### Hiccup citations dropped');
    expect(section).toContain(`Repeat 1, **One cause**: dropped \`${MISCOPIED}\`; 2 valid kept.`);
    expect(section).toContain(`Repeat 2, **Gone**: dropped \`${CLOSED}\`; the whole repeat was dropped`);
    expect(dropsSection([])).toBe('');
    const lessons = numbered([{ role: 'developer', title: 'Do X', text: 'Y.', entries: [NEW] }]);
    const pr = prBody({ batch: '2026-12-04', lessons, flagged: [], batchEntries: [NEW], summary: 's', why: 'w', run: 'r', drops });
    expect(pr).toContain(section);
    expect(prBody({ batch: '2026-12-04', lessons, flagged: [], batchEntries: [NEW], summary: 's', why: 'w', run: 'r', drops: [] })).not.toContain('citations dropped');
    const apply = readFileSync('.github/agents/consolidation-apply.ts', 'utf8');
    expect(apply).toContain('if (drops.length) summary(dropsSection(drops));');
    expect(apply).toMatch(/prBody\(\{[^}]*\bdrops \}\)/);
  });

  test('a dropped id in a model title or id can mention no one', () => {
    const { drops } = dropUnknownHiccups([repeat([A, B, '@someone'], 'Ping @someone')], ctx.hiccups);
    expect(dropsSection(drops)).not.toMatch(/@someone/);
  });

  test('a broken answer still fails the run and posts nothing', () => {
    const bad = (raw: string) => expect(parseOutput(raw, ctx).ok).toBe(false);
    bad('not json');
    bad(JSON.stringify({ outcome: 'lessons', lessons: [], flagged: [] })); // missing summary
    bad(answer({ extra: 1 }));
    bad(answer({ repeats: 'none' }));
    bad(answer({ repeats: [{ ...repeat([A, B]), hiccups: [A, 2] }] }));
    bad(answer({ repeats: [repeat([A])] }));
    bad(answer({ repeats: [repeat([A, A])] }));
    bad(answer({ repeats: [{ ...repeat([A, B]), body: 'No template.' }] }));
    bad(answer({ lessons: [{ role: 'developer', title: 'Do X', text: 'Y.', entries: ['site-agents/developer/diary/2026-12-02-1-miscopied.md'] }] }));
    bad(answer({ lessons: [{ role: 'nobody', title: 'Do X', text: 'Y.', entries: [NEW] }] }));
  });
});

test.describe('replaying run 47356446747 (#323)', () => {
  const dir = 'tests/fixtures/consolidation-run-47356446747';
  const raw = readFileSync(`${dir}/answer.json`, 'utf8');
  const run = JSON.parse(readFileSync(`${dir}/context.json`, 'utf8')) as { roles: string[]; batch: string[]; history: string[]; hiccups: string[] };
  const bad = 'docs/agents/hiccups/2026-12-02-158-rule-path-in-developer-ticket.md';
  const real = 'docs/agents/hiccups/2026-12-01-158-rule-path-in-developer-ticket.md';

  test('gives 3 Lessons and 18 repeats, repeat 3 with 8 hiccups and the drop listed', () => {
    expect(run.hiccups).toHaveLength(133);
    const parsed = parseOutput(raw, { roles: run.roles, batch: run.batch, history: run.history, hiccups: run.hiccups.map((id) => ({ id })) });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.output.lessons).toHaveLength(3);
    expect(parsed.output.repeats).toHaveLength(18);
    expect(parsed.output.repeats![2].hiccups).toHaveLength(8);
    expect(parsed.output.repeats![2].hiccups).not.toContain(bad);
    expect(parsed.drops).toEqual([expect.objectContaining({ repeat: 3, dropped: [bad], repeatDropped: false })]);
    expect(dropsSection(parsed.drops)).toContain(bad);
  });

  test("this run's schema would have refused the miscopied id and taken the real one", () => {
    const s = runSchema(base, { roles: run.roles, entries: [...run.batch, ...run.history], hiccups: run.hiccups }) as typeof base;
    const allowed: string[] = s.properties.repeats.items.properties.hiccups.items.enum;
    expect(allowed).not.toContain(bad);
    expect(allowed).toContain(real);
    expect(() => claudeArgs('claude-opus-5-5', s)).not.toThrow();
  });
});

test.describe('a failed run alerts the Project Manager (#323 Q3)', () => {
  const RUN = 'https://github.com/o/r/actions/runs/1';
  const bot = { login: 'chesamel-bot[bot]' };
  const alertIssueOpen = { number: 400, user: bot, labels: [{ name: ALERT_LABEL }, { name: 'needs-human' }] };
  const stderr = [
    'file:///home/runner/work/x/.github/agents/consolidation-apply.ts:79',
    "if (!parsed.ok) throw new Error(`Consolidation's answer doesn't validate`);",
    '                       ^',
    '',
    "Error: Consolidation's answer doesn't validate; nothing was posted (Q99):",
    '- lesson 1: "x" isn\'t a Diary entry by @someone ```',
    '    at file:///home/runner/work/x/.github/agents/consolidation-apply.ts:79:24',
    '',
    'Node.js v24.0.0',
  ].join('\n');

  test('it quotes only the thrown error from the Apply step', () => {
    expect(failureText(stderr)).toBe("Error: Consolidation's answer doesn't validate; nothing was posted (Q99):\n- lesson 1: \"x\" isn't a Diary entry by @someone ```");
    expect(failureText('one\ntwo\n')).toBe('one\ntwo');
    expect(failureText('')).toBe('');
  });

  test('which runs alert: a failed decide or Apply; a successful Apply only comments; not due, nothing', () => {
    expect(alertAction({ decide: 'failure', apply: 'skipped', error: '' })).toEqual({ kind: 'failed', error: 'The "Is it due" job ended failure.' });
    expect(alertAction({ decide: 'success', apply: 'failure', error: 'Error: cap' })).toEqual({ kind: 'failed', error: 'Error: cap' });
    expect(alertAction({ decide: 'success', apply: 'cancelled', error: '' })).toMatchObject({ kind: 'failed' });
    expect(alertAction({ decide: 'success', apply: 'success', error: '' })).toEqual({ kind: 'succeeded' });
    expect(alertAction({ decide: 'success', apply: 'skipped', error: '' })).toEqual({ kind: 'none' });
  });

  test('a failure with none open opens one consolidation-failed + needs-human issue, @mentioning the Project Manager with the error and run link', () => {
    const plan = alertPlan(alertAction({ decide: 'success', apply: 'failure', error: failureText(stderr) }), [], RUN);
    expect(plan.kind).toBe('open');
    if (plan.kind !== 'open') return;
    expect(plan.issue.labels).toEqual([ALERT_LABEL, 'needs-human']);
    expect(plan.issue.body).toMatch(/^@JagpalSinghKooner, /);
    expect(plan.issue.body).toContain(`Run: ${RUN}`);
    expect(plan.issue.body).toContain("Consolidation's answer doesn't validate");
    // The quoted error mentions no one and can't close its code block.
    expect(plan.issue.body).not.toContain('@someone');
    expect(plan.issue.body.match(/```/g)).toHaveLength(2);
  });

  test("a failure with one open comments on it; anyone else's issue with the label doesn't count", () => {
    const fake = { number: 10, user: { login: 'someone' }, labels: [{ name: ALERT_LABEL }] };
    const plan = alertPlan({ kind: 'failed', error: 'Error: cap' }, [fake, alertIssueOpen], RUN);
    expect(plan).toMatchObject({ kind: 'comment', number: 400 });
    if (plan.kind === 'comment') expect(plan.body).toContain(RUN);
    expect(alertPlan({ kind: 'failed', error: 'Error: cap' }, [fake], RUN).kind).toBe('open');
  });

  test('a successful run comments on the open alert, and does nothing when none is open', () => {
    const plan = alertPlan({ kind: 'succeeded' }, [alertIssueOpen], RUN);
    expect(plan).toMatchObject({ kind: 'comment', number: 400 });
    if (plan.kind === 'comment') expect(plan.body).toContain(`succeeded: ${RUN}`);
    expect(alertPlan({ kind: 'succeeded' }, [], RUN)).toEqual({ kind: 'nothing' });
    expect(alertPlan({ kind: 'none' }, [alertIssueOpen], RUN)).toEqual({ kind: 'nothing' });
  });

  test('the workflow runs the alert after any scheduled or manual run, with only Issues write, and holds nothing', () => {
    const alert = yml.slice(yml.indexOf('\n  alert:'), yml.indexOf('\n  answer:'));
    expect(alert).toContain('needs: [decide, work, apply]');
    expect(alert).toContain("if: always() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch')");
    expect(alert).toContain('permissions: {}');
    expect(alert).toContain('permission-issues: write');
    expect(alert).not.toMatch(/permission-(contents|pull-requests):/);
    expect(alert).toContain('ERROR: ${{ needs.apply.outputs.error }}');
    expect(alert).toContain('run: node .github/agents/consolidation-alert.ts');
    expect(yml).toContain('error: ${{ steps.error.outputs.text }}');
    expect(yml).toContain("if: failure() && steps.lesson.outcome == 'failure'");
    expect(readFileSync('.github/policy/hold.ts', 'utf8')).not.toContain(ALERT_LABEL);
  });
});
