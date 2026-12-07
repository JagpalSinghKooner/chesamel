import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { GREP_RULE } from '../.github/agents/grep-rule.ts';
import { roleTools } from '../.github/agents/engine.ts';
import { reviewerTools } from '../.github/agents/review-rules.ts';
import { coordinatorTools } from '../.github/agents/coordinator-rules.ts';
import { designerTools } from '../.github/agents/designer-rules.ts';
import { consolidationTools } from '../.github/agents/consolidation-rules.ts';

// #869: a plain `grep` whose quoted pattern held an interval, an anchor, `$`,
// alternation or a backtick was refused in Role runs (8 hiccups), since no
// Role allowed `grep` and Claude Code's built-in read-only check asks for
// approval on those shapes. Every Role's settings now allow one plain grep;
// Claude Code still confines its paths to the checkout.

/** Whether a command matches a `Bash(<prefix>:*)` rule as Claude Code reads it: the prefix, then a space or the end. */
function matchesPrefixRule(rule: string, command: string): boolean {
  const m = /^Bash\((.+):\*\)$/.exec(rule);
  if (!m) return false;
  return command === m[1] || command.startsWith(`${m[1]} `);
}

const everyRole: [string, { allowed: string[]; banned: string[] }][] = [
  ['developer', roleTools('developer', 1)],
  ['content-writer', roleTools('content-writer', 1)],
  ['seo-specialist', roleTools('seo-specialist', 1)],
  ['harness-developer', roleTools('harness-developer', 1)],
  ['reviewer', reviewerTools(null)],
  ['reviewer with a Preview', reviewerTools('https://0123abcd.chesamel.pages.dev')],
  ['coordinator split', coordinatorTools('split')],
  ['coordinator check', coordinatorTools('check')],
  ['designer', designerTools()],
  ['consolidation', consolidationTools()],
];

// The shapes the hiccups logged, each one plain grep in its own call.
const refusedBefore = [
  'grep -n -o -E ".{0,200}(Office card|Other Locations|London Office|phone row).{0,300}" docs/changes-from-live.md',
  'grep -n -E "^#{2,4} " .site-agent/context.md',
  "grep -c -E '^- |#416$' AGENTS.md",
  'grep -o "<script type=\\"module\\"[^>]*>.\\{0,60\\}" dist/who-we-are/index.html',
  'grep -rn "never `cat`" .github tests',
];

test('the rule is one plain grep with any arguments', () => {
  expect(GREP_RULE).toBe('Bash(grep:*)');
});

for (const [name, { allowed, banned }] of everyRole) {
  test(`${name} allows one plain grep with any quoted pattern`, () => {
    expect(allowed, name).toContain(GREP_RULE);
    expect(banned.some((b) => b === 'Bash(grep:*)' || b.startsWith('Bash(grep ')), `${name} bans no grep`).toBe(false);
    for (const command of refusedBefore) {
      expect(allowed.some((r) => matchesPrefixRule(r, command)), command).toBe(true);
    }
  });
}

test('the grep rule lets no other command through', () => {
  // `Bash(grep:*)` needs a space after the prefix: egrep, grepx and the like stay refused.
  for (const command of ['egrep -n x AGENTS.md', 'grepx AGENTS.md', 'rgrep x .']) {
    expect(matchesPrefixRule(GREP_RULE, command), command).toBe(false);
  }
});

test('every Role settings script reads its list from a function that carries the rule', () => {
  // A new tools script built its own list would miss the rule: each one must
  // take it from the Role's function above.
  const scripts = readdirSync('.github/agents').filter((f) => /tools\.ts$/.test(f) && f !== 'session-tools.ts');
  expect(scripts.sort()).toEqual(['consolidation-tools.ts', 'coordinator-tools.ts', 'designer-tools.ts', 'review-tools.ts', 'tools.ts']);
  const fromFunction: Record<string, RegExp> = {
    'tools.ts': /roleTools\(role, ticket\)/,
    'review-tools.ts': /reviewerTools\(/,
    'coordinator-tools.ts': /coordinatorTools\(/,
    'designer-tools.ts': /designerTools\(\)/,
    'consolidation-tools.ts': /consolidationTools\(\)/,
  };
  for (const f of scripts) {
    expect(readFileSync(`.github/agents/${f}`, 'utf8'), f).toMatch(fromFunction[f]);
  }
});
