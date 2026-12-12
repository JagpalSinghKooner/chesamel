import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { contentWriterTools, developerTools, plan, prRole, roleTitle, roleTools } from '../.github/agents/engine';
import { posted } from '../.github/agents/review-rules';
import { ticket } from '../.github/agents/fixtures';
import { uploadPath } from '../scripts/copy-live-upload.mjs';

// The Content Writer Role (#80): its tools, its workflow, its image copier,
// and fix rounds that go to the ticket's own Role (Q65 to Q70, on #80).

const yml = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');

test('content writer: the Developer’s commands, plus WebFetch on chesamel.com only (Q65)', () => {
  const dev = developerTools(80);
  const { allowed, banned } = contentWriterTools(80);
  // #969: every Developer command but its skills (decision 31: none for the Content Writer).
  for (const a of dev.allowed.filter((a) => !a.startsWith('Skill('))) expect(allowed).toContain(a);
  expect(allowed.some((a) => a.startsWith('Skill'))).toBe(false);
  expect(allowed.filter((a) => a.startsWith('WebFetch'))).toEqual(['WebFetch(domain:chesamel.com)', 'WebFetch(domain:www.chesamel.com)']);
  expect(allowed).toContain('Bash(node scripts/copy-live-upload.mjs:*)');
  // A ban wins over an allow, so a bare WebFetch ban would block live too.
  expect(banned).not.toContain('WebFetch');
  for (const b of ['WebSearch', 'Bash(gh api:*)', 'Bash(gh issue view:*)', 'Bash(curl:*)', 'Bash(wget:*)', 'Bash(git push:*)', 'Bash(gh pr merge:*)']) {
    expect(banned).toContain(b);
  }
  expect(allowed.some((a) => /gh (api|search)|gh issue view|WebSearch|curl|wget/.test(a))).toBe(false);
});

test('roleTools: one list per Role that opens pull requests', () => {
  expect(roleTools('developer', 7)).toEqual(developerTools(7));
  expect(roleTools('content-writer', 7)).toEqual(contentWriterTools(7));
  expect(() => roleTools('designer', 7)).toThrow();
});

test('prRole: fix rounds and rebases go to the ticket’s own Role, only for Roles that open pull requests (Q67)', () => {
  expect(prRole(['role:developer', 'agent-pr'])).toBe('developer');
  expect(prRole(['role:content-writer'])).toBe('content-writer');
  expect(prRole(['role:designer'])).toBeNull();
  expect(prRole(['role:coordinator'])).toBeNull();
  expect(prRole([])).toBeNull();
  expect(prRole(['role:developer', 'role:content-writer'])).toBeNull();
  expect(roleTitle('content-writer')).toBe('Content Writer');
  expect(roleTitle('developer')).toBe('Developer');
});

test('the review comment names the Role that works the fix round', () => {
  const send = { verdict: 'send_back' as const, summary: 's', findings: [] };
  const cw = posted({ outcome: 'send-back', verdict: send, action: { do: 'wake', round: 1 }, run: 'r', role: 'content-writer' });
  expect(cw.comment).toContain('The Content Writer is starting fix round 1');
  const dev = posted({ outcome: 'send-back', verdict: send, action: { do: 'wake', round: null }, run: 'r' });
  expect(dev.comment).toContain('The Developer is starting a fix run');
});

test('the dispatcher starts a content-writer ticket once its workflow exists', () => {
  const t = ticket(120, { labels: ['ready-for-agent', 'role:content-writer'] });
  expect(plan([t], new Set(['role-developer.yml'])).skipped[0].reason).toBe('no role-content-writer.yml yet');
  expect(plan([t], new Set(['role-developer.yml', 'role-content-writer.yml'])).start).toEqual([{ ticket: 120, role: 'content-writer' }]);
});

test('role-content-writer.yml is role-developer.yml with only the Role swapped (same safety rules and caps, Q69)', () => {
  const cw = yml('role-content-writer.yml');
  expect(cw).toMatch(/^permissions: \{\}$/m);
  expect(cw).not.toMatch(/show_full_output/);
  expect(cw).toContain('run-name: "Content Writer: ${{ inputs.mode }} #${{ inputs.ticket }}"');
  expect(cw.match(/^\s+ROLE: content-writer$/gm)).toHaveLength(3);
  // Strip the header comment and the Role-specific lines: the rest must match the Developer's.
  // #969: the Developer's skills block is the one addition (decision 31: the Content Writer has none).
  const body = (s: string) =>
    s
      .slice(s.indexOf('\non:'))
      .replace(/\n {10}# Skills \(#969[^\n]*(\n {10}#[^\n]*)*\n {10}plugin_marketplaces: [^\n]*\n {10}plugins: [^\n]*/, '')
      .split('\n')
      // #1287: the hosts are recorded under the Role's own name (`role:`).
      .filter((l) => !/^\s+(ROLE|role): (developer|content-writer)$/.test(l) && !/^\s+- name: (Developer|Content Writer)$/.test(l))
      .join('\n');
  expect(body(cw)).toBe(body(yml('role-developer.yml')));
  expect(cw).not.toMatch(/plugins:|plugin_marketplaces:/);
  expect(cw).toContain('timeout-minutes: 120');
  expect(cw).toContain("--max-turns ${{ inputs.mode == 'canary' && 20 || 300 }}");
});

test('the Content Writer has its Role folder and run rules', () => {
  for (const f of ['site-agents/content-writer/role.md', 'site-agents/content-writer/lessons.md', '.github/agents/run-content-writer.md']) {
    expect(existsSync(f)).toBe(true);
  }
  const rules = readFileSync('.github/agents/run-content-writer.md', 'utf8');
  expect(rules).toContain('You are the Content Writer');
  expect(rules).toContain('{TICKET}');
  expect(rules).toContain('scripts/copy-live-upload.mjs');
});

test('copy-live-upload: only an image under live’s uploads, at the same path (Q66)', () => {
  expect(uploadPath('https://chesamel.com/wp-content/uploads/2024/05/team.jpg')).toBe('/wp-content/uploads/2024/05/team.jpg');
  expect(uploadPath('https://www.chesamel.com/wp-content/uploads/2023/11/a-b_c.webp')).toBe('/wp-content/uploads/2023/11/a-b_c.webp');
  expect(uploadPath('/wp-content/uploads/2024/05/logo.SVG')).toBe('/wp-content/uploads/2024/05/logo.SVG');
  for (const bad of [
    'https://evil.example/wp-content/uploads/2024/05/a.jpg',
    'http://chesamel.com/wp-content/uploads/2024/05/a.jpg',
    'https://chesamel.com.evil.example/wp-content/uploads/2024/05/a.jpg',
    'https://chesamel.com:8443/wp-content/uploads/2024/05/a.jpg',
    'https://chesamel.com/wp-content/uploads/2024/05/a.jpg?x=1',
    'https://chesamel.com/wp-content/plugins/x/a.jpg',
    '/wp-content/uploads/2024/05/../../../../.github/a.png',
    '/wp-content/uploads/2024/05/a.js',
    '/wp-content/uploads/2024/05/sub/a.png',
    '/wp-content/uploads/24/05/a.png',
    '/images/a.png',
    '',
  ]) {
    expect(uploadPath(bad), bad).toBeNull();
  }
});
