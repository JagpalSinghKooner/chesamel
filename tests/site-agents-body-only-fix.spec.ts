import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { contentWriterTools, developerTools, seoSpecialistTools } from '../.github/agents/engine';

// #348: a fix round whose only change is the pull request's body pushed no
// commit, so CI and a fresh `Agent review` never started (#275, #305 worked
// around it with a hiccup file). #348 ended such a fix with an empty commit,
// which re-ran CI on an unchanged tree; #793 replaces that: the fix pushes no
// commit, and the Report job starts `Agent review` again on the same head
// (tests/site-agents-unchanged-fix.spec.ts).

const ROLES = ['developer', 'content-writer', 'seo-specialist'] as const;
const LINE = 'starts `Agent review` again on that same head, with no CI re-run on an unchanged tree; that review counts as a fix round (#793)';

test('mode fix step 5 in each pull-request Role pushes no commit for a body-only fix, and its review starts again (#793)', () => {
  for (const role of ROLES) {
    const md = readFileSync(`.github/agents/run-${role}.md`, 'utf8');
    const fix = md.slice(md.indexOf('### Mode `fix`'), md.indexOf('## Required steps'));
    const step5 = fix.split('\n').find((l) => l.startsWith('5. '));
    expect(step5, role).toContain("**A fix that changed only the pull request's body**");
    expect(step5, role).toContain(LINE);
    expect(step5, role).toContain('never an empty commit, a hiccup file or any other change just to get a push');
    expect(step5, role).not.toContain('--allow-empty');
  }
});

// #1161: a commit stays allowed; the push is the push job's, never the model's.
test('a commit stays allowed and a push is banned, for every pull-request Role', () => {
  for (const tools of [developerTools(348), contentWriterTools(348), seoSpecialistTools(348)]) {
    // #1162: git's own commands, no longer `Bash(git:*)`.
    expect(tools.allowed).toContain('Bash(git commit:*)');
    const banned = tools.banned.filter((b) => b.startsWith('Bash(git '));
    const isBanned = (cmd: string) => banned.some((b) => cmd.startsWith(b.slice('Bash('.length, -':*)'.length)));
    expect(isBanned('git commit -m "Fix x (#348)"')).toBe(false);
    expect(isBanned('git push origin 348-x')).toBe(true);
  }
});
