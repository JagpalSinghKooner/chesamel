import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { plan } from '../.github/agents/engine';
import {
  BRIEF_HEADINGS,
  MAX_SCREENSHOTS,
  briefComment,
  briefMark,
  designerTools,
  isPng,
  parseOutput,
  shotPath,
  shotUrl,
} from '../.github/agents/designer-rules';
import { ticket } from '../.github/agents/fixtures';

// The Designer (#81): when the dispatcher starts it, what answer the apply
// step accepts, the Brief comment the Developer and the Reviewer read, its
// tools, and its workflow's rules.

const yml = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');
const BRIEF = BRIEF_HEADINGS.map((h) => `${h}\n\nSomething.`).join('\n\n');
const SHOT = { file: 'what-we-do_1440_0.png', caption: 'What we do, top, 1440' };
const answer = (o: object) => JSON.stringify({ action: 'brief', summary: 'The hero.', brief: BRIEF, screenshots: [SHOT], ...o });
const problems = (raw: string) => {
  const r = parseOutput(raw);
  return r.ok ? [] : r.problems;
};

test('dispatcher: a role:designer ticket starts from the frontier once role-designer.yml exists, and holds a slot (Q76)', () => {
  const t = ticket(220, { labels: ['ready-for-agent', 'role:designer'] });
  expect(plan([t], new Set(['role-developer.yml'])).skipped).toEqual([{ ticket: 220, reason: 'no role-designer.yml yet' }]);
  expect(plan([t], new Set(['role-designer.yml'])).start).toEqual([{ ticket: 220, role: 'designer' }]);
  // Three in flight: no slot left for the Designer.
  const flying = [1, 2, 3].map((n) => ticket(n, { labels: ['ready-for-agent', 'role:developer', 'in-progress'] }));
  expect(plan([...flying, t], new Set(['role-designer.yml', 'role-developer.yml'])).start).toEqual([]);
});

test('answer: a brief and a question are accepted', () => {
  expect(parseOutput(answer({}))).toMatchObject({ ok: true });
  expect(parseOutput(answer({ action: 'ask', summary: 'Which hero? I recommend A.', brief: '', screenshots: [] }))).toMatchObject({ ok: true });
});

test('answer: a brief needs its four sections, ### headings and a screenshot', () => {
  expect(problems(answer({ brief: '### Live measurements\n\nx' }))).toEqual(expect.arrayContaining(['brief lacks "### Tokens"', 'brief lacks "### Components"', 'brief lacks "### Interactions"']));
  expect(problems(answer({ brief: `## Design Brief\n\n${BRIEF}` }))).toEqual([expect.stringMatching(/### headings or smaller/)]);
  expect(problems(answer({ screenshots: [] }))).toEqual(["brief needs at least one of live's screenshots"]);
});

test('answer: a question carries no brief or screenshots', () => {
  expect(problems(answer({ action: 'ask' }))).toEqual(['ask takes no brief', 'ask takes no screenshots']);
});

test('answer: anything else is refused, with the reasons', () => {
  expect(problems('nope')).toEqual(['not JSON']);
  expect(problems('[]')).toEqual(['not an object']);
  expect(problems(answer({ action: 'split' }))).toEqual([expect.stringMatching(/isn't ask or brief/)]);
  expect(problems(answer({ extra: 1 }))).toEqual(['unknown fields: extra']);
  expect(problems(answer({ summary: '' }))).toEqual(['summary must be 1 to 4000 characters']);
});

test('answer: screenshots are shots.mjs names, each once, with a one-line caption, at most 12', () => {
  expect(problems(answer({ screenshots: [{ file: '../../etc/passwd', caption: 'x' }] }))).toEqual([expect.stringMatching(/shots\.mjs name/)]);
  expect(problems(answer({ screenshots: [{ file: 'home_800_0.png', caption: 'x' }] }))).toEqual([expect.stringMatching(/shots\.mjs name/)]);
  expect(problems(answer({ screenshots: [SHOT, SHOT] }))).toEqual([expect.stringMatching(/listed twice/)]);
  expect(problems(answer({ screenshots: [{ ...SHOT, caption: 'a](http://x' }] }))).toEqual([expect.stringMatching(/caption/)]);
  const many = Array.from({ length: MAX_SCREENSHOTS + 1 }, (_, i) => ({ file: `home_1440_${i}.png`, caption: 'x' }));
  expect(problems(answer({ screenshots: many }))).toEqual(['at most 12 screenshots']);
});

test('screenshots: only PNG bytes, one folder per ticket and run, linked by a blob URL', () => {
  expect(isPng(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe(true);
  expect(isPng(new TextEncoder().encode('<svg onload=alert(1)>'))).toBe(false);
  const path = shotPath(220, '123', SHOT.file);
  expect(path).toBe('designer/220/123/what-we-do_1440_0.png');
  expect(shotUrl('https://github.com', 'o/r', path)).toBe('https://github.com/o/r/blob/screenshots/designer/220/123/what-we-do_1440_0.png?raw=true');
});

test("brief comment: the handoff heading, a ## Design Brief the Reviewer looks for, live wins, then live's screenshots", () => {
  const c = briefComment({ ticket: 220, title: 'Hero design', runUrl: 'https://run', summary: 'The hero.', brief: BRIEF, shots: [{ caption: SHOT.caption, url: 'https://img' }] });
  expect(c).toMatch(/^## Handoff from #220: Hero design\n/);
  expect(c).toMatch(/^## Design Brief$/m);
  expect(c).toMatch(/Live chesamel\.com wins over this Brief/);
  for (const h of BRIEF_HEADINGS) expect(c).toContain(h);
  expect(c).toMatch(/### Live's screenshots\n\n\*\*What we do, top, 1440\*\*\n\n!\[What we do, top, 1440\]\(https:\/\/img\)/);
  expect(c.indexOf('## Design Brief')).toBeLessThan(c.indexOf("### Live's screenshots"));
  expect(briefMark(220, '123')).toBe('<!-- design-brief: #220 run 123 -->');
});

test('tools: read only, no gh, no web; measures live only, never with BASE', () => {
  const { allowed, banned } = designerTools();
  expect(allowed.some((a) => /BASE=|gh |Edit|Write|npm|npx/.test(a))).toBe(false);
  for (const s of ['measure.mjs', 'colours.mjs', 'shots.mjs', 'motion.mjs']) expect(allowed).toContain(`Bash(node scripts/measure-live/${s}:*)`);
  for (const b of ['Edit', 'Write', 'WebFetch', 'WebSearch', 'Bash(gh:*)', 'Bash(git push:*)', 'Bash(git commit:*)', 'Bash(npm:*)', 'Bash(curl:*)']) expect(banned).toContain(b);
});

test('schema: the answer schema, less its $comment, holds no single quote (it goes in claude_args)', () => {
  const { $comment: _, ...schema } = JSON.parse(readFileSync('.github/agents/designer-output.schema.json', 'utf8'));
  expect(JSON.stringify(schema)).not.toContain("'");
});

test('workflow: started only by workflow_dispatch, a read-only model job, and only apply holds a write token', () => {
  const w = yml('role-designer.yml');
  expect(w).toMatch(/^permissions: \{\}$/m);
  expect(w).toMatch(/^on:\n {2}workflow_dispatch:\n/m);
  expect(w).not.toMatch(/^\s+(pull_request|pull_request_target|issues|issue_comment|workflow_run):/m);
  expect(w).not.toMatch(/show_full_output|allowed_non_write_users/);
  // #1291: a canary has a group of its own, and mode `canary`.
  expect(w).toMatch(/group: designer-\$\{\{ inputs\.mode == 'canary' && 'canary' \|\| inputs\.ticket \}\}/);
  expect(w).toMatch(/timeout-minutes: 30 # Q75/);
  expect(w).toMatch(/options: \[build, canary\]/);
  const work = w.slice(w.indexOf('  work:'), w.indexOf('  apply:'));
  const apply = w.slice(w.indexOf('  apply:'), w.indexOf('  canary:'));
  // #1291: the canary job, which runs no model, mints Checks write and nothing else, to post `Canary (designer)`.
  const canary = w.slice(w.indexOf('  canary:'), w.indexOf('  usage-limit:'));
  expect(canary).not.toMatch(/claude-code-action/);
  expect(canary.match(/permission-[a-z-]+: \w+/g)).toEqual(['permission-checks: write']);
  expect(work).not.toMatch(/: write/);
  expect(work).toMatch(/permission-contents: read/);
  expect(apply).toMatch(/permission-contents: write/);
  expect(apply).toMatch(/permission-issues: write/);
  expect(apply).not.toMatch(/claude-code-action|npm ci|permission-pull-requests|checks: write/);
  for (const job of w.split(/\n {2}(?=[a-z-]+:\n)/).filter((j) => j.includes('create-github-app-token'))) expect(job).toMatch(/environment: agents/);
});

test('Role folder: role.md and an empty lessons.md, and Role scope gives the Designer no files', () => {
  expect(readFileSync('site-agents/designer/role.md', 'utf8')).toMatch(/^# Designer\n/);
  expect(readFileSync('site-agents/designer/lessons.md', 'utf8')).toMatch(/No Lessons yet/);
  const scopes = JSON.parse(readFileSync('site-agents/scopes.json', 'utf8'));
  expect(scopes.roles.designer).toEqual({ files: [], fields: [] });
});
