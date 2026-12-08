// Our own copy of Matt Pocock's skills, installed for the Coordinator (#960,
// ADR-0016 decision 31): the copy is in this repository, pinned to one commit,
// and role-coordinator.yml installs only the Coordinator's four skills from it
// through a local marketplace, never from his repository at run time.

import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { ROLE_SKILLS, SKILLS_COMMIT, SKILLS_MARKETPLACE, SKILLS_MARKETPLACE_PATH, pluginFor, skillRules } from '../.github/agents/skills.ts';
import { coordinatorTools } from '../.github/agents/coordinator-rules.ts';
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
    expect(SKILLS_COMMIT).toMatch(/^9169c92c[0-9a-f]{32}$/);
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
});

test.describe('role-coordinator.yml installs them from the copy', () => {
  const workflow = parse(readFileSync('.github/workflows/role-coordinator.yml', 'utf8'));
  const steps = Object.values(workflow.jobs).flatMap((job) => (job as { steps?: Record<string, unknown>[] }).steps ?? []);
  const coordinator = steps.find((s) => s.name === 'Coordinator') as { uses: string; with: Record<string, string> };

  test('through the local path, never a URL, and only its own plugin', () => {
    expect(coordinator.uses).toMatch(/^anthropics\/claude-code-action@/);
    expect(coordinator.with.plugin_marketplaces.trim()).toBe(SKILLS_MARKETPLACE_PATH);
    expect(coordinator.with.plugins.trim()).toBe(pluginFor('coordinator'));
  });

  test('main\'s whole checkout comes first, so the copy is there', () => {
    const job = Object.values(workflow.jobs).find((j) => ((j as { steps?: unknown[] }).steps ?? []).includes(coordinator)) as { steps: Record<string, any>[] };
    const before = job.steps.slice(0, job.steps.indexOf(coordinator));
    const checkout = before.find((s) => String(s.uses).startsWith('actions/checkout@') && !s.with?.path);
    expect(checkout?.with?.ref).toBe('main');
    expect(checkout?.with?.['sparse-checkout']).toBeUndefined();
  });

  test('no workflow reaches his repository', () => {
    for (const name of readdirSync('.github/workflows')) {
      const text = readFileSync(join('.github/workflows', name), 'utf8');
      expect(text, name).not.toMatch(/github\.com\/mattpocock|mattpocock\/skills/);
    }
  });

  test('the Coordinator may use only its own skills, in every mode', () => {
    for (const mode of ['split', 'check', 'intake', 'pr-check'] as const) {
      const skills = coordinatorTools(mode).allowed.filter((a) => a.startsWith('Skill'));
      expect(skills).toEqual(skillRules('coordinator'));
      expect(skills).toContain('Skill(coordinator:grilling)');
      expect(skills).not.toContain('Skill');
    }
  });
});
