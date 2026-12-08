// Our own copy of Matt Pocock's skills (#960, ADR-0016 decision 31): the copy
// is in this repository, pinned to one commit, and each Role's workflow
// installs only that Role's skills from it through a local marketplace, never
// from his repository at run time: the Coordinator since #960, the Developer,
// Harness Developer, SEO Specialist and Reviewer since #969.

import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { ROLE_SKILLS, SKILLS_COMMIT, SKILLS_MARKETPLACE, SKILLS_MARKETPLACE_PATH, pluginFor, skillRules } from '../.github/agents/skills.ts';
import { coordinatorTools } from '../.github/agents/coordinator-rules.ts';
import { contentWriterTools, developerTools, harnessDeveloperTools, roleTools, seoSpecialistTools } from '../.github/agents/engine.ts';
import { designerTools } from '../.github/agents/designer-rules.ts';
import { reviewerTools } from '../.github/agents/review-rules.ts';
import { pmOnly } from '../.github/policy/policy.ts';

const COPY = 'site-agents/skills/mattpocock';

/** ADR-0016 decision 31's skills, at his paths under skills/. */
const NAMED = [
  'productivity/grilling',
  'productivity/writing-for-agents',
  'engineering/domain-modeling',
  'engineering/to-tickets',
  'engineering/triage',
  'engineering/implement',
  'engineering/tdd',
  'engineering/diagnosing-bugs',
  'engineering/codebase-design',
  'engineering/pr',
  'engineering/code-review',
  'engineering/research',
];

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

const skillName = (folder: string) => readFileSync(join(COPY, 'skills', folder, 'SKILL.md'), 'utf8').match(/^name:\s*(\S+)\s*$/m)?.[1];

const marketplace = JSON.parse(readFileSync(join(COPY, '.claude-plugin/marketplace.json'), 'utf8'));

test.describe('the copy (#960)', () => {
  test('holds only the named skills, his LICENSE, our marketplace and the pin record', () => {
    expect(readdirSync(COPY).sort()).toEqual(['.claude-plugin', 'LICENSE', 'UPSTREAM.md', 'skills']);
    expect(readdirSync(join(COPY, '.claude-plugin'))).toEqual(['marketplace.json']);
    expect(readdirSync(join(COPY, 'skills')).sort()).toEqual(['engineering', 'productivity']);
    const folders = ['engineering', 'productivity'].flatMap((b) => readdirSync(join(COPY, 'skills', b)).map((s) => `${b}/${s}`));
    expect(folders.sort()).toEqual([...NAMED].sort());
    for (const folder of NAMED) expect(existsSync(join(COPY, 'skills', folder, 'SKILL.md')), folder).toBe(true);
  });

  test('none of his CLAUDE.md, AGENTS.md, GLOSSARY.md, workflows, in-progress or deprecated skills', () => {
    for (const file of filesUnder(COPY)) {
      expect(file).not.toMatch(/(^|\/)(CLAUDE|AGENTS|GLOSSARY|README)\.md$/);
      expect(file).not.toMatch(/\/(in-progress|deprecated|misc|\.github|docs)\//);
    }
  });

  test('keeps his MIT licence', () => {
    const licence = readFileSync(join(COPY, 'LICENSE'), 'utf8');
    expect(licence).toMatch(/MIT License/);
    expect(licence).toMatch(/Matt Pocock/);
  });

  test('records the commit it was copied from', () => {
    // #972: the weekly check's Update moves the pin, so any full commit.
    expect(SKILLS_COMMIT).toMatch(/^[0-9a-f]{40}$/);
    expect(readFileSync(join(COPY, 'UPSTREAM.md'), 'utf8')).toContain(SKILLS_COMMIT);
  });

  test('is on the Project Manager\'s list, so any change waits for their approval', () => {
    expect(pmOnly({ filename: `${COPY}/skills/productivity/grilling/SKILL.md`, status: 'modified' })).toBe(true);
    expect(pmOnly({ filename: `${COPY}/.claude-plugin/marketplace.json`, status: 'added' })).toBe(true);
  });
});

test.describe('the marketplace: one plugin per Role, only its own skills', () => {
  test('is named as skills.ts says and lives where the workflow points', () => {
    expect(marketplace.name).toBe(SKILLS_MARKETPLACE);
    expect(SKILLS_MARKETPLACE_PATH).toBe(`./${COPY}`);
  });

  test('each plugin is a Role, from this folder, listing exactly that Role\'s skills', () => {
    expect(marketplace.plugins.map((p: { name: string }) => p.name).sort()).toEqual(Object.keys(ROLE_SKILLS).sort());
    for (const plugin of marketplace.plugins) {
      expect(plugin.source).toBe('./');
      expect(plugin.strict).toBe(false);
      const names = plugin.skills.map((path: string) => {
        expect(path).toMatch(/^\.\/skills\/(engineering|productivity)\/[a-z-]+$/);
        return skillName(path.slice('./skills/'.length));
      });
      expect(names.sort()).toEqual([...ROLE_SKILLS[plugin.name as keyof typeof ROLE_SKILLS]].sort());
    }
  });

  test('the Coordinator gets grilling, domain-modeling, to-tickets and triage (decision 31)', () => {
    expect([...ROLE_SKILLS.coordinator].sort()).toEqual(['domain-modeling', 'grilling', 'to-tickets', 'triage']);
  });

  // #969: decision 31's mapping for the other Roles, word for word.
  test('every other Role gets decision 31\'s skills, and the Content Writer and Designer none (#969)', () => {
    const builder = ['codebase-design', 'diagnosing-bugs', 'implement', 'pr', 'tdd'];
    expect([...ROLE_SKILLS.developer].sort()).toEqual(builder);
    expect([...ROLE_SKILLS['harness-developer']].sort()).toEqual([...builder, 'writing-for-agents'].sort());
    expect([...ROLE_SKILLS.reviewer]).toEqual(['code-review']);
    expect([...ROLE_SKILLS['seo-specialist']]).toEqual(['research']);
    expect(Object.keys(ROLE_SKILLS).sort()).toEqual(['coordinator', 'developer', 'harness-developer', 'reviewer', 'seo-specialist']);
  });

  test('every named skill is some Role\'s, so none sits unused (#969)', () => {
    const used = new Set(Object.values(ROLE_SKILLS).flat());
    expect(NAMED.map((folder) => skillName(folder)).filter((n) => !used.has(n as never))).toEqual([]);
  });
});

/** Each Role with skills: its workflow and its claude-code-action step's name. */
const INSTALLS = [
  { role: 'coordinator', workflow: 'role-coordinator.yml', step: 'Coordinator' },
  { role: 'developer', workflow: 'role-developer.yml', step: 'Developer' },
  { role: 'harness-developer', workflow: 'role-harness-developer.yml', step: 'Harness Developer' },
  { role: 'seo-specialist', workflow: 'role-seo-specialist.yml', step: 'SEO Specialist' },
  { role: 'reviewer', workflow: 'review.yml', step: 'Reviewer' },
] as const;

type Step = { name?: string; uses?: string; with?: Record<string, any> };
type Job = { steps?: Step[] };

function claudeSteps(workflow: string): { job: Job; step: Step }[] {
  const jobs = Object.values(parse(readFileSync(join('.github/workflows', workflow), 'utf8')).jobs) as Job[];
  return jobs.flatMap((job) => (job.steps ?? []).filter((s) => String(s.uses).startsWith('anthropics/claude-code-action@')).map((step) => ({ job, step })));
}

test.describe('each Role\'s workflow installs its own plugin from the copy (#960, #969)', () => {
  test('every Role with skills is installed somewhere', () => {
    expect(INSTALLS.map((i) => i.role).sort()).toEqual(Object.keys(ROLE_SKILLS).sort());
  });

  for (const { role, workflow, step: stepName } of INSTALLS) {
    test(`${workflow}: through the local path, never a URL, and only the ${role}'s plugin`, () => {
      const found = claudeSteps(workflow).filter(({ step }) => step.name === stepName);
      expect(found).toHaveLength(1);
      const { step } = found[0];
      expect(String(step.with?.plugin_marketplaces).trim()).toBe(SKILLS_MARKETPLACE_PATH);
      expect(String(step.with?.plugins).trim()).toBe(pluginFor(role));
    });

    test(`${workflow}: main's whole checkout comes first, at the workspace, so the copy is there`, () => {
      const { job, step } = claudeSteps(workflow).find(({ step }) => step.name === stepName)!;
      const before = job.steps!.slice(0, job.steps!.indexOf(step));
      const checkout = before.find((s) => String(s.uses).startsWith('actions/checkout@') && !s.with?.path);
      expect(checkout?.with?.ref).toBe('main');
      expect(checkout?.with?.['sparse-checkout']).toBeUndefined();
    });
  }

  test('the Content Writer, Designer and Consolidation install no plugin (decision 31)', () => {
    for (const workflow of ['role-content-writer.yml', 'role-designer.yml', 'consolidation.yml']) {
      for (const { step } of claudeSteps(workflow)) {
        expect(step.with?.plugins, workflow).toBeUndefined();
        expect(step.with?.plugin_marketplaces, workflow).toBeUndefined();
      }
    }
  });

  test('no other claude-code-action step installs a plugin', () => {
    const allowed = new Set(INSTALLS.map((i) => `${i.workflow}/${i.step}`));
    for (const workflow of readdirSync('.github/workflows')) {
      for (const { step } of claudeSteps(workflow)) {
        if (allowed.has(`${workflow}/${step.name}`)) continue;
        expect(step.with?.plugins, `${workflow}/${step.name}`).toBeUndefined();
        expect(step.with?.plugin_marketplaces, `${workflow}/${step.name}`).toBeUndefined();
      }
    }
  });

  test('no workflow reaches his repository', () => {
    for (const name of readdirSync('.github/workflows')) {
      const text = readFileSync(join('.github/workflows', name), 'utf8');
      expect(text, name).not.toMatch(/github\.com\/mattpocock|mattpocock\/skills/);
    }
  });
});

const skillsOf = (allowed: string[]) => allowed.filter((a) => a.startsWith('Skill'));

test.describe('each Role may use only its own skills', () => {
  test('the Coordinator, in every mode', () => {
    for (const mode of ['split', 'check', 'intake', 'pr-check'] as const) {
      const skills = skillsOf(coordinatorTools(mode).allowed);
      expect(skills).toEqual(skillRules('coordinator'));
      expect(skills).toContain('Skill(coordinator:grilling)');
      expect(skills).not.toContain('Skill');
    }
  });

  test('the Developer, Harness Developer, SEO Specialist and Reviewer (#969)', () => {
    expect(skillsOf(developerTools(969).allowed)).toEqual(skillRules('developer'));
    expect(skillsOf(harnessDeveloperTools(969).allowed)).toEqual(skillRules('harness-developer'));
    expect(skillsOf(seoSpecialistTools(969).allowed)).toEqual(skillRules('seo-specialist'));
    expect(skillsOf(reviewerTools(null).allowed)).toEqual(skillRules('reviewer'));
    expect(skillsOf(reviewerTools('https://0123abcd.chesamel.pages.dev').allowed)).toEqual(skillRules('reviewer'));
    expect(skillsOf(harnessDeveloperTools(969).allowed)).toContain('Skill(harness-developer:writing-for-agents)');
    expect(skillsOf(developerTools(969).allowed)).not.toContain('Skill(writing-for-agents)');
    for (const tools of [developerTools(969), harnessDeveloperTools(969), seoSpecialistTools(969), reviewerTools(null)]) {
      expect(tools.allowed).not.toContain('Skill');
      expect(tools.banned.some((b) => b.startsWith('Skill'))).toBe(false);
    }
  });

  test('the Content Writer and Designer none (decision 31)', () => {
    expect(skillsOf(contentWriterTools(969).allowed)).toEqual([]);
    expect(skillsOf(designerTools().allowed)).toEqual([]);
  });

  test('roleTools gives each builder its own list', () => {
    for (const role of ['developer', 'harness-developer', 'seo-specialist'] as const) {
      expect(skillsOf(roleTools(role, 7).allowed)).toEqual(skillRules(role));
    }
    expect(skillsOf(roleTools('content-writer', 7).allowed)).toEqual([]);
  });
});

test.describe('each Role\'s run rules say when it uses each skill (#969)', () => {
  const RULES = {
    coordinator: '.github/agents/run-coordinator.md',
    developer: '.github/agents/run-developer.md',
    'harness-developer': '.github/agents/run-harness-developer.md',
    'seo-specialist': '.github/agents/run-seo-specialist.md',
    reviewer: '.github/agents/run-reviewer.md',
  } as const;

  for (const [role, file] of Object.entries(RULES) as [keyof typeof RULES, string][]) {
    test(`${file} names each of its skills and says the run rules win`, () => {
      const text = readFileSync(file, 'utf8');
      const section = text.match(/\*\*Your skills \([^)]*\)\.\*\*[^\n]*/)?.[0] ?? '';
      expect(section, file).not.toBe('');
      for (const skill of ROLE_SKILLS[role]) expect(section, `${file}: ${skill}`).toContain(`\`${skill}\``);
      expect(section).toMatch(/these rules win/);
    });
  }

  test('the Content Writer\'s and Designer\'s run rules name no skill', () => {
    for (const file of ['.github/agents/run-content-writer.md', '.github/agents/run-designer.md']) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/\*\*Your skills/);
    }
  });
});
