// Fixture pull requests for the `Policy check` (#16), one per rule and case.
// tests/policy-check.spec.ts runs each through evaluate() in `Build and test`.

import type { ChangedFile, PolicyInput, Review } from './policy.ts';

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
];

export const FIXTURES: Fixture[] = [
  ...RISKY.map(([what, f]): Fixture => ({
    name: `${what} without approval waits for the Project Manager`,
    input: pr({ files: [file('src/content/insights/a.md'), f] }),
    conclusion: 'failure',
    rules: ['risky-path'],
    approvalOnly: true,
  })),
  ...RISKY.map(([what, f]): Fixture => ({
    name: `${what} passes once the Project Manager approves the head commit`,
    input: pr({ files: [f], reviews: [review('APPROVED')] }),
    conclusion: 'success',
  })),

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
    rules: ['risky-path'],
    approvalOnly: true,
  },
  {
    name: 'a removed token in @theme static waits',
    input: pr(css(GLOBAL_CSS_BASE.replace('  --container-7xl: 83rem;\n', ''))),
    conclusion: 'failure',
    rules: ['risky-path'],
  },
  {
    name: 'a token inserted mid-block in @theme static waits',
    input: pr(css(GLOBAL_CSS_BASE.replace('  --container-7xl: 83rem;\n', '  --container-7xl: 83rem;\n  --new: 1;\n'))),
    conclusion: 'failure',
    rules: ['risky-path'],
  },
  {
    name: 'a token added to @theme inline waits',
    input: pr(css(GLOBAL_CSS_BASE.replace('* 0.6);\n', '* 0.6);\n  --radius-md: 1px;\n'))),
    conclusion: 'failure',
    rules: ['risky-path'],
  },
  {
    name: 'a token appended to @theme static that redeclares an existing one waits',
    input: pr(css(GLOBAL_CSS_BASE.replace('min(57.5rem, 63.89vw);\n', 'min(57.5rem, 63.89vw);\n  --container-7xl: 10rem;\n'))),
    conclusion: 'failure',
    rules: ['risky-path'],
  },
  {
    name: 'a new @theme block waits',
    input: pr(css(GLOBAL_CSS_BASE + '\n@theme {\n  --x: 1;\n}\n')),
    conclusion: 'failure',
    rules: ['risky-path'],
  },
  {
    name: 'a deleted global.css waits',
    input: pr({ files: [file('src/styles/global.css', 'removed')] }),
    conclusion: 'failure',
    rules: ['risky-path'],
  },
];
