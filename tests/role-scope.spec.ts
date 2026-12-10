import { test, expect } from '@playwright/test';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { APPROVAL_ONLY_MARKER, PM_ONLY_PATHS, evaluate, report, riskyReason } from '../.github/policy/policy';
import { SCOPE_FIXTURES, SCOPES } from '../.github/policy/fixtures';
import { splitFrontmatter, type Yaml } from '../.github/policy/frontmatter';
import { globRegExp, roleFields, ticketOf } from '../.github/policy/scope';

// Role scope in the `Policy check` (#95), from site-agents/scopes.json.
for (const f of SCOPE_FIXTURES) {
  test(`role scope: ${f.name}`, () => {
    const result = evaluate(f.input);
    expect(result.conclusion).toBe(f.conclusion);
    if (f.rules) expect(result.failures.map((x) => x.rule)).toEqual(f.rules);
    if (f.approvalOnly !== undefined) expect(result.approvalOnly).toBe(f.approvalOnly);
    const scope = result.failures.find((x) => x.rule === 'role-scope');
    expect(scope?.files ?? []).toEqual(f.conclusion === 'success' ? [] : f.outOfScope);
  });
}

test('role scope: a scope-only failure is marked approval-only and names the file and field', () => {
  const f = SCOPE_FIXTURES.find((x) => x.name === 'the Developer changes wording')!;
  const out = report(evaluate(f.input));
  expect(out.title).toContain('approval only');
  expect(out.summary).toContain(APPROVAL_ONLY_MARKER);
  expect(out.summary).toContain('**role-scope:**');
  expect(out.summary).toContain('`role:developer`');
  expect(out.summary).toContain('src/content/pages/culture.md: sections.0.heading');
});

test('role scope: scopes.json holds the seven Roles and the four field groups', () => {
  expect(Object.keys(SCOPES.roles).sort()).toEqual(['content-writer', 'coordinator', 'designer', 'developer', 'harness-developer', 'reviewer', 'seo-specialist']);
  expect(Object.keys(SCOPES.fieldGroups).sort()).toEqual(['alt', 'design', 'seo', 'wording']);
  for (const role of Object.keys(SCOPES.roles)) {
    for (const f of SCOPES.roles[role].fields) if (f.startsWith('@')) expect(SCOPES.fieldGroups[f.slice(1)], `${role} ${f}`).toBeDefined();
  }
  // Q45: the SEO, design and wording groups belong to one Role each.
  expect(roleFields(SCOPES, 'developer')).not.toContain('seoTitle');
  expect(roleFields(SCOPES, 'content-writer')).not.toContain('**.tone');
});

test('role scope: every file scopes.json names exists', () => {
  for (const role of Object.values(SCOPES.roles)) {
    for (const g of [...role.files, ...(role.except ?? [])]) {
      const literal = g.replace(/\/\*\*$/, '');
      if (!literal.includes('*')) expect(existsSync(literal), g).toBe(true);
    }
  }
});

test('role scope: scopes.json is a rule path', () => {
  expect(riskyReason({ filename: 'site-agents/scopes.json', status: 'modified' })).not.toBeNull();
  // #1049 (ADR-0018 decision 4): the Policy check's own list, the only one, keeps it the Project Manager's.
  expect(PM_ONLY_PATHS).toContain('site-agents/**');
});

test('role scope: globs', () => {
  const file = (p: string, s: string) => globRegExp(p, '/').test(s);
  const field = (p: string, s: string) => globRegExp(p, '.').test(s);
  expect(file('src/content/**/*.md', 'src/content/pages/culture.md')).toBe(true);
  expect(file('src/content/**/*.md', 'src/content/blog/news/a.md')).toBe(true);
  expect(file('src/content/**/*.md', 'src/content/page-schemas.ts')).toBe(false);
  expect(file('src/content/**/*.md', 'src/contentx/a.md')).toBe(false);
  expect(file('urls/**', 'urls/live.json')).toBe(true);
  expect(file('urls/**', 'urlsx')).toBe(false);
  expect(file('**', 'anything/at/all.ts')).toBe(true);
  expect(field('**.heading', 'heading')).toBe(true);
  expect(field('**.heading', 'sections.0.items.2.heading')).toBe(true);
  expect(field('**.heading', 'subheading')).toBe(false);
  expect(field('**.paragraphs.*', 'hero.paragraphs.1')).toBe(true);
  expect(field('sections.**.items.*', 'sections.1.items.0')).toBe(true);
  expect(field('sections.**.items.*', 'sections.1.items.0.icon')).toBe(false);
  expect(field('sections.**.src', 'sections.0.start.image.src')).toBe(true);
  expect(field('sections.**.src', 'image.src')).toBe(false);
  expect(field('listen.**', 'listen.spotify')).toBe(true);
});

test('role scope: the ticket comes from the body or the branch, and the two must agree', () => {
  expect(ticketOf('Ticket: #42', 'whatever')).toEqual({ ticket: 42 });
  expect(ticketOf('', '42-fix')).toEqual({ ticket: 42 });
  expect(ticketOf('Ticket: #42', '42-fix')).toEqual({ ticket: 42 });
  expect(ticketOf('Ticket: #42', '7-fix').ticket).toBeNull();
  expect(ticketOf('', 'main')).toEqual({ ticket: null });
});

test('role scope: the frontmatter reader gives the yaml package\'s data for every content file', () => {
  const files = globSync('src/content/**/*.md');
  expect(files.length).toBeGreaterThan(300);
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    const fm = text.match(/^---\n([\s\S]*?)\n---/)![1];
    expect(splitFrontmatter(text).data, f).toEqual(parse(fm) ?? {});
  }
});

test('role scope: the frontmatter reader handles quoting, folding and core-schema scalars like yaml', () => {
  const cases = [
    'a: "x, y: z"\nb: \'it\'\'s\'\nc: plain # comment\n',
    'n: 12\nf: 1.5\nt: true\nz: null\ne:\ns: "\\u00e9\\n"\n',
    'k:\n- a\n- b\nm:\n  - { x: 1, y: [1, 2, "3"] }\n  - x: 2\n    y: z\n',
    'long: one two\n  three four\n\n  five\nq: "a\n  b"\n',
    'v: { heading: A, text: One, two, three }\n',
  ];
  for (const c of cases) expect(splitFrontmatter(`---\n${c}---\n`).data, c).toEqual(parse(c));
});

test('role scope: every field in the content files is on a list, apart from known ones that wait', () => {
  const allowed = Object.keys(SCOPES.roles).flatMap((r) => roleFields(SCOPES, r));
  // Out of scope for every Role on purpose: Q45 and the review of #95.
  const known = ['hubspotFormId', 'pillar', 'card.image.src', 'steps.*.image.src'];
  const paths = new Set<string>();
  const walk = (v: Yaml, path: string) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}.${i}`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k);
    else paths.add(path);
  };
  for (const f of globSync('src/content/**/*.md')) walk(splitFrontmatter(readFileSync(f, 'utf8')).data, '');
  const unlisted = [...paths]
    .filter((p) => !allowed.some((g) => globRegExp(g, '.').test(p)))
    // A key with spaces is prose split by an unquoted comma in a flow mapping, a content bug, which waits.
    .filter((p) => !p.split('.').some((k) => k.includes(' ')))
    .map((p) => p.replace(/\.\d+(?=\.|$)/g, '.*'));
  expect([...new Set(unlisted)].filter((p) => !known.includes(p))).toEqual([]);
});

test('role scope: run.ts reads scopes.json from the base branch and never runs pull request content', () => {
  const run = readFileSync('.github/policy/run.ts', 'utf8');
  expect(run).toContain("rawStrict('site-agents/scopes.json', pr.base.ref)");
  for (const f of ['.github/policy/run.ts', '.github/policy/scope.ts', '.github/policy/frontmatter.ts', '.github/policy/policy.ts']) {
    const src = readFileSync(f, 'utf8');
    expect(src, f).not.toMatch(/\beval\(|new Function|child_process|import\(|from 'yaml'/);
  }
});
