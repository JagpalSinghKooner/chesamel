// Matt Pocock's skills, from our own copy (#960, ADR-0016 decision 31).
//
// The copy lives in site-agents/skills/mattpocock/ (on the Project Manager's
// list), pinned to the commit in its UPSTREAM.md, and is a local plugin
// marketplace: claude-code-action's `plugin_marketplaces` takes the folder's
// path, never his repository's URL, so nothing is fetched from github.com at
// run time. Each Role installs one plugin, named after it, listing only its
// own skills, and its settings allow only those skills (`skillRules()`).
// Tests in tests/site-agents-skills.spec.ts.

/** The copy's folder, as `plugin_marketplaces` takes it: a local path. */
export const SKILLS_MARKETPLACE_PATH = './site-agents/skills/mattpocock';
/** The `name` in the copy's .claude-plugin/marketplace.json. */
export const SKILLS_MARKETPLACE = 'mattpocock-copy';
/** The commit the copy was taken from (UPSTREAM.md). */
export const SKILLS_COMMIT = '9169c92c5e536f285f006f878095963b4afc675e';

/**
 * `implement`'s file in our copy. Its `disable-model-invocation: true` closes
 * it to the Skill tool, so the builders' run rules have mode `build` read this
 * file with the Read tool (#969). Kept so, not started as a slash command
 * (#1010): a slash command would have to open the workflow's prompt in mode
 * `build` alone, and its text (fetch the ticket from the tracker, run the
 * whole suite, call `code-review`) would lead the run ahead of the context
 * file and our run rules. Tests in tests/site-agents-implement-read.spec.ts.
 */
export const IMPLEMENT_SKILL_FILE = 'site-agents/skills/mattpocock/skills/engineering/implement/SKILL.md';

/** The Developer's and Harness Developer's shared skills (decision 31). */
const BUILDER_SKILLS = ['implement', 'tdd', 'diagnosing-bugs', 'codebase-design', 'pr'] as const;

/**
 * Each Role's skills, by the `name` in their SKILL.md (decision 31): the
 * Coordinator's since #960, the other Roles' since #969. The Content Writer
 * and the Designer have none, and nothing comes from his `in-progress` folder.
 * Each key is the Role's plugin in the marketplace and its `role:` label.
 */
export const ROLE_SKILLS = {
  coordinator: ['grilling', 'domain-modeling', 'to-tickets', 'triage'],
  developer: [...BUILDER_SKILLS],
  'harness-developer': [...BUILDER_SKILLS, 'writing-for-agents'],
  reviewer: ['code-review'],
  'seo-specialist': ['research'],
} as const satisfies Record<string, readonly string[]>;

export type SkillRole = keyof typeof ROLE_SKILLS;

/** The `plugins` entry for a Role: its plugin in our marketplace. */
export const pluginFor = (role: SkillRole) => `${role}@${SKILLS_MARKETPLACE}`;

/**
 * The permission rules that let a Role use its own skills and no other: each
 * by its plugin's name (`coordinator:grilling`), as a plugin's skills are
 * called, and by its bare name.
 */
export const skillRules = (role: SkillRole) => (ROLE_SKILLS[role] as readonly string[]).flatMap((s) => [`Skill(${role}:${s})`, `Skill(${s})`]);
