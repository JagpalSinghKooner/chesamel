import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { developerTools, harnessDeveloperTools } from '../.github/agents/engine.ts';
import { IMPLEMENT_SKILL_FILE } from '../.github/agents/skills.ts';

// #1010 (follow-up from #969): a builder's build run reads `implement`'s
// SKILL.md with the Read tool rather than starting it as a slash command.
// Its file carries `disable-model-invocation: true`, so the Skill tool refuses
// it; a slash command would have to open the workflow's prompt in mode `build`
// only, and its text (fetch the ticket from the tracker, run the whole suite,
// call `code-review`) would then lead the run against our run rules. Reading
// it keeps the context file first and our rules winning. These tests pin what
// that reading relies on, so a change to any of it fails here.

const builders = [
  { role: 'developer', workflow: 'role-developer.yml', tools: developerTools(1) },
  { role: 'harness-developer', workflow: 'role-harness-developer.yml', tools: harnessDeveloperTools(1) },
];

test('the file the run rules name is our copy of implement, still closed to the Skill tool', () => {
  expect(existsSync(IMPLEMENT_SKILL_FILE)).toBe(true);
  const skill = readFileSync(IMPLEMENT_SKILL_FILE, 'utf8');
  expect(skill).toMatch(/^name: implement$/m);
  // If an update of our copy drops this line, the Skill tool could start it: revisit #1010.
  expect(skill).toMatch(/^disable-model-invocation: true$/m);
});

for (const b of builders) {
  test(`run-${b.role}.md tells mode build to read implement's file, minus the whole suite and code-review`, () => {
    const md = readFileSync(`.github/agents/run-${b.role}.md`, 'utf8');
    expect(md).toContain(`read \`${IMPLEMENT_SKILL_FILE}\` with the Read tool`);
    expect(md).toContain('leave out its whole-suite run');
    expect(md).toContain('its `code-review` call');
  });

  test(`the ${b.role} may use the Read tool`, () => {
    expect(b.tools.allowed).toContain('Read');
    expect(b.tools.banned).not.toContain('Read');
  });

  test(`${b.workflow} starts from the context file, not a slash command, on a full checkout`, () => {
    const yml = readFileSync(`.github/workflows/${b.workflow}`, 'utf8');
    const prompt = yml.match(/\n\s+prompt: \|\n\s+(.+)\n/);
    // #1037: the context file may come in parts, so the prompt no longer says "in full".
    expect(prompt?.[1]).toMatch(/^Read \.site-agent\/context\.md before anything else/);
    // The work job's checkout of main (the first one) is whole, so site-agents/skills/ is there to read.
    const firstCheckout = yml.slice(yml.indexOf('- uses: actions/checkout@'), yml.indexOf('- name: Write the context file'));
    expect(firstCheckout).not.toContain('sparse-checkout');
  });
}
