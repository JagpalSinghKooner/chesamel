import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { lostComment, lostFollowUps } from '../.github/agents/follow-ups-kept.ts';

// #337: a fix run gets its pull request's current body in its context file,
// and the Report job stops a run that lost a `## Follow-ups` item (decision 3:
// matched by where + source; gone, or lost its `existing: #n`).

const item = (what: string, where: string, source: string, existing = '') =>
  `- role: developer | brief: no | kind: decide | what: ${what} | where: ${where} | source: ${source}${existing ? ` | existing: ${existing}` : ''}`;

const body = (...items: string[]) => ['Ticket: #229', '', '## Follow-ups', '', ...items, '', '## Handoff', '', 'Done.'].join('\n');

const paging = item("The Blog listing's paging is one page off live's", '/blog/', 'measure.mjs on /blog/');
const atoms = item('ADR-0007 still names ImagePlaceholder', 'docs/adr/0007.md', 'review of 075951d', '#295');
const spacing = item('Vertical spacing differs', '/careers/x/', 'shots.mjs');

test.describe('lostFollowUps', () => {
  test('an item dropped by a rebuild is lost (#305, now #336)', () => {
    expect(lostFollowUps(body(atoms, paging, spacing), body(atoms, spacing))).toEqual([paging]);
  });

  test('an item that lost its existing: #n is lost (#305, #295)', () => {
    const stripped = item('ADR-0007 still names ImagePlaceholder', 'docs/adr/0007.md', 'review of 075951d');
    expect(lostFollowUps(body(atoms, paging), body(stripped, paging))).toEqual([atoms]);
  });

  test('a reworded what passes (#87)', () => {
    const shorter = item('Paging one page off', '/blog/', 'measure.mjs on /blog/');
    expect(lostFollowUps(body(paging), body(shorter))).toEqual([]);
  });

  test('a changed existing number, reordering and a new item all pass', () => {
    const renumbered = item('ADR-0007 still names ImagePlaceholder', 'docs/adr/0007.md', 'review of 075951d', '#300');
    expect(lostFollowUps(body(atoms, paging), body(spacing, paging, renumbered))).toEqual([]);
  });

  test('a body that loses the whole section loses every item', () => {
    expect(lostFollowUps(body(atoms, paging), 'Ticket: #229\n\n## Handoff\n\nDone.')).toEqual([atoms, paging]);
  });

  test('an item that no longer parses counts as lost', () => {
    expect(lostFollowUps(body(paging), body(paging.replace('kind: decide', 'kind: maybe')))).toEqual([paging]);
  });

  test('an earlier None, no section or an unparseable line compares nothing', () => {
    expect(lostFollowUps(body('None'), body())).toEqual([]);
    expect(lostFollowUps('Ticket: #1', body())).toEqual([]);
    expect(lostFollowUps(body('- not an item'), body('None'))).toEqual([]);
  });

  test('the comment quotes each lost line as code, so mentions stay quiet', () => {
    const c = lostComment(305, [paging]);
    expect(c).toContain('#305');
    expect(c).toContain('#337');
    expect(c).toContain(`\n    ${paging}`);
  });
});

test.describe('the wiring', () => {
  const roles = readdirSync('.github/workflows').filter((f) => /^role-.*\.yml$/.test(f) && readFileSync(`.github/workflows/${f}`, 'utf8').includes('node .github/agents/context.ts'));

  test('the Developer, Content Writer, SEO Specialist and Harness Developer use context.ts', () => {
    expect(roles.sort()).toEqual(['role-content-writer.yml', 'role-developer.yml', 'role-harness-developer.yml', 'role-seo-specialist.yml']);
  });

  for (const f of roles) {
    test(`${f} passes the starting body from the context step to the Report job`, () => {
      const yml = readFileSync(`.github/workflows/${f}`, 'utf8');
      expect(yml).toMatch(/- name: Write the context file\n\s+id: context\n/);
      expect(yml).toContain('body_before: ${{ steps.context.outputs.body_before }}');
      expect(yml).toContain('BODY_BEFORE: ${{ needs.work.outputs.body_before }}');
    });
  }

  test('context.ts puts the body in fix mode (and rebase mode, #418) and writes body_before', () => {
    const src = readFileSync('.github/agents/context.ts', 'utf8');
    expect(src).toMatch(/if \(\(mode === 'fix' \|\| mode === 'rebase'\) && pr\)/);
    expect(src).toContain('body_before=');
    expect(src).toContain("current body");
  });

  for (const r of ['developer', 'content-writer', 'seo-specialist', 'harness-developer']) {
    test(`run-${r}.md tells a fix run to edit the body in place`, () => {
      const md = readFileSync(`.github/agents/run-${r}.md`, 'utf8');
      const fix = md.slice(md.indexOf('### Mode `fix`'), md.indexOf('## Required steps'));
      expect(fix).toContain('Never rebuild the body from the diff');
      expect(fix).toContain('(#337)');
    });
  }

  test('report.ts runs the check on fix runs', () => {
    const src = readFileSync('.github/agents/report.ts', 'utf8');
    expect(src).toContain("mode === 'fix' && bodyBefore");
    expect(src).toContain('lostFollowUps(');
  });
});
