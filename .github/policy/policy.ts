// The `Policy check` rules (#16, ADR-0009). Plain logic, no model call and no
// network: run.ts fetches the pull request through the API and hands it here,
// and tests/policy-check.spec.ts runs the fixtures in fixtures.ts through it.
//
// A pull request fails when:
//   - it touches a risky path without the Project Manager's approval on its
//     current head commit (a pull request the Project Manager opened passes);
//   - a commit message or its body carries AI attribution;
//   - it belongs to a Change Request and its body lacks the Requester's name
//     or their quoted words;
//   - it changes a file, or a field inside a content file, outside its
//     ticket's Role scope (#95, site-agents/scopes.json, scope.ts), unless
//     the Project Manager approved the head commit or opened it (Q58);
//   - production is red: a `production-red` issue is open, or one closed
//     before a production check passed on main's head (#218, hold.ts), and
//     the pull request isn't the Project Manager's own (#175, ADR-0010
//     decision 7). No approval clears it; production-hold.yml re-runs this
//     check when the hold lifts.
// A risky path and Role scope wait for an approval, and production-red waits
// for the issue to close, so a failure that is nothing but those is marked
// `approvalOnly` (nothing to fix), and #24 never wakes the Developer for it.
//
// #430 (ADR-0011): a green `Agent review` on the head commit, with every
// other check green, clears every approval-only wait except the Project
// Manager's list (PM_ONLY_PATHS, page deletion and renames). So design tokens,
// changed tests, GLOSSARY.md, docs/agents/**, .github/agents/** and Role
// scope wait for the review, not for the Project Manager. Production-red is
// never cleared by a review.
//
// #630 (ADR-0013 decision 1): a pull request whose ticket's Role is on
// PM_ONLY_ROLES (the Harness Developer) waits for the Project Manager
// whatever it changes, as a `risky-path` failure, so a review never clears it.

import { globRegExp, outOfScope, type ScopeInput } from './scope.ts';

export const PROJECT_MANAGER = 'JagpalSinghKooner';
/** The same label as engine.ts's PRODUCTION_RED; this folder is checked out alone, so it can't import it. */
export const PRODUCTION_RED = 'production-red';

export type FileStatus = 'added' | 'removed' | 'modified' | 'renamed' | 'copied' | 'changed' | 'unchanged';

export interface ChangedFile {
  filename: string;
  status: FileStatus;
  previous_filename?: string;
}

export interface Review {
  user: string;
  state: string; // APPROVED, CHANGES_REQUESTED, COMMENTED, DISMISSED, PENDING
  commit_id: string;
  submitted_at: string;
}

export interface PolicyInput {
  author: string;
  headSha: string;
  body: string;
  commitMessages: string[];
  files: ChangedFile[];
  reviews: Review[];
  /** The pull request's ticket has a parent issue labelled `change-request` (Q3). */
  isChangeRequest: boolean;
  /** src/styles/global.css on the base and head, when the pull request changes it. */
  globalCss?: { base: string; head: string };
  /** Role scope (#95). run.ts always sets it; the #16 fixtures leave it out to test the other rules alone. */
  scope?: ScopeInput;
  /** The `production-red` issue that holds production, if any (#175, hold.ts). */
  productionRed?: number | null;
  /** Set when that issue is closed but no production check has passed on main's head (this sha) yet (#218). */
  productionWaitsFor?: string | null;
  /**
   * #430: the head commit's `Agent review` (from chesamel-bot) passed and every
   * check in OTHER_CHECKS passed (reviewCleared() in run.ts's input). Left out, it is false.
   */
  agentReviewGreen?: boolean;
}

export interface Failure {
  rule: 'risky-path' | 'awaits-review' | 'role-scope' | 'ai-attribution' | 'requester' | 'production-red';
  message: string;
  files?: string[];
}

export interface PolicyResult {
  conclusion: 'success' | 'failure';
  failures: Failure[];
  /** Risky files touched, approved or not. */
  riskyFiles: string[];
  /** Files and fields outside the ticket's Role scope, approved or not (#95). */
  outOfScope: string[];
  approved: boolean;
  /** #430: a green `Agent review` cleared the waits outside the Project Manager's list. */
  reviewCleared: boolean;
  /** Every failure only waits (an approval, or production-red closing): nothing to fix. */
  approvalOnly: boolean;
}

// Q1 and decision 13: whole files and folders, whatever the change.
const RISKY_PATHS: string[] = [
  // URL or redirect changes
  'public/_redirects',
  'public/_headers',
  'urls/**',
  'astro.config.mjs',
  // Forms or HubSpot
  'src/data/forms.ts',
  'src/data/consent.ts',
  'src/components/organisms/Form.astro',
  'src/components/organisms/CookieBanner.astro',
  'src/components/molecules/FormField.astro',
  'src/components/lib/form.ts',
  'src/components/lib/form-styles.ts',
  // Core Design System tokens (global.css's @theme blocks are checked by line)
  'src/styles/theme.css',
  'src/data/theme.ts',
  'src/design-system/colours.ts',
  // The rules themselves
  'site-agents/**',
  'AGENTS.md',
  'GLOSSARY.md',
  'docs/adr/**',
  '.github/**',
  '.claude/**',
  'docs/agents/**',
];

// ADR-0010 decision 3 (#173): a new file here doesn't wait. Changing, renaming
// or deleting one still does, since it stays under a rule path above. Every
// pull-request-opening Role lists the same glob as addOnly in scopes.json.
export const NEW_FILE_PATHS: string[] = ['docs/agents/hiccups/*.md'];

const GLOBAL_CSS = 'src/styles/global.css';

// #430 Q3 (ADR-0011): what still waits for the Project Manager after a green
// `Agent review`. The gates, URLs and redirects, and forms and HubSpot, plus
// a deleted or renamed page or content file (riskyReason's own reasons).
export const PM_ONLY_PATHS: string[] = [
  // The gates
  '.github/workflows/**',
  '.github/policy/**',
  '.github/CODEOWNERS',
  'site-agents/**',
  '.claude/**',
  'AGENTS.md',
  'docs/adr/**',
  // URL or redirect changes
  'public/_redirects',
  'public/_headers',
  'urls/**',
  'astro.config.mjs',
  // Forms or HubSpot
  'src/data/forms.ts',
  'src/data/consent.ts',
  'src/components/organisms/Form.astro',
  'src/components/organisms/CookieBanner.astro',
  'src/components/molecules/FormField.astro',
  'src/components/lib/form.ts',
  'src/components/lib/form-styles.ts',
];

/**
 * #630 (ADR-0013 decision 1): Roles whose every pull request waits for the
 * Project Manager's approval, whatever it changes. A green `Agent review`
 * never clears it. Read from the ticket's one `role:` label (scope.role).
 */
export const PM_ONLY_ROLES: string[] = ['harness-developer'];
const PM_ONLY_ROLE_REASON = 'a Harness Developer pull request, ADR-0013';

/** #430: the checks that must pass on the head, beside `Agent review`, before it clears a wait. */
export const OTHER_CHECKS = ['Build and test', 'URL parity on Preview', 'Cloudflare Pages'] as const;
export const AGENT_REVIEW = 'Agent review';
/** The App that posts `Agent review` (#377); one from anyone else never clears a wait. */
export const BOT_APP = 'chesamel-bot';

export interface CheckRunState {
  name: string;
  conclusion: string | null;
  app?: { slug: string } | null;
  id: number;
}

/**
 * #430: true when the newest `Agent review` from chesamel-bot on the head
 * passed and the newest run of each of OTHER_CHECKS passed. `Behind main`,
 * `Blocked` and `Rebase` reviews never end `success`, so they never clear.
 */
export function reviewCleared(runs: CheckRunState[]): boolean {
  const newest = (name: string, from?: string) =>
    runs
      .filter((r) => r.name === name && (!from || r.app?.slug === from))
      .sort((a, b) => b.id - a.id)[0];
  if (newest(AGENT_REVIEW, BOT_APP)?.conclusion !== 'success') return false;
  return OTHER_CHECKS.every((name) => newest(name)?.conclusion === 'success');
}

// The same patterns .claude/hooks/no-ai-attribution.sh blocks.
const ATTRIBUTION = /generated with \[?claude code|co-authored-by:[\s]*claude/i;

function matches(path: string, pattern: string): boolean {
  return pattern.endsWith('/**') ? path.startsWith(pattern.slice(0, -2)) : path === pattern;
}

const isRiskyPath = (path: string) => RISKY_PATHS.some((p) => matches(path, p));
const isPmOnlyPath = (path: string) => PM_ONLY_PATHS.some((p) => matches(path, p));

/** #430: whether this risky file still waits for the Project Manager after a green `Agent review`. */
export function pmOnly(file: ChangedFile): boolean {
  const paths = [file.filename, file.previous_filename].filter((p): p is string => !!p);
  if (paths.some(isPmOnlyPath)) return true;
  if (file.status === 'removed' && underPages(file.filename)) return true;
  if (file.status === 'renamed' && paths.some(underPages)) return true;
  return false;
}
const underPages = (path: string) => path.startsWith('src/pages/') || path.startsWith('src/content/');

/** Why this one file waits for the Project Manager, or null if it doesn't. */
export function riskyReason(file: ChangedFile, globalCss?: PolicyInput['globalCss']): string | null {
  const paths = [file.filename, file.previous_filename].filter((p): p is string => !!p);
  if (file.status === 'added' && NEW_FILE_PATHS.some((p) => globRegExp(p, '/').test(file.filename))) return null;
  if (paths.some(isRiskyPath)) return 'a rule or risky path';
  if (file.status === 'removed' && underPages(file.filename)) return 'a deleted page or content file';
  if (file.status === 'renamed' && paths.some(underPages)) return 'a renamed page or content file';
  // Decision 29: a new test file is fine; changing or deleting one waits.
  if (paths.some((p) => p.startsWith('tests/')) && file.status !== 'added') return 'a changed or deleted test';
  if (paths.includes(GLOBAL_CSS)) {
    if (file.status !== 'modified' && file.status !== 'changed') return 'global.css moved or deleted';
    if (!globalCss) return 'global.css could not be compared';
    const why = themeChange(globalCss.base, globalCss.head);
    if (why) return why;
  }
  return null;
}

interface ThemeBlock {
  header: string;
  lines: string[];
}

/** Each `@theme …{ }` block's header and inner lines, in order. */
export function themeBlocks(css: string): ThemeBlock[] {
  const blocks: ThemeBlock[] = [];
  let current: ThemeBlock | null = null;
  let depth = 0;
  for (const line of css.split('\n')) {
    if (!current) {
      const m = line.match(/^\s*(@theme\b[^{]*)\{/);
      if (m) {
        current = { header: m[1].trim(), lines: [] };
        depth = 1;
        const rest = line.slice(line.indexOf('{') + 1);
        depth += count(rest, '{') - count(rest, '}');
        if (depth <= 0) {
          blocks.push(current);
          current = null;
        }
      }
      continue;
    }
    depth += count(line, '{') - count(line, '}');
    if (depth <= 0) {
      blocks.push(current);
      current = null;
    } else {
      current.lines.push(line);
    }
  }
  if (current) blocks.push(current);
  return blocks;
}

const count = (s: string, c: string) => s.split(c).length - 1;
const declared = (lines: string[]) =>
  lines.map((l) => l.match(/^\s*(--[\w-]+)\s*:/)?.[1]).filter((n): n is string => !!n);

/**
 * Null if global.css's @theme blocks are unchanged, apart from new tokens added
 * at the end of the `@theme static` block (Q1). A new token that redeclares an
 * existing one changes it, so that waits too.
 */
export function themeChange(base: string, head: string): string | null {
  const before = themeBlocks(base);
  const after = themeBlocks(head);
  if (before.length !== after.length) return 'an @theme block added or removed in global.css';
  const existing = new Set(before.flatMap((b) => declared(b.lines)));
  for (let i = 0; i < before.length; i++) {
    const b = before[i];
    const a = after[i];
    if (a.header !== b.header) return `the ${b.header} block in global.css changed`;
    const sameStart = b.lines.every((line, j) => a.lines[j] === line);
    if (!sameStart) return `a line inside ${b.header} in global.css changed or removed`;
    if (a.lines.length === b.lines.length) continue;
    if (!/^@theme\s+static\b/.test(b.header)) return `a line added inside ${b.header} in global.css`;
    const redeclared = declared(a.lines.slice(b.lines.length)).filter((n) => existing.has(n));
    if (redeclared.length) return `an existing token redeclared in global.css (${redeclared.join(', ')})`;
  }
  return null;
}

/** The Project Manager's latest decisive review approves the head commit (Q2). */
export function approvedOnHead(reviews: Review[], headSha: string): boolean {
  const decisive = reviews
    .filter((r) => r.user === PROJECT_MANAGER && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state))
    .sort((x, y) => x.submitted_at.localeCompare(y.submitted_at));
  const last = decisive.at(-1);
  return !!last && last.state === 'APPROVED' && last.commit_id === headSha;
}

/** Q6: a `Requester: <name>` line and at least one non-empty `> …` quote line. */
export function requesterMissing(body: string): string[] {
  const missing: string[] = [];
  if (!/^[ \t]*(\*\*)?Requester:(\*\*)?[ \t]*\S/m.test(body)) missing.push('a `Requester: <name>` line');
  if (!/^[ \t]*>[ \t]*\S/m.test(body)) missing.push("the Requester's original words, quoted (`> …`)");
  return missing;
}

export function evaluate(input: PolicyInput): PolicyResult {
  const failures: Failure[] = [];

  const risky = input.files
    .map((f) => ({ file: f.filename, why: riskyReason(f, input.globalCss), pm: pmOnly(f) }))
    .filter((r): r is { file: string; why: string; pm: boolean } => r.why !== null);
  const riskyFiles = risky.map((r) => r.file);
  // Q4: the Project Manager's own pull requests pass a risky path.
  const approved = input.author === PROJECT_MANAGER || approvedOnHead(input.reviews, input.headSha);
  // #430: a green `Agent review` clears everything but the Project Manager's list.
  const cleared = !approved && !!input.agentReviewGreen;
  const named = (rs: typeof risky) => rs.map((r) => `${r.file} (${r.why})`);
  const forPm = risky.filter((r) => r.pm);
  const forReview = risky.filter((r) => !r.pm);
  // #630: a Harness Developer pull request waits for the Project Manager whatever it changes.
  const pmRole = !!input.scope?.role && PM_ONLY_ROLES.includes(input.scope.role) && input.author !== PROJECT_MANAGER;
  if ((forPm.length || pmRole) && !approved) {
    const listed = new Set(forPm.map((r) => r.file));
    const rest = pmRole ? input.files.filter((f) => !listed.has(f.filename)).map((f) => `${f.filename} (${PM_ONLY_ROLE_REASON})`) : [];
    failures.push({
      rule: 'risky-path',
      message: pmRole
        ? "Belongs to a `role:harness-developer` ticket, so it waits for the Project Manager's approval on the current head commit, whatever it changes (ADR-0013 decision 1). A green `Agent review` doesn't clear it."
        : "Touches a path on the Project Manager's list (a gate, a deleted or renamed page, URLs and redirects, or forms and HubSpot) and waits for their approval on the current head commit. A green `Agent review` doesn't clear it.",
      files: [...named(forPm), ...rest],
    });
  }
  if (forReview.length && !approved && !cleared) {
    failures.push({
      rule: 'awaits-review',
      message:
        "Touches a rule path or design token outside the Project Manager's list, so it waits for a green `Agent review` on the current head commit, with every other check green (#430), or the Project Manager's approval.",
      files: named(forReview),
    });
  }

  // #95: a change outside the ticket's Role waits like a risky path. The
  // Project Manager's own pull requests skip it (Q58). #430: a green
  // `Agent review` clears it.
  const scoped = input.scope && input.author !== PROJECT_MANAGER ? outOfScope(input.files, input.scope) : [];
  if (scoped.length && !approved && !cleared) {
    const role = input.scope?.role ? `\`role:${input.scope.role}\`` : 'its Role';
    failures.push({
      rule: 'role-scope',
      message: `Changes something outside ${role}'s scope (site-agents/scopes.json), so it waits for a green \`Agent review\` on the current head commit, with every other check green (#430), or the Project Manager's approval.`,
      files: scoped,
    });
  }

  const tagged = [
    ...input.commitMessages.filter((m) => ATTRIBUTION.test(m)).map((m) => `commit: ${m.split('\n')[0]}`),
    ...(ATTRIBUTION.test(input.body) ? ['the pull request body'] : []),
  ];
  if (tagged.length) {
    failures.push({ rule: 'ai-attribution', message: 'Carries AI attribution, which this project never adds.', files: tagged });
  }

  if (input.isChangeRequest) {
    const missing = requesterMissing(input.body);
    if (missing.length) {
      failures.push({ rule: 'requester', message: `A Change Request's pull request body is missing ${missing.join(' and ')}.` });
    }
  }

  // #175: held while production is red, so a green pull request doesn't
  // auto-merge onto a broken site. #218: also after the issue closes, until
  // a production check passes on main's head. The Project Manager's own pass, so their
  // fix can merge.
  if (input.productionRed && input.author !== PROJECT_MANAGER) {
    failures.push({
      rule: 'production-red',
      message: input.productionWaitsFor
        ? `Production-red #${input.productionRed} is closed, but no production check has passed on main's head (${input.productionWaitsFor.slice(0, 7)}) yet, so every pull request but the Project Manager's own is held until one does. Nothing here needs fixing; a passing check re-runs this check.`
        : `Production is red (#${input.productionRed}), so every pull request but the Project Manager's own is held until that issue is closed and a production check passes on main's head. Nothing here needs fixing; this check re-runs when the hold lifts.`,
    });
  }

  return {
    conclusion: failures.length ? 'failure' : 'success',
    failures,
    riskyFiles,
    outOfScope: scoped,
    approved,
    reviewCleared: cleared && (forReview.length > 0 || scoped.length > 0),
    approvalOnly: failures.length > 0 && failures.every((f) => WAITING.includes(f.rule)),
  };
}

const WAITING: Failure['rule'][] = ['risky-path', 'awaits-review', 'role-scope', 'production-red'];

/** Marks a failure that only waits (an approval, or production-red closing), never a fix round; #24 reads it. */
export const APPROVAL_ONLY_MARKER = '<!-- policy-check: approval-only -->';
/**
 * #371: marks a check that couldn't run (GitHub still answering 5xx after
 * the retries, or any other error). The review gate re-runs its Policy run
 * once, as it does a red first CI attempt, instead of counting it red.
 */
export const COULD_NOT_RUN_MARKER = '<!-- policy-check: could-not-run -->';
/** The could-not-run check's summary: the marker, then the error. */
export const couldNotRunSummary = (error: string) => `${COULD_NOT_RUN_MARKER}\n${error}`;
/**
 * #430: also in the summary when every wait is one a green `Agent review`
 * clears, so a reader can tell it from a wait on the Project Manager.
 */
export const AWAITS_REVIEW_MARKER = '<!-- policy-check: awaits-review -->';
/** Marks the one risky-path comment, so it is posted once per pull request. */
export const COMMENT_MARKER = '<!-- policy-check: risky-path -->';

export function report(result: PolicyResult): { title: string; summary: string } {
  if (result.conclusion === 'success') {
    const waived = [
      ...(result.riskyFiles.length ? [`Risky files:\n${result.riskyFiles.map((f) => `- \`${f}\``).join('\n')}`] : []),
      ...(result.outOfScope.length ? [`Outside the Role's scope:\n${result.outOfScope.map((f) => `- \`${f}\``).join('\n')}`] : []),
    ];
    const title = !waived.length
      ? 'Passed'
      : result.approved
        ? 'Passed: approved by, or opened by, the Project Manager'
        : 'Passed: cleared by a green Agent review (#430)';
    return { title, summary: waived.length ? waived.join('\n\n') : 'No rule failed.' };
  }
  const held = result.failures.some((f) => f.rule === 'production-red');
  const forPm = result.failures.some((f) => f.rule === 'risky-path');
  const title = !result.approvalOnly
    ? `Failed: ${result.failures.map((f) => f.rule).join(', ')}`
    : held
      ? 'Held while production is red (approval only)'
      : forPm
        ? "Waiting for the Project Manager's approval (approval only)"
        : 'Waiting for a green Agent review (approval only)';
  const parts = result.failures.map((f) => {
    const list = f.files?.length ? '\n' + f.files.map((x) => `- \`${x}\``).join('\n') : '';
    return `**${f.rule}:** ${f.message}${list}`;
  });
  if (result.approvalOnly) {
    const why = held
      ? 'This pull request only waits, for production to be fixed'
      : forPm
        ? 'The only failure is the missing approval'
        : 'This pull request only waits for a green `Agent review` on its head, with every other check green';
    const marker = !held && !forPm ? `${APPROVAL_ONLY_MARKER}\n${AWAITS_REVIEW_MARKER}` : APPROVAL_ONLY_MARKER;
    parts.unshift(`${marker}\n${why}: not a fix round.`);
  }
  return { title, summary: parts.join('\n\n') };
}
