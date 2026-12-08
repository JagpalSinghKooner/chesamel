// #1009 (follow-up from #969): a skill whose SKILL.md carries
// `disable-model-invocation: true` only a person may start, so the Skill tool
// refuses it to a Role's model. Each Role given one (the builders' `implement`
// since #969, the Coordinator's `to-tickets` and `triage` since #1009) reads its
// file with the Read tool instead, at the point its run rules name, and our
// copy of the skill stays as he wrote it (UPSTREAM.md: "unchanged").

import { expect, test } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROLE_SKILLS, type SkillRole } from '../.github/agents/skills.ts';

const SKILLS = 'site-agents/skills/mattpocock/skills';

/** Every skill in our copy, by name, with its SKILL.md path. */
const skillFiles = new Map<string, string>(
  readdirSync(SKILLS).flatMap((group) =>
    readdirSync(join(SKILLS, group)).map((folder) => {
      const path = join(SKILLS, group, folder, 'SKILL.md');
      const name = readFileSync(path, 'utf8').match(/^name:\s*(\S+)\s*$/m)?.[1] ?? folder;
      return [name, path] as [string, string];
    }),
  ),
);

const personOnly = (skill: string) => /^disable-model-invocation:\s*true\s*$/m.test(readFileSync(skillFiles.get(skill)!, 'utf8'));

const RULES: Record<SkillRole, string> = {
  coordinator: '.github/agents/run-coordinator.md',
  developer: '.github/agents/run-developer.md',
  'harness-developer': '.github/agents/run-harness-developer.md',
  'seo-specialist': '.github/agents/run-seo-specialist.md',
  reviewer: '.github/agents/run-reviewer.md',
} as Record<SkillRole, string>;

const skillsParagraph = (file: string) => readFileSync(file, 'utf8').match(/\*\*Your skills \([^)]*\)\.\*\*[^\n]*/)?.[0] ?? '';

test('the Coordinator\'s to-tickets and triage are person-only in our copy, as the hiccup found', () => {
  expect(personOnly('to-tickets')).toBe(true);
  expect(personOnly('triage')).toBe(true);
  expect(personOnly('grilling')).toBe(false);
  expect(personOnly('domain-modeling')).toBe(false);
});

for (const [role, skills] of Object.entries(ROLE_SKILLS) as [SkillRole, readonly string[]][]) {
  for (const skill of skills.filter(personOnly)) {
    test(`${RULES[role]} reads ${skill}'s SKILL.md with the Read tool, since the Skill tool refuses it`, () => {
      const paragraph = skillsParagraph(RULES[role]);
      expect(paragraph, RULES[role]).not.toBe('');
      expect(paragraph).toContain(`\`${skillFiles.get(skill)}\``);
      expect(paragraph).toMatch(/with the Read tool/);
    });
  }
}

test('the Coordinator says when it reads each: to-tickets for a split or mismatch, triage in watch and refresh', () => {
  const paragraph = skillsParagraph(RULES.coordinator);
  expect(paragraph).toMatch(/\*\*`to-tickets`\*\*[^*]*`split`[^*]*`mismatch`/);
  expect(paragraph).toMatch(/\*\*`triage`\*\*[^*]*`watch`[^*]*`refresh`/);
});

test('the Coordinator leaves out what its rules forbid: publishing, labels, setup and triage\'s AI disclaimer', () => {
  const paragraph = skillsParagraph(RULES.coordinator);
  expect(paragraph).toMatch(/disclaimer/);
  expect(paragraph).toMatch(/AI attribution/);
  expect(paragraph).toMatch(/quiz/);
});
