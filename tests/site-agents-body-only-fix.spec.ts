import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { contentWriterTools, developerTools, seoSpecialistTools } from '../.github/agents/engine';

// #348: a fix round whose only change is the pull request's body pushed no
// commit, so CI and a fresh `Agent review` never started (#275, #305 worked
// around it with a hiccup file). Each pull-request Role's mode `fix` now ends a
// body-only fix with an empty commit, which `Bash(git:*)` already allows.

const ROLES = ['developer', 'content-writer', 'seo-specialist'] as const;
const LINE = '`git commit --allow-empty -m "Body-only fix: <what> (#{TICKET})"`, then `git push origin {BRANCH}` (#348)';

test('mode fix step 5 in each pull-request Role ends a body-only fix with an empty commit and a push', () => {
  for (const role of ROLES) {
    const md = readFileSync(`.github/agents/run-${role}.md`, 'utf8');
    const fix = md.slice(md.indexOf('### Mode `fix`'), md.indexOf('## Required steps'));
    const step5 = fix.split('\n').find((l) => l.startsWith('5. '));
    expect(step5, role).toContain("**A fix that changed only the pull request's body**");
    expect(step5, role).toContain(LINE);
    expect(step5, role).toContain('Never add a hiccup file or any other change just to get a push.');
  }
});

test('the empty commit is allowed and its push is not banned, for every pull-request Role', () => {
  for (const tools of [developerTools(348), contentWriterTools(348), seoSpecialistTools(348)]) {
    expect(tools.allowed).toContain('Bash(git:*)');
    const banned = tools.banned.filter((b) => b.startsWith('Bash(git '));
    for (const cmd of ['git commit --allow-empty -m "Body-only fix: x (#348)"', 'git push origin 348-x']) {
      expect(banned.some((b) => cmd.startsWith(b.slice('Bash('.length, -':*)'.length))), cmd).toBe(false);
    }
  }
});
