import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';

// #416: Site Agent runs chained allowed commands (pipes, `;`, `&&`, loops,
// heredocs, shell variables, `sed`, `python3 -`, `node -e`) and the runner
// refused the whole call; 23 hiccups logged it. Each Role reads only its own
// run file (#23), so every `.github/agents/run-*.md` carries the same rule,
// word for word, and a new Role's run file can't miss it.
const RULE =
  '**One plain command per call (#416).** Each Bash call is one allowed command on its own: no pipes (`|`), no `;`, `&&` or `||` chains, no loops, no heredocs, no redirects (`>`, `2>&1`), and no `$(…)`, `${…}`, `$?` or other shell variables. The runner refuses the whole call when any part of it is a shape it doesn\'t allow, even when each command in it is allowed on its own, so run them one at a time, one call each. Read and search files with the Read, Glob and Grep tools (one plain `grep` in its own call is fine too, on files inside the checkout, its quoted pattern holding any regex, such as `{0,200}`, `^`, `$` or `|`, #869), never `sed`, `awk`, `python3 -` or `node -e`; a run that may change files edits them with the Edit or Write tool only.';

const runFiles = readdirSync('.github/agents').filter((f) => /^run-.+\.md$/.test(f));

test('there are run files to check', () => {
  // The eight Roles with run rules today; a new one only adds to this.
  for (const f of [
    'run-consolidation.md',
    'run-content-writer.md',
    'run-coordinator.md',
    'run-designer.md',
    'run-developer.md',
    'run-harness-developer.md',
    'run-reviewer.md',
    'run-seo-specialist.md',
  ]) {
    expect(runFiles, f).toContain(f);
  }
});

for (const f of runFiles) {
  test(`${f} carries the one-command rule`, () => {
    const text = readFileSync(`.github/agents/${f}`, 'utf8');
    expect(text, f).toContain(RULE);
    expect(text.split(RULE).length - 1, `${f} carries it once`).toBe(1);
  });

  test(`${f} keeps the rule out of its Required steps`, () => {
    // required-steps.ts reads only the `## Required steps` section (#171):
    // the rule must sit above it, so it never becomes a Required command.
    const text = readFileSync(`.github/agents/${f}`, 'utf8');
    const required = text.indexOf('## Required steps');
    // A run file with no Required steps section (run-consolidation.md has
    // none) passes on purpose: there is nothing the rule could leak into.
    if (required === -1) return;
    expect(text.indexOf(RULE), f).toBeLessThan(required);
  });
}
