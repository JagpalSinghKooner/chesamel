// The `Policy check` rules (#16, ADR-0009). Plain logic, no model call and no
// network: run.ts fetches the pull request through the API and hands it here,
// and tests/policy-check.spec.ts runs the fixtures in fixtures.ts through it.
//
// A pull request fails when:
//   - it touches a risky path without the Project Manager's approval on its
//     current head commit (a pull request the Project Manager opened passes);
//   - a commit message or its body carries AI attribution;
//   - it belongs to a Change Request, or to a Slack request (#935, the same
//     rule), and its body lacks the Requester's name or their quoted words;
//   - it changes a file, or a field inside a content file, outside its
//     ticket's Role scope (#95, site-agents/scopes.json, scope.ts), unless
//     the Project Manager approved the head commit or opened it (Q58);
//   - production is red: a `production-red` issue is open, or one closed
//     before a production check passed on main's head (#218, hold.ts), and
//     the pull request isn't the Project Manager's own (#175, ADR-0010
//     decision 7). No approval clears it; production-hold.yml re-runs this
//     check when the hold lifts.
//   - the team is paused: an open issue carries `paused` (#1165, ADR-0019
//     decision 9, pause.ts), and the pull request isn't the Project
//     Manager's own. No approval clears it; pause.yml re-runs this check.
// A risky path and Role scope wait for an approval, and production-red waits
// for the issue to close, so a failure that is nothing but those is marked
// `approvalOnly` (nothing to fix), and #24 never wakes the Developer for it.
//
// #430 (ADR-0011): a green `Agent review` on the head commit, with every
// other check green, clears every approval-only wait except the Project
// Manager's list (PM_ONLY_PATHS, page deletion and renames). So design tokens,
// changed tests, GLOSSARY.md, docs/agents/** and Role scope wait for the
// review, not for the Project Manager (.github/agents/** moved onto their
// list with #1160). Production-red is
// never cleared by a review.
//
// #658 (ADR-0014, amending ADR-0013 decision 1): a Harness Developer pull
// request is judged by its files like any other: #630's PM_ONLY_ROLES is
// gone, so a green `Agent review` clears it except the guardrails
// (PM_ONLY_PATHS), which wait for the Project Manager.
//
// #1175 (ADR-0019, finding M6 on #1134): "the Project Manager's own" above
// means wholly theirs: they opened it, every commit since the base was
// authored by them and every push to its branch was theirs (own.ts,
// pmOwns() below). One they opened with a chesamel-bot commit, or a push by
// anyone else, is judged like any other. AI attribution applies to all.
//
// #1048 (ADR-0018 decision 5): a Lesson pull request whose every Lesson has
// the Project Manager's answer in #web-pm, with only Lessons and Diary entries
// changed, counts as approved by them (lessons.ts, `lessons` below).

import { globRegExp, outOfScope, type ScopeInput } from './scope.ts';
import type { LessonsAnswered } from './lessons.ts';
import { ownsAll, type Ownership } from './own.ts';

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
  /**
   * The pull request's ticket has a parent issue labelled `change-request`
   * (Q3), or belongs to a Slack request (#935: run.ts sets it from `slack`
   * through heldToRequester(), so the Requester line and quote rule holds both).
   */
  isChangeRequest: boolean;
  /** src/styles/global.css on the base and head, when the pull request changes it. */
  globalCss?: { base: string; head: string };
  /** Role scope (#95). run.ts always sets it; the #16 fixtures leave it out to test the other rules alone. */
  scope?: ScopeInput;
  /** The `production-red` issue that holds production, if any (#175, hold.ts). */
  productionRed?: number | null;
  /** Set when that issue is closed but no production check has passed on main's head (this sha) yet (#218). */
  productionWaitsFor?: string | null;
  /** #1165 (ADR-0019 decision 9): the open `paused` issue that freezes merges, if any (pause.ts). */
  paused?: number | null;
  /**
   * #430: the head commit's `Agent review` (from chesamel-bot) passed and every
   * check in OTHER_CHECKS passed (reviewCleared() in run.ts's input). Left out, it is false.
   */
  agentReviewGreen?: boolean;
  /**
   * #950 (ADR-0016 decision 15, Q1 on #19): the pull request's ticket belongs
   * to Slack request `request`, so it waits for "Approved in Slack" on its
   * head (slack-approved.ts); `approvedBy` is the first name on that record,
   * or null. Left out (or null), the pull request isn't a Slack request's.
   */
  slack?: {
    request: number;
    approvedBy: string | null;
    /**
     * #951 (Q2 on #19): set when the pull request also waits for the Project
     * Manager's Approve press in Slack (a `design`, `layout` or `seo` change,
     * a strict request, or a ticket whose kind isn't recorded; pmWait() in
     * slack-approved.ts). `kinds` names what makes it wait; `approvedBy` is
     * the first name on the Project Manager's record for the head, or null.
     * Left out, the Requester's Approve alone clears it (`content`, `repair`).
     */
    pm?: { approvedBy: string | null; kinds: string[] } | null;
  } | null;
  /**
   * #962 (ADR-0016 decision 30): the pull request's ticket is a sub-issue of
   * Slack request `request` (any issue labelled `slack-request`), and
   * `problem` says why that request is outside the chain (slack-chain.ts
   * chainProblem()), or null when it was confirmed with That's everything,
   * start. Left out (or null), the pull request isn't a Slack request's.
   */
  slackChain?: { request: number; problem: string | null } | null;
  /**
   * #865 (ADR-0016 decision 15): the first name on the Project Manager's own
   * Approve press in Slack for the head (`slack-approved-pm`, from #web-pm or a
   * Slack request's Preview; pmApprovedBy() in slack-approved.ts), or null.
   * #1046 (ADR-0018 decision 3): like their GitHub approval on the head, it
   * clears every approval wait, their list (PM_ONLY_PATHS) included. Left out, it is null.
   */
  slackPmApproved?: string | null;
  /**
   * #970 (ADR-0016 decision 34): the pull request's ticket undoes merged pull
   * request `pr` (its first line's `slack-undo` marker, slack-undo.ts), so it
   * waits for the Project Manager's own Approve press in Slack on its head;
   * `approvedBy` is the first name on that record (pmApprovedBy()), or null.
   * Left out (or null), it is no undo.
   */
  slackUndo?: { pr: number; approvedBy: string | null } | null;
  /**
   * #1048 (ADR-0018 decision 5): on a Lesson pull request, whether every
   * Lesson has the Project Manager's answer in #web-pm with only Lessons and
   * Diary entries changed (lessons.ts lessonsAnswered()). `answered` counts as
   * their approval, their list included; otherwise `why` is added to the wait.
   * Left out (or null), it is no Lesson pull request.
   */
  lessons?: LessonsAnswered | null;
  /**
   * #1175 (finding M6 on #1134): who wrote and pushed a pull request the
   * Project Manager opened (own.ts readOwnership()). Only a wholly-own one
   * skips the waits (pmOwns()). run.ts always sets it for their pull
   * requests; the fixtures leave it out to test the other rules alone, as
   * they do `scope`, and then the author alone decides, as before #1175.
   */
  ownership?: Ownership | null;
}

export interface Failure {
  rule: 'risky-path' | 'awaits-review' | 'role-scope' | 'ai-attribution' | 'requester' | 'production-red' | 'paused' | 'slack-approval' | 'slack-pm-approval' | 'slack-chain';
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
  /** #865: the Project Manager's Approve in Slack cleared the waits outside their list (no green review did). */
  slackCleared?: boolean;
  /** #1048: every Lesson had the Project Manager's answer in #web-pm, which counted as their approval. */
  lessonsCleared?: boolean;
  /** Every failure only waits (an approval, or production-red closing): nothing to fix. */
  approvalOnly: boolean;
  /** #950: who approved the head in Slack, on a Slack request's pull request; null otherwise. */
  slackApprovedBy?: string | null;
  /** #951: who pressed Approve in Slack as the Project Manager, when the pull request needs it; null otherwise. */
  slackPmApprovedBy?: string | null;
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
  // The Slack relay, the front door (#863, ADR-0016 decision 4)
  'worker/**',
  // Code that runs with secrets outside .github/ (.github/agents/** and
  // .github/actions/** are under .github/** above), and the dependency files
  // it installs from (#1160, ADR-0019 decision 5)
  'scripts/**',
  'package.json',
  'package-lock.json',
  '.node-version',
];

// ADR-0010 decision 3 (#173): a new file here doesn't wait. Changing, renaming
// or deleting one still does, since it stays under a rule path above. Every
// pull-request-opening Role lists the same glob as addOnly in scopes.json.
export const NEW_FILE_PATHS: string[] = ['docs/agents/hiccups/*.md'];

const GLOBAL_CSS = 'src/styles/global.css';

// #430 Q3 (ADR-0011): what still waits for the Project Manager after a green
// `Agent review`. The gates, the Slack relay (worker/**, #863), code that runs
// with secrets and the dependency files (#1160), URLs and redirects, and forms
// and HubSpot, plus a deleted or renamed page or content file (riskyReason's
// own reasons). Every entry is on RISKY_PATHS too, or it would never wait.
export const PM_ONLY_PATHS: string[] = [
  // The gates
  '.github/workflows/**',
  '.github/policy/**',
  '.github/CODEOWNERS',
  'site-agents/**',
  '.claude/**',
  'AGENTS.md',
  'docs/adr/**',
  // The Slack relay, the front door (#863, ADR-0016 decision 4)
  'worker/**',
  // Code that runs with secrets: privileged jobs run it with the App tokens,
  // the maintainer key, the Slack token and the Cloudflare token, and
  // scripts/bot-token.mjs runs on the Mac. And the dependency files it
  // installs from (#1160, ADR-0019 decision 5).
  '.github/agents/**',
  '.github/actions/**',
  'scripts/**',
  'package.json',
  'package-lock.json',
  '.node-version',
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

/**
 * #935 (the Project Manager, Q4): a Slack request's pull requests are held to
 * the Requester line and quote rule, as a `change-request`'s are. The line
 * names the first name only; after a handover or a combine, the original
 * Requester plus "handed to <first name>" (Q45), which the rule accepts as it
 * accepts any name.
 */
export const heldToRequester = (changeRequestParent: boolean, slack: PolicyInput['slack']): boolean => changeRequestParent || !!slack;

/**
 * #1175: the pull request is the Project Manager's own, so it skips the
 * waits: they opened it and, when its ownership was read, every commit and
 * every push is theirs. A null ownership (run.ts read it and found nothing
 * it could trust) is not theirs.
 */
export function pmOwns(input: Pick<PolicyInput, 'author' | 'ownership'>): boolean {
  if (input.author !== PROJECT_MANAGER) return false;
  if (input.ownership === undefined) return true;
  return !!input.ownership && ownsAll(input.ownership);
}

export function evaluate(input: PolicyInput): PolicyResult {
  const failures: Failure[] = [];
  const own = pmOwns(input);

  const risky = input.files
    .map((f) => ({ file: f.filename, why: riskyReason(f, input.globalCss), pm: pmOnly(f) }))
    .filter((r): r is { file: string; why: string; pm: boolean } => r.why !== null);
  const riskyFiles = risky.map((r) => r.file);
  // Q4: the Project Manager's own pull requests pass a risky path (#1175: wholly their own).
  const approvedByPm = own || approvedOnHead(input.reviews, input.headSha);
  // #1048 (ADR-0018 decision 5, ADR-0016 decision 15's exception): a Lesson
  // pull request whose every Lesson has their answer in #web-pm, with only
  // Lessons and Diary entries changed, counts as approved by them.
  const lessonsCleared = !approvedByPm && input.lessons?.answered === true;
  const approved = approvedByPm || lessonsCleared;
  // #1046 (ADR-0018 decision 3, amending ADR-0016 decision 15): the Project
  // Manager's own Approve in Slack on this head counts as their approval, their list included.
  const pressed = !approved && !!input.slackPmApproved;
  // #430: a green `Agent review` clears everything but the Project Manager's list.
  const byReview = !approved && !!input.agentReviewGreen;
  // #865 (decision 15): so does the Project Manager's own Approve in Slack on this head.
  const bySlack = !byReview && pressed;
  const cleared = byReview || bySlack;
  const named = (rs: typeof risky) => rs.map((r) => `${r.file} (${r.why})`);
  const forPm = risky.filter((r) => r.pm);
  const forReview = risky.filter((r) => !r.pm);
  if (forPm.length && !approved && !pressed) {
    failures.push({
      rule: 'risky-path',
      message:
        "Touches a path on the Project Manager's list (a gate, code that runs with secrets, a dependency file, a deleted or renamed page, URLs and redirects, or forms and HubSpot) and waits for their Approve on its item in #web-pm, or their approving review, on the current head commit (ADR-0018). A green `Agent review` doesn't clear it." +
        (input.lessons && !input.lessons.answered
          ? ` A Lesson pull request also merges by itself once every Lesson has their answer in #web-pm, with only Lessons and Diary entries changed (ADR-0018 decision 5, #1048); this one waits because ${input.lessons.why}.`
          : ''),
      files: named(forPm),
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
  const scoped = input.scope && !own ? outOfScope(input.files, input.scope) : [];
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
      const whose = input.slack
        ? `Slack request #${input.slack.request}'s pull request body is missing ${missing.join(' and ')}: copy the \`Requester:\` line and the quoted words from its ticket (#935).`
        : `A Change Request's pull request body is missing ${missing.join(' and ')}.`;
      failures.push({ rule: 'requester', message: whose });
    }
  }

  // #175: held while production is red, so a green pull request doesn't
  // auto-merge onto a broken site. #218: also after the issue closes, until
  // a production check passes on main's head. The Project Manager's own pass, so their
  // fix can merge.
  if (input.productionRed && !own) {
    failures.push({
      rule: 'production-red',
      message: input.productionWaitsFor
        ? `Production-red #${input.productionRed} is closed, but no production check has passed on main's head (${input.productionWaitsFor.slice(0, 7)}) yet, so every pull request but the Project Manager's own is held until one does. Nothing here needs fixing; a passing check re-runs this check.`
        : `Production is red (#${input.productionRed}), so every pull request but the Project Manager's own is held until that issue is closed and a production check passes on main's head. Nothing here needs fixing; this check re-runs when the hold lifts.`,
    });
  }

  // #1165 (ADR-0019 decision 9): pause is a freeze. While an open issue
  // carries `paused`, nothing merges but the Project Manager's own pull
  // requests; fix rounds and rebases still run. No approval or review clears
  // it: the Project Manager's resume does, and pause.yml re-runs this check then.
  if (input.paused && !own) {
    failures.push({
      rule: 'paused',
      message: `The team is paused by #${input.paused}, so every pull request but the Project Manager's own is held until they resume (ADR-0019 decision 9). Nothing here needs fixing; this check re-runs at resume.`,
    });
  }

  // #950 (ADR-0016 decision 15, Q1 on #19): every pull request of a Slack
  // request waits for its Requester's Approve in Slack on the head commit.
  // Neither a green `Agent review` nor the Project Manager's GitHub approval
  // clears it: only chesamel-bot's "Approved in Slack" record for this head.
  if (input.slack && !input.slack.approvedBy) {
    failures.push({
      rule: 'slack-approval',
      message: `Belongs to Slack request #${input.slack.request}, so it waits for "Approved in Slack" on the current head commit (${input.headSha.slice(0, 7)}): the Requester's Approve on its Preview in the request's thread (ADR-0016 decision 15, #950). Nothing here needs fixing; the Approve press runs this check again, and a later push needs a fresh Approve.`,
    });
  }
  // #951 (Q2 on #19): design, layout and SEO, or a strict request, also wait
  // for the Project Manager's own Approve press in Slack on the head. Their
  // GitHub approval doesn't stand in for it, nor does a green `Agent review`;
  // the same press also clears the Project Manager's list (above, #1046).
  if (input.slack?.pm && !input.slack.pm.approvedBy) {
    const what = input.slack.pm.kinds.length ? `changes ${input.slack.pm.kinds.join(', ')}` : "has no change kind recorded on its ticket, so the stricter rule applies (ADR-0016 decision 8)";
    failures.push({
      rule: 'slack-pm-approval',
      message: `Belongs to Slack request #${input.slack.request} and ${what}, so it also waits for the Project Manager's own Approve press on its Preview in Slack, on the current head commit (${input.headSha.slice(0, 7)}) (Q2 on #19, #951). Nothing here needs fixing; the press runs this check again, and a later push needs a fresh Approve.`,
    });
  }

  // #970 (ADR-0016 decision 34, Pre-settled on #970): an undo of a live change
  // waits for the Project Manager's own Approve press in #web-pm on the head
  // (the #951 record). Neither a green `Agent review` nor their GitHub approval
  // stands in for it; the same press also clears their list (above, #1046).
  if (input.slackUndo && !input.slackUndo.approvedBy && !own) {
    failures.push({
      rule: 'slack-pm-approval',
      message: `Undoes pull request #${input.slackUndo.pr}, so it waits for the Project Manager's own Approve press on its item in #web-pm, on the current head commit (${input.headSha.slice(0, 7)}) (ADR-0016 decision 34, #970). Nothing here needs fixing; the press runs this check again, and a later push needs a fresh Approve.`,
    });
  }

  // #962 (ADR-0016 decision 30, Q21): nothing outside the chain. A Slack
  // request's pull request merges only once the request was grilled and
  // confirmed with That's everything, start; otherwise it waits for the
  // Project Manager (run.ts comments once, @mentioning them). No approval
  // or review clears it: confirming the request does. Their own pull request passes.
  if (input.slackChain?.problem && !own) {
    failures.push({
      rule: 'slack-chain',
      message: `Belongs to Slack request #${input.slackChain.request}, and ${input.slackChain.problem}, so it is outside the Slack chain: it merges only once the request was grilled in its thread and confirmed with That's everything, start (ADR-0016 decision 30, #962). Nothing here needs fixing; it waits for the Project Manager, and this check runs again on the next push or approval.`,
    });
  }

  return {
    conclusion: failures.length ? 'failure' : 'success',
    failures,
    riskyFiles,
    outOfScope: scoped,
    approved,
    ...(lessonsCleared ? { lessonsCleared: true } : {}),
    reviewCleared: byReview && (forReview.length > 0 || scoped.length > 0),
    ...(pressed && (forPm.length > 0 || (bySlack && (forReview.length > 0 || scoped.length > 0))) ? { slackCleared: true } : {}),
    approvalOnly: failures.length > 0 && failures.every((f) => WAITING.includes(f.rule)),
    ...(input.slack ? { slackApprovedBy: input.slack.approvedBy } : {}),
    ...(input.slack?.pm ? { slackPmApprovedBy: input.slack.pm.approvedBy } : {}),
    // #970: an undo names the Project Manager's press too.
    ...(input.slackUndo?.approvedBy ? { slackPmApprovedBy: input.slackUndo.approvedBy } : {}),
  };
}

const WAITING: Failure['rule'][] = ['risky-path', 'awaits-review', 'role-scope', 'production-red', 'paused', 'slack-approval', 'slack-pm-approval', 'slack-chain'];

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
/**
 * #950: also in the summary when the pull request waits for the Requester's
 * Approve in Slack and nothing waits for the Project Manager or production,
 * so the status issue lists it as waiting for Slack, never under Needs you.
 */
export const AWAITS_SLACK_MARKER = '<!-- policy-check: awaits-slack -->';

export function report(result: PolicyResult): { title: string; summary: string } {
  // #950: a passing Slack request's pull request names who approved its head.
  const slackLine = [
    ...(result.slackApprovedBy ? [`Approved in Slack by ${result.slackApprovedBy} on this head commit (#950).`] : []),
    // #951: and, where it needs one, the Project Manager's own press.
    ...(result.slackPmApprovedBy ? [`Approved in Slack by ${result.slackPmApprovedBy} as the Project Manager on this head commit (#951).`] : []),
  ];
  if (result.conclusion === 'success') {
    const waived = [
      ...(result.riskyFiles.length ? [`Risky files:\n${result.riskyFiles.map((f) => `- \`${f}\``).join('\n')}`] : []),
      ...(result.outOfScope.length ? [`Outside the Role's scope:\n${result.outOfScope.map((f) => `- \`${f}\``).join('\n')}`] : []),
    ];
    const title = !waived.length
      ? 'Passed'
      : result.lessonsCleared
        ? "Passed: every Lesson has the Project Manager's answer in #web-pm (#1048)"
      : result.approved
        ? 'Passed: approved by, or opened by, the Project Manager'
        : result.slackCleared
          ? "Passed: cleared by the Project Manager's Approve in Slack (#865)"
          : 'Passed: cleared by a green Agent review (#430)';
    return { title, summary: [...(waived.length ? waived : ['No rule failed.']), ...slackLine].join('\n\n') };
  }
  const red = result.failures.some((f) => f.rule === 'production-red');
  // #1165: paused, a freeze like production-red.
  const paused = result.failures.some((f) => f.rule === 'paused');
  const held = red || paused;
  // #962: outside the Slack chain, for the Project Manager.
  const outside = result.failures.some((f) => f.rule === 'slack-chain');
  const forPm = result.failures.some((f) => f.rule === 'risky-path');
  const forRequester = result.failures.some((f) => f.rule === 'slack-approval');
  // #951: the Project Manager's own Approve press in Slack.
  const forSlackPm = result.failures.some((f) => f.rule === 'slack-pm-approval');
  const forSlack = forRequester || forSlackPm;
  const forReview = result.failures.some((f) => f.rule === 'awaits-review' || f.rule === 'role-scope');
  const title = !result.approvalOnly
    ? `Failed: ${result.failures.map((f) => f.rule).join(', ')}`
    : red
      ? 'Held while production is red (approval only)'
      : paused
        ? 'Held while the team is paused (approval only)'
      : outside
        ? 'Held: outside the Slack chain, for the Project Manager (approval only)'
      : forPm
        ? "Waiting for the Project Manager's approval (approval only)"
        : forRequester
          ? 'Waiting for Approve in Slack (approval only)'
          : forSlackPm
            ? "Waiting for the Project Manager's Approve in Slack (approval only)"
            : 'Waiting for a green Agent review (approval only)';
  const slackWho = [...(forRequester ? ["the Requester's Approve"] : []), ...(forSlackPm ? ["the Project Manager's Approve"] : [])].join(' and ');
  const parts = result.failures.map((f) => {
    const list = f.files?.length ? '\n' + f.files.map((x) => `- \`${x}\``).join('\n') : '';
    return `**${f.rule}:** ${f.message}${list}`;
  });
  if (result.approvalOnly) {
    const why = red
      ? 'This pull request only waits, for production to be fixed'
      : paused
        ? 'This pull request only waits, for the Project Manager to resume the team'
      : outside
        ? 'This pull request only waits, for the Project Manager to decide on its Slack request'
      : forPm
        ? 'The only failure is the missing approval'
        : forSlack
          ? `This pull request only waits for ${slackWho} in Slack${forReview ? ' and a green `Agent review` on its head, with every other check green' : ''}`
          : 'This pull request only waits for a green `Agent review` on its head, with every other check green';
    const waitsOnOthers = !held && !forPm && !outside;
    const markers = [APPROVAL_ONLY_MARKER, ...(waitsOnOthers && forSlack ? [AWAITS_SLACK_MARKER] : []), ...(waitsOnOthers && forReview ? [AWAITS_REVIEW_MARKER] : [])];
    parts.unshift(`${markers.join('\n')}\n${why}: not a fix round.`);
  }
  return { title, summary: parts.join('\n\n') };
}
