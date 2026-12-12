import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { developerTools, plan, prRole, roleTitle, roleTools, seoSpecialistTools } from '../.github/agents/engine';
import { posted } from '../.github/agents/review-rules';
import { ticket } from '../.github/agents/fixtures';
import { riskyReason } from '../.github/policy/policy';
import { outOfScope } from '../.github/policy/scope';
import { SCOPES } from '../.github/policy/fixtures';

// The SEO Specialist Role (#82): its tools, its workflow, its fix rounds, and
// its pull requests on redirects and URLs waiting for the Project Manager
// (Q85 and Q86, on #82).

const yml = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');

test('seo specialist: the Developer’s commands, plus WebFetch on chesamel.com only (Q85)', () => {
  const dev = developerTools(82);
  const { allowed, banned } = seoSpecialistTools(82);
  // #969: every Developer command; its own skill in place of the Developer's (tests/site-agents-skills.spec.ts).
  for (const a of dev.allowed.filter((a) => !a.startsWith('Skill('))) expect(allowed).toContain(a);
  expect(allowed).toContain('Bash(npm run:*)'); // npm run seo:live and npm run inventory
  expect(allowed.filter((a) => a.startsWith('WebFetch'))).toEqual(['WebFetch(domain:chesamel.com)', 'WebFetch(domain:www.chesamel.com)']);
  expect(allowed.some((a) => a.includes('copy-live-upload'))).toBe(false);
  // A ban wins over an allow, so a bare WebFetch ban would block live too.
  expect(banned).not.toContain('WebFetch');
  for (const b of ['WebSearch', 'Bash(gh api:*)', 'Bash(gh issue view:*)', 'Bash(curl:*)', 'Bash(wget:*)', 'Bash(git push:*)', 'Bash(gh pr merge:*)']) {
    expect(banned).toContain(b);
  }
  expect(allowed.some((a) => /gh (api|search)|gh issue view|WebSearch|curl|wget/.test(a))).toBe(false);
  expect(roleTools('seo-specialist', 7)).toEqual(seoSpecialistTools(7));
});

test('prRole: an seo-specialist ticket gets its own fix rounds and rebases', () => {
  expect(prRole(['role:seo-specialist', 'agent-pr'])).toBe('seo-specialist');
  expect(prRole(['role:seo-specialist', 'role:developer'])).toBeNull();
  // The run name and fix-run de-duplication both use roleTitle: it must read SEO, not Seo.
  expect(roleTitle('seo-specialist')).toBe('SEO Specialist');
});

test('the review comment names the SEO Specialist for its fix round', () => {
  const send = { verdict: 'send_back' as const, summary: 's', findings: [] };
  const p = posted({ outcome: 'send-back', verdict: send, action: { do: 'wake', round: 2 }, run: 'r', role: 'seo-specialist' });
  expect(p.comment).toContain('The SEO Specialist is starting fix round 2');
});

test('the dispatcher starts an seo-specialist ticket once its workflow exists', () => {
  const t = ticket(90, { labels: ['ready-for-agent', 'role:seo-specialist'] });
  expect(plan([t], new Set(['role-developer.yml'])).skipped[0].reason).toBe('no role-seo-specialist.yml yet');
  expect(plan([t], new Set(['role-developer.yml', 'role-seo-specialist.yml'])).start).toEqual([{ ticket: 90, role: 'seo-specialist' }]);
});

test('role-seo-specialist.yml is role-developer.yml with only the Role swapped (same safety rules and caps)', () => {
  const seo = yml('role-seo-specialist.yml');
  expect(seo).toMatch(/^permissions: \{\}$/m);
  expect(seo).not.toMatch(/show_full_output/);
  expect(seo.match(/^\s+ROLE: seo-specialist$/gm)).toHaveLength(3);
  // dispatch.ts finds a running fix by `${roleTitle(role)}: fix #<n>`.
  expect(seo).toContain(`run-name: "${roleTitle('seo-specialist')}: \${{ inputs.mode }}`);
  // Strip the header comment and the Role-specific lines: the rest must match the Developer's.
  const body = (s: string) =>
    s
      .slice(s.indexOf('\non:'))
      .split('\n')
      // #969: each Role installs its own plugin. #1287: and records its hosts under its own name (`role:`).
      .filter((l) => !/^\s+(ROLE|role): (developer|seo-specialist)$/.test(l) && !/^\s+- name: (Developer|SEO Specialist)$/.test(l) && !/^ {10}plugins: (developer|seo-specialist)@mattpocock-copy$/.test(l))
      .join('\n');
  expect(body(seo)).toBe(body(yml('role-developer.yml')));
  expect(seo).toContain('timeout-minutes: 120');
  expect(seo).toContain("--max-turns ${{ inputs.mode == 'canary' && 20 || 300 }}");
});

test('the SEO Specialist has its Role folder and run rules', () => {
  for (const f of ['site-agents/seo-specialist/role.md', 'site-agents/seo-specialist/lessons.md', '.github/agents/run-seo-specialist.md']) {
    expect(existsSync(f)).toBe(true);
  }
  const rules = readFileSync('.github/agents/run-seo-specialist.md', 'utf8');
  expect(rules).toContain('You are the SEO Specialist');
  expect(rules).toContain('{TICKET}');
  expect(rules).toContain('npm run seo:live');
  expect(rules).toContain('## Sources');
  expect(readFileSync('.github/agents/run-reviewer.md', 'utf8')).toContain('`role:seo-specialist` ticket (#82 Q86)');
});

test('its redirect and URL changes wait for the Project Manager; its other files are in scope and not risky', () => {
  const file = (filename: string) => ({ filename, status: 'modified' as const });
  expect(riskyReason(file('public/_redirects'))).not.toBeNull();
  expect(riskyReason(file('urls/decisions.json'))).not.toBeNull();
  expect(riskyReason(file('src/lib/structured-data.ts'))).toBeNull();
  expect(riskyReason({ filename: 'src/content/news/old.md', status: 'removed' })).not.toBeNull();
  const scope = (files: ReturnType<typeof file>[], contents = {}) =>
    outOfScope(files, { scopes: SCOPES, ticket: 90, role: 'seo-specialist', contents });
  const own = ['public/_redirects', 'urls/inventory.json', 'src/data/page-seo.json', 'src/lib/structured-data.ts', 'public/images/share/x.jpg'];
  expect(scope(own.map(file))).toEqual([]);
  expect(scope([file('src/components/pages/BlogPostPage.astro')])).toEqual(['src/components/pages/BlogPostPage.astro']);
  const md = 'src/content/news/a.md';
  const page = (seoTitle: string, title: string) => `---\ntitle: ${title}\nseoTitle: ${seoTitle}\n---\nBody\n`;
  expect(scope([file(md)], { [md]: { base: page('A', 'T'), head: page('B', 'T') } })).toEqual([]);
  expect(scope([file(md)], { [md]: { base: page('A', 'T'), head: page('A', 'U') } })).toEqual([`${md}: title`]);
});
