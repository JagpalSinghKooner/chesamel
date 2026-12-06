// Fixture pull requests for the `Policy check` (#16), one per rule and case.
// tests/policy-check.spec.ts runs each through evaluate() in `Build and test`.

import { readFileSync } from 'node:fs';
import { pmOnly, type ChangedFile, type PolicyInput, type Review } from './policy.ts';
import type { Scopes } from './scope.ts';

export interface Fixture {
  name: string;
  input: PolicyInput;
  conclusion: 'success' | 'failure';
  rules?: string[];
  approvalOnly?: boolean;
}

const HEAD = 'head0000';
const OLD = 'old00000';

const pr = (over: Partial<PolicyInput>): PolicyInput => ({
  author: 'chesamel-bot[bot]',
  headSha: HEAD,
  body: 'Closes #123.',
  commitMessages: ['Copy the hero from live (#123)'],
  files: [],
  reviews: [],
  isChangeRequest: false,
  ...over,
});

const file = (filename: string, status: ChangedFile['status'] = 'modified', previous_filename?: string): ChangedFile => ({
  filename,
  status,
  ...(previous_filename ? { previous_filename } : {}),
});

const review = (state: string, commit_id = HEAD, at = '2026-11-29T12:00:00Z', user = 'JagpalSinghKooner'): Review => ({
  user,
  state,
  commit_id,
  submitted_at: at,
});

export const GLOBAL_CSS_BASE = `@import "tailwindcss";

@theme static {
  --container-7xl: 83rem;
  --spacing-insight-rings: min(57.5rem, 63.89vw);
}

:root {
  --radius: 0;
}

@theme inline {
  --radius-sm: calc(var(--radius) * 0.6);
}
`;

const css = (head: string): Partial<PolicyInput> => ({
  files: [file('src/styles/global.css')],
  globalCss: { base: GLOBAL_CSS_BASE, head },
});

// Every kind of risky path (Q1 and decision 13), unapproved.
const RISKY: [string, ChangedFile][] = [
  ['a deleted page', file('src/pages/careers.astro', 'removed')],
  ['a deleted content file', file('src/content/insights/old-post.md', 'removed')],
  ['a renamed content file', file('src/content/insights/new-name.md', 'renamed', 'src/content/insights/old-name.md')],
  ['a renamed page', file('src/pages/team.astro', 'renamed', 'src/pages/people.astro')],
  ['the redirects', file('public/_redirects')],
  ['the headers', file('public/_headers')],
  ['the URL inventory', file('urls/live.json')],
  ['the Astro config', file('astro.config.mjs')],
  ['the forms data', file('src/data/forms.ts')],
  ['the consent data', file('src/data/consent.ts')],
  ['the Form organism', file('src/components/organisms/Form.astro')],
  ['the cookie banner', file('src/components/organisms/CookieBanner.astro')],
  ['the form field', file('src/components/molecules/FormField.astro')],
  ['the form library', file('src/components/lib/form.ts')],
  ['the form styles', file('src/components/lib/form-styles.ts')],
  ['the theme roles', file('src/styles/theme.css')],
  ['the theme data', file('src/data/theme.ts')],
  ['the design system colours', file('src/design-system/colours.ts')],
  ['a Role file', file('site-agents/developer/role.md')],
  ['a new file under site-agents', file('site-agents/scopes.json', 'added')],
  ['AGENTS.md', file('AGENTS.md')],
  ['the glossary', file('GLOSSARY.md')],
  ['an ADR', file('docs/adr/0010-new.md', 'added')],
  ['a workflow', file('.github/workflows/ci.yml')],
  ['CODEOWNERS', file('.github/CODEOWNERS')],
  ['the policy script', file('.github/policy/policy.ts')],
  ['a hook', file('.claude/hooks/no-ai-attribution.sh')],
  ['the agent docs', file('docs/agents/handoff.md')],
  ['a changed test', file('tests/pages.ts')],
  ['a deleted test', file('tests/smoke.spec.ts', 'removed')],
  ['a renamed test', file('tests/new.spec.ts', 'renamed', 'tests/old.spec.ts')],
  ['a file moved out of a risky folder', file('docs/notes.md', 'renamed', 'docs/adr/0001-old.md')],
  // ADR-0010 decision 3 (#173): only a new hiccup file skips approval.
  ['a changed hiccup file', file('docs/agents/hiccups/2026-12-01-131-session-name.md')],
  ['a deleted hiccup file', file('docs/agents/hiccups/2026-12-01-131-session-name.md', 'removed')],
  ['a renamed hiccup file', file('docs/agents/hiccups/2026-12-01-131-renamed.md', 'renamed', 'docs/agents/hiccups/2026-12-01-131-session-name.md')],
  ['a rule file moved into the hiccups folder', file('docs/agents/hiccups/2026-12-02-200-x.md', 'renamed', 'docs/agents/handoff.md')],
  ['a new non-Markdown file in the hiccups folder', file('docs/agents/hiccups/run.sh', 'added')],
  ['a new file in a hiccups subfolder', file('docs/agents/hiccups/old/2026-12-02-200-x.md', 'added')],
];

export const FIXTURES: Fixture[] = [
  // #430: the Project Manager's list fails as `risky-path`, the rest as
  // `awaits-review` (a green Agent review clears it); both only wait.
  ...RISKY.map(([what, f]): Fixture => ({
    name: pmOnly(f) ? `${what} without approval waits for the Project Manager` : `${what} without approval waits for a green Agent review`,
    input: pr({ files: [file('src/content/insights/a.md'), f] }),
    conclusion: 'failure',
    rules: [pmOnly(f) ? 'risky-path' : 'awaits-review'],
    approvalOnly: true,
  })),
  ...RISKY.map(([what, f]): Fixture => ({
    name: `${what} passes once the Project Manager approves the head commit`,
    input: pr({ files: [f], reviews: [review('APPROVED')] }),
    conclusion: 'success',
  })),

  {
    name: 'a new hiccup file passes without approval (ADR-0010 decision 3)',
    input: pr({ files: [file('src/content/insights/a.md'), file('docs/agents/hiccups/2026-12-02-200-flaky-test.md', 'added')] }),
    conclusion: 'success',
  },

  // The tap (Q2).
  {
    name: 'a push after the approval fails again',
    input: pr({ files: [file('public/_redirects')], reviews: [review('APPROVED', OLD)] }),
    conclusion: 'failure',
    rules: ['risky-path'],
    approvalOnly: true,
  },
  {
    name: 'a fresh approval on the new head passes again',
    input: pr({ files: [file('public/_redirects')], reviews: [review('APPROVED', OLD, '2026-11-29T10:00:00Z'), review('APPROVED', HEAD, '2026-11-29T11:00:00Z')] }),
    conclusion: 'success',
  },
  {
    name: 'a dismissed approval no longer counts',
    input: pr({ files: [file('public/_redirects')], reviews: [review('DISMISSED')] }),
    conclusion: 'failure',
    rules: ['risky-path'],
    approvalOnly: true,
  },
  {
    name: 'changes requested after an approval no longer counts',
    input: pr({ files: [file('public/_redirects')], reviews: [review('APPROVED', HEAD, '2026-11-29T10:00:00Z'), review('CHANGES_REQUESTED', HEAD, '2026-11-29T11:00:00Z')] }),
    conclusion: 'failure',
    rules: ['risky-path'],
    approvalOnly: true,
  },
  {
    name: 'a comment-only review after an approval keeps it',
    input: pr({ files: [file('public/_redirects')], reviews: [review('APPROVED', HEAD, '2026-11-29T10:00:00Z'), review('COMMENTED', HEAD, '2026-11-29T11:00:00Z')] }),
    conclusion: 'success',
  },
  {
    name: "someone else's approval is not the Project Manager's",
    input: pr({ files: [file('public/_redirects')], reviews: [review('APPROVED', HEAD, '2026-11-29T10:00:00Z', 'chesamel-bot[bot]')] }),
    conclusion: 'failure',
    rules: ['risky-path'],
    approvalOnly: true,
  },
  {
    name: "the Project Manager's own pull request passes a risky path (Q4)",
    input: pr({ author: 'JagpalSinghKooner', files: [file('AGENTS.md')] }),
    conclusion: 'success',
  },

  // AI attribution.
  {
    name: 'a Claude co-author trailer in a commit fails',
    input: pr({ commitMessages: ['Fix the footer\n\nCo-Authored-By: Claude <noreply@anthropic.com>'] }),
    conclusion: 'failure',
    rules: ['ai-attribution'],
    approvalOnly: false,
  },
  {
    name: 'a Claude Code footer in the body fails',
    input: pr({ body: 'Closes #123.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)' }),
    conclusion: 'failure',
    rules: ['ai-attribution'],
    approvalOnly: false,
  },
  {
    name: 'attribution fails even on the Project Manager’s own pull request',
    input: pr({ author: 'JagpalSinghKooner', commitMessages: ['x\n\nco-authored-by:claude'] }),
    conclusion: 'failure',
    rules: ['ai-attribution'],
  },
  {
    name: 'attribution next to a risky path is not approval-only',
    input: pr({ files: [file('AGENTS.md')], body: 'Generated with Claude Code' }),
    conclusion: 'failure',
    rules: ['risky-path', 'ai-attribution'],
    approvalOnly: false,
  },
  {
    name: 'mentioning Claude without attribution passes',
    input: pr({ body: 'Documents how Claude Code runs the Developer Role.' }),
    conclusion: 'success',
  },

  // The Requester (Q3, Q6).
  {
    name: 'a Change Request with its Requester and quoted words passes',
    input: pr({ isChangeRequest: true, body: 'Closes #123.\n\nRequester: Jagpal\n\n> Please publish this report as an Insight.' }),
    conclusion: 'success',
  },
  {
    name: 'a bold Requester label passes too',
    input: pr({ isChangeRequest: true, body: '**Requester:** Jagpal\n> Change the hero colour.' }),
    conclusion: 'success',
  },
  {
    name: 'a Change Request missing the Requester’s name fails',
    input: pr({ isChangeRequest: true, body: 'Requester:\n\n> Please publish this report.' }),
    conclusion: 'failure',
    rules: ['requester'],
    approvalOnly: false,
  },
  {
    name: 'a Change Request missing the quoted words fails',
    input: pr({ isChangeRequest: true, body: 'Requester: Jagpal\n\nPlease publish this report.' }),
    conclusion: 'failure',
    rules: ['requester'],
    approvalOnly: false,
  },
  {
    name: 'an empty quote line does not count',
    input: pr({ isChangeRequest: true, body: 'Requester: Jagpal\n>\n' }),
    conclusion: 'failure',
    rules: ['requester'],
  },
  {
    name: 'a pull request that is not a Change Request needs no Requester',
    input: pr({ body: 'Closes #123.' }),
    conclusion: 'success',
  },

  // What passes.
  {
    name: 'a compliant content-only change passes',
    input: pr({ files: [file('src/content/insights/a.md'), file('src/content/insights/b.md', 'added'), file('public/wp-content/uploads/2026/11/a.jpg', 'added')] }),
    conclusion: 'success',
  },
  {
    name: 'a Component change passes',
    input: pr({ files: [file('src/components/organisms/Hero.astro'), file('src/pages/index.astro'), file('src/pages/new.astro', 'added')] }),
    conclusion: 'success',
  },
  {
    name: 'a new test file passes (decision 29)',
    input: pr({ files: [file('tests/new-page.spec.ts', 'added')] }),
    conclusion: 'success',
  },

  // global.css's @theme blocks.
  {
    name: 'a token added at the end of @theme static passes',
    input: pr(css(GLOBAL_CSS_BASE.replace('min(57.5rem, 63.89vw);\n', 'min(57.5rem, 63.89vw);\n  /* #99 */\n  --spacing-card-gap: 1.75rem;\n'))),
    conclusion: 'success',
  },
  {
    name: 'a change outside the @theme blocks passes',
    input: pr(css(GLOBAL_CSS_BASE.replace('--radius: 0;', '--radius: 0;\n  --x: 1;'))),
    conclusion: 'success',
  },
  {
    name: 'a changed token in @theme static waits',
    input: pr(css(GLOBAL_CSS_BASE.replace('83rem', '80rem'))),
    conclusion: 'failure',
    rules: ['awaits-review'],
    approvalOnly: true,
  },
  {
    name: 'a removed token in @theme static waits',
    input: pr(css(GLOBAL_CSS_BASE.replace('  --container-7xl: 83rem;\n', ''))),
    conclusion: 'failure',
    rules: ['awaits-review'],
  },
  {
    name: 'a token inserted mid-block in @theme static waits',
    input: pr(css(GLOBAL_CSS_BASE.replace('  --container-7xl: 83rem;\n', '  --container-7xl: 83rem;\n  --new: 1;\n'))),
    conclusion: 'failure',
    rules: ['awaits-review'],
  },
  {
    name: 'a token added to @theme inline waits',
    input: pr(css(GLOBAL_CSS_BASE.replace('* 0.6);\n', '* 0.6);\n  --radius-md: 1px;\n'))),
    conclusion: 'failure',
    rules: ['awaits-review'],
  },
  {
    name: 'a token appended to @theme static that redeclares an existing one waits',
    input: pr(css(GLOBAL_CSS_BASE.replace('min(57.5rem, 63.89vw);\n', 'min(57.5rem, 63.89vw);\n  --container-7xl: 10rem;\n'))),
    conclusion: 'failure',
    rules: ['awaits-review'],
  },
  {
    name: 'a new @theme block waits',
    input: pr(css(GLOBAL_CSS_BASE + '\n@theme {\n  --x: 1;\n}\n')),
    conclusion: 'failure',
    rules: ['awaits-review'],
  },
  {
    name: 'a deleted global.css waits',
    input: pr({ files: [file('src/styles/global.css', 'removed')] }),
    conclusion: 'failure',
    rules: ['awaits-review'],
  },
];

// Role scope (#95): each Role's pull request against site-agents/scopes.json.
// tests/role-scope.spec.ts runs these, checking each names what waits.

export interface ScopeFixture extends Fixture {
  /** Exactly what the check names as out of scope. */
  outOfScope: string[];
}

export const SCOPES = JSON.parse(readFileSync('site-agents/scopes.json', 'utf8')) as Scopes;

const PAGE = `---
title: Our Culture
hero:
  title: Our Culture
  subtitle: Take a look
sections:
  - type: intro
    heading: Our Vision
    paragraphs:
      - We aspire to bring people together.
    image: { src: /wp-content/uploads/2025/01/a.png, alt: "" }
    links:
      - { label: Who We Are, href: /who-we-are/, tone: light }
  - type: cards
    heading: Our values
    tone: dark
    layout: boxes
    items:
      - { heading: Teamwork, text: Finding the right collaborators., icon: users }
  - type: logos
    tone: light
seoTitle: Culture | Chesamel
---

The body.
`;

const POST = `---
title: "A new Insight"
date: "2026-11-30T09:00:00Z"
author: "chesamel"
hero: {"src":"/wp-content/uploads/2026/11/new.jpg","alt":"A team at work"}
pillars: ["marketing-engine"]
industries: []
---

What we learned.
`;

const PAGE_FILE = 'src/content/pages/culture.md';
const POST_FILE = 'src/content/blog/a-new-insight.md';
const edit = (from: string, to: string, text = PAGE) => {
  if (!text.includes(from)) throw new Error(`fixture text not found: ${from}`);
  return text.replace(from, to);
};

/** A pull request for ticket #200 labelled `role:<role>`; each content file changes from PAGE (or nothing, when added) to `heads`. */
const scoped = (role: string | null, files: ChangedFile[], heads: Record<string, string> = {}, over: Partial<PolicyInput> = {}): PolicyInput =>
  pr({
    body: 'Ticket: #200',
    files,
    scope: {
      scopes: SCOPES,
      ticket: 200,
      role,
      contents: Object.fromEntries(
        files
          .filter((f) => f.filename.startsWith('src/content/') && f.filename.endsWith('.md'))
          .map((f) => [f.filename, { base: f.status === 'added' ? undefined : PAGE, head: heads[f.filename] ?? PAGE }]),
      ),
    },
    ...over,
  });

const inScope = (name: string, input: PolicyInput): ScopeFixture => ({ name, input, conclusion: 'success', outOfScope: [] });
const waits = (name: string, input: PolicyInput, outOfScope: string[]): ScopeFixture => ({
  name,
  input,
  conclusion: 'failure',
  rules: ['role-scope'],
  approvalOnly: true,
  outOfScope,
});

const pageEdit = (role: string, from: string, to: string) => scoped(role, [file(PAGE_FILE)], { [PAGE_FILE]: edit(from, to) });
// The logos Section moved from last to first.
const REORDERED = edit('  - type: logos\n    tone: light\n', '').replace('sections:\n', 'sections:\n  - type: logos\n    tone: light\n');
const UNLISTED = 'hubspotFormId: 00000000-0000-0000-0000-000000000000\nseoTitle:';
const BUTTON = 'src/components/atoms/Button.astro';
const HICCUP = 'docs/agents/hiccups/2026-12-02-200-flaky-test.md';
const OLD_HICCUP = 'docs/agents/hiccups/2026-12-01-131-session-name.md';

export const SCOPE_FIXTURES: ScopeFixture[] = [
  // The Developer: everything but the SEO files, and design fields only.
  inScope('the Developer changes a Component', scoped('developer', [file(BUTTON)])),
  inScope(
    'the Developer adds a Section photo under uploads (Q59) and a register row',
    scoped('developer', [file('public/wp-content/uploads/2026/11/a.png', 'added'), file('docs/changes-from-live.md')]),
  ),
  inScope('the Developer changes a design field', pageEdit('developer', '    layout: boxes\n', '    layout: grid\n')),
  inScope('the Developer sets a Section space', pageEdit('developer', '  - type: logos\n', '  - type: logos\n    space: 72/112\n')),
  inScope('the Developer reorders Sections', scoped('developer', [file(PAGE_FILE)], { [PAGE_FILE]: REORDERED })),
  inScope('the Developer changes a Section image path (Q57)', pageEdit('developer', '2025/01/a.png', '2025/01/b.png')),
  inScope('the Developer changes a card icon', pageEdit('developer', 'icon: users', 'icon: star')),
  waits('the Developer changes an SEO file', scoped('developer', [file('src/lib/seo.ts'), file(BUTTON)]), ['src/lib/seo.ts']),
  waits('the Developer changes a share image', scoped('developer', [file('public/images/share/culture.png')]), ['public/images/share/culture.png']),
  waits('the Developer changes wording', pageEdit('developer', 'heading: Our Vision', 'heading: Our Mission'), [`${PAGE_FILE}: sections.0.heading`]),
  waits('the Developer changes the body', pageEdit('developer', 'The body.', 'A new body.'), [`${PAGE_FILE}: body`]),
  waits('the Developer changes an seo field', pageEdit('developer', 'Culture | Chesamel', 'Our Culture | Chesamel'), [`${PAGE_FILE}: seoTitle`]),
  waits('the Developer changes alt text in a content file', pageEdit('developer', 'alt: ""', 'alt: A photo'), [`${PAGE_FILE}: sections.0.image.alt`]),
  waits(
    'the Developer adds a Section with wording',
    pageEdit('developer', '  - type: logos\n', '  - type: cta\n    heading: Talk to us\n  - type: logos\n'),
    [`${PAGE_FILE}: sections.2.heading`],
  ),
  inScope('the Developer passes once the Project Manager approves the head commit', {
    ...pageEdit('developer', 'heading: Our Vision', 'heading: Our Mission'),
    reviews: [review('APPROVED')],
  }),
  waits(
    'an approval of an older commit does not count',
    { ...pageEdit('developer', 'heading: Our Vision', 'heading: Our Mission'), reviews: [review('APPROVED', OLD)] },
    [`${PAGE_FILE}: sections.0.heading`],
  ),

  // The Content Writer: content .md files, wording, alt and entry metadata.
  inScope(
    'the Content Writer rewords a heading and the body',
    scoped('content-writer', [file(PAGE_FILE)], { [PAGE_FILE]: edit('The body.', 'New words.', edit('Our Vision', 'Our Mission')) }),
  ),
  inScope('the Content Writer writes alt text', pageEdit('content-writer', 'alt: ""', 'alt: A photo')),
  inScope('the Content Writer changes a button label and link (Q56)', pageEdit('content-writer', '{ label: Who We Are, href: /who-we-are/', '{ label: About us, href: /about/')),
  inScope(
    'the Content Writer adds a new Insight with its image and a register row',
    scoped('content-writer', [file(POST_FILE, 'added'), file('public/wp-content/uploads/2026/11/new.jpg', 'added'), file('docs/changes-from-live.md')], {
      [POST_FILE]: POST,
    }),
  ),
  waits('the Content Writer changes a Component', scoped('content-writer', [file(BUTTON)]), [BUTTON]),
  waits('the Content Writer changes a content schema', scoped('content-writer', [file('src/content/page-schemas.ts')]), ['src/content/page-schemas.ts']),
  waits('the Content Writer changes a design field', pageEdit('content-writer', '    layout: boxes\n', '    layout: grid\n'), [`${PAGE_FILE}: sections.1.layout`]),
  waits('the Content Writer reorders Sections', scoped('content-writer', [file(PAGE_FILE)], { [PAGE_FILE]: REORDERED }), [`${PAGE_FILE}: sections`]),
  waits('the Content Writer changes an seo field', pageEdit('content-writer', 'Culture | Chesamel', 'Our Culture'), [`${PAGE_FILE}: seoTitle`]),
  waits(
    'the Content Writer adds a new Insight with an seo field',
    scoped('content-writer', [file(POST_FILE, 'added')], { [POST_FILE]: edit('industries: []\n', 'industries: []\nseoTitle: "New"\n', POST) }),
    [`${POST_FILE}: seoTitle`],
  ),
  {
    ...waits(
      'the Content Writer adds a new Page, which needs tests/pages.ts and design fields',
      scoped('content-writer', [file('src/content/pages/new.md', 'added'), file('tests/pages.ts')], { 'src/content/pages/new.md': PAGE }),
      [
        'src/content/pages/new.md: sections.0.image.src, sections.0.links.0.tone, sections.0.type, sections.1.items.0.icon, sections.1.layout, sections.1.tone, sections.1.type, sections.2.tone, sections.2.type, seoTitle',
        'tests/pages.ts',
      ],
    ),
    // Changing tests/pages.ts is a risky path too (#16), one a green Agent review clears (#430).
    rules: ['awaits-review', 'role-scope'],
  },

  // The SEO Specialist: the SEO files and the seo* fields.
  inScope(
    'the SEO Specialist changes the SEO files and a share image',
    scoped('seo-specialist', [
      file('src/lib/seo.ts'),
      file('src/data/page-seo.json'),
      file('src/components/organisms/Seo.astro'),
      file('public/images/share/a.png', 'added'),
      file('docs/changes-from-live.md'),
    ]),
  ),
  inScope('the SEO Specialist changes an seo field', pageEdit('seo-specialist', 'Culture | Chesamel', 'Our Culture | Chesamel')),
  waits('the SEO Specialist changes wording', pageEdit('seo-specialist', 'heading: Our Vision', 'heading: Vision'), [`${PAGE_FILE}: sections.0.heading`]),
  waits('the SEO Specialist changes a Component', scoped('seo-specialist', [file(BUTTON)]), [BUTTON]),
  {
    // Deleting a content file is a risky path too (#16).
    ...waits('the SEO Specialist deletes a content file', scoped('seo-specialist', [file(PAGE_FILE, 'removed')]), [`${PAGE_FILE} (a content file deleted)`]),
    rules: ['risky-path', 'role-scope'],
  },

  // The Harness Developer (#630): the gates, the engine and its tests, all in
  // scope, and every pull request waits for the Project Manager (ADR-0013 decision 1).
  {
    ...inScope(
      'the Harness Developer changes a workflow, scopes.json, a script and adds an engine test',
      scoped('harness-developer', [
        file('.github/workflows/role-developer.yml'),
        file('site-agents/scopes.json'),
        file('scripts/x.mjs'),
        file('tests/site-agents-x.spec.ts', 'added'),
      ]),
    ),
    conclusion: 'failure',
    rules: ['risky-path'],
    approvalOnly: true,
  },
  {
    ...waits(
      'the Harness Developer changes a Component, an ADR and the glossary',
      scoped('harness-developer', [file(BUTTON), file('docs/adr/0014-x.md', 'added'), file('GLOSSARY.md')]),
      [BUTTON, 'docs/adr/0014-x.md', 'GLOSSARY.md'],
    ),
    rules: ['risky-path', 'awaits-review', 'role-scope'],
  },

  // New hiccup files (ADR-0010 decision 3, #173): every pull-request-opening Role may add one, and only add.
  ...['developer', 'content-writer', 'seo-specialist'].map((role) =>
    inScope(`the ${role} Role adds a hiccup file beside its work`, scoped(role, [file('docs/changes-from-live.md'), file(HICCUP, 'added')])),
  ),
  ...['developer', 'content-writer', 'seo-specialist'].flatMap((role) => [
    { ...waits(`the ${role} Role changes an existing hiccup file`, scoped(role, [file(OLD_HICCUP)]), [OLD_HICCUP]), rules: ['awaits-review', 'role-scope'] },
    {
      ...waits(`the ${role} Role deletes an existing hiccup file`, scoped(role, [file(OLD_HICCUP, 'removed')]), [OLD_HICCUP]),
      rules: ['awaits-review', 'role-scope'],
    },
  ]),
  {
    ...waits(
      'the Developer renames an existing hiccup file',
      scoped('developer', [file(HICCUP, 'renamed', OLD_HICCUP)]),
      [HICCUP],
    ),
    rules: ['awaits-review', 'role-scope'],
  },
  waits('the designer Role adds a hiccup file', scoped('designer', [file(HICCUP, 'added')]), [HICCUP]),

  // Roles with no files.
  ...['coordinator', 'designer', 'reviewer'].map((role) =>
    waits(`the ${role} Role changes any file`, scoped(role, [file('docs/changes-from-live.md')]), ['docs/changes-from-live.md']),
  ),

  // A field on no list waits for every Role (Q45).
  waits('an unlisted field waits for the Developer', pageEdit('developer', 'seoTitle:', UNLISTED), [`${PAGE_FILE}: hubspotFormId`]),
  waits('an unlisted field waits for the Content Writer', pageEdit('content-writer', 'seoTitle:', UNLISTED), [`${PAGE_FILE}: hubspotFormId`]),

  // Frontmatter it can't read waits rather than guess.
  waits('frontmatter it cannot read waits', pageEdit('content-writer', 'title: Our Culture\nhero:', 'title: |\n  Our Culture\nhero:'), [
    `${PAGE_FILE} (its frontmatter could not be read: line 1: anchors, aliases, tags and block scalars are not supported)`,
  ]),

  // The ticket and its Role.
  waits('a ticket with no role: label waits', scoped(null, [file(BUTTON)]), ['#200 has no single role: label']),
  waits('a Role not in scopes.json waits', scoped('poet', [file(BUTTON)]), ['role:poet is not in site-agents/scopes.json']),
  waits(
    'a pull request with no ticket waits',
    { ...scoped('developer', [file(BUTTON)]), scope: { scopes: SCOPES, ticket: null, role: null, contents: {} } },
    ['no ticket: the body has no Ticket: #<n> line and the branch is not <n>-slug'],
  ),
  inScope("the Project Manager's own pull request skips Role scope (Q58)", { ...scoped(null, [file('src/lib/seo.ts')]), author: 'JagpalSinghKooner' }),
  {
    name: 'Role scope next to AI attribution is not approval-only',
    input: scoped('content-writer', [file(BUTTON)], {}, { commitMessages: ['Fix\n\nCo-Authored-By: Claude <noreply@anthropic.com>'] }),
    conclusion: 'failure',
    rules: ['role-scope', 'ai-attribution'],
    approvalOnly: false,
    outOfScope: [BUTTON],
  },
];
