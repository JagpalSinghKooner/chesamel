// The Harness Developer's push job refuses a branch whose own workflows grant
// themselves new write permissions (#651, a follow-up from #630).
//
// chesamel-maintainer's token pushes the model's `<n>-<slug>` branch, and a
// push by an App token starts workflows. A workflow file that runs on the
// branch's own code (a `push` or `pull_request` trigger, and since #692 a
// `create`, `delete`, `pull_request_review`, `pull_request_review_comment` or
// `merge_group` one: BRANCH_CODE_TRIGGERS) therefore runs before
// the Project Manager has read it, with whatever its own `permissions:` blocks
// ask for. The repository's default workflow token is already read-only
// (checked by the Project Manager on 6 Dec 2026, Settings > Actions > General),
// so the only way such a run writes is a grant it gives itself.
//
// The rule (the ticket's Settled decisions, option A): before the key is
// minted, refuse the bundle when any workflow file that runs on the branch's
// own code grants a write permission (`<scope>: write`, or `write-all`) that
// `main`'s copy of the same file doesn't already grant. A new file counts as
// granting nothing on `main`. Since #693 (the Project Manager's answer, 7 Dec
// 2026) `main`'s grants count only when the branch adds none of
// BRANCH_CODE_TRIGGERS to `main`'s copy: a `workflow_dispatch`-only file with
// `contents: write` on `main` that gains `pull_request` is refused. A file that
// can't be read as one YAML document is refused too, since its triggers and
// grants can't be known.
//
// Since #1187 (security review #1134, finding L9) the triggers no longer decide
// whether a file is checked: a trigger off BRANCH_CODE_TRIGGERS (`deployment`,
// `workflow_run`, ...) can still run the branch's copy, so every workflow file
// on the branch is refused when it grants a write `main`'s copy doesn't,
// whatever its triggers. The Project Manager's answer of 10 Dec 2026 widened
// #693's rule the same way: any trigger the branch adds to `main`'s copy, not
// only one of BRANCH_CODE_TRIGGERS, stops `main`'s grants counting for that
// file, so a `workflow_dispatch`-only file with `contents: write` on `main` that
// gains `deployment` is refused. BRANCH_CODE_TRIGGERS no longer decides
// anything here; it stays as the list the docs and tests name.
//
// harness-push.ts imports this file only in its `workflows` command (the push
// job, on a fresh checkout of main after `npm ci`), never in `bundle`, which
// runs in the work job beside the model's own node_modules.
//
// Tests: tests/site-agents-harness-push-workflows.spec.ts and
// tests/site-agents-harness-push-any-grant.spec.ts.

import { execFileSync } from 'node:child_process';
import { parse } from 'yaml';

/**
 * The triggers that count as running a workflow from the branch's own copy:
 * `push` and `pull_request` (#651), and since #692 (the Project Manager's
 * answer, 7 Dec 2026) `create`, `delete`, `pull_request_review`,
 * `pull_request_review_comment` and `merge_group` too.
 */
export const BRANCH_CODE_TRIGGERS = ['push', 'pull_request', 'create', 'delete', 'pull_request_review', 'pull_request_review_comment', 'merge_group'] as const;

/** Everything is granted: covers every scope on `main`, and is a grant of its own on the branch. */
export const WRITE_ALL = 'write-all';

export interface WorkflowFile {
  path: string;
  /** The file on the branch's head. */
  branch: string;
  /** `main`'s copy, or null when `main` has no file at that path. */
  main: string | null;
}

/**
 * `triggers`: the triggers the branch adds to `main`'s copy (#693, any trigger
 * since #1187), present only when it adds one, since then none of `main`'s
 * grants count.
 */
export type Refusal = { path: string; grants: string[]; triggers?: string[] } | { path: string; unreadable: string };

type Doc = Record<string, unknown>;

/**
 * One YAML document as an object, or throws. Merge keys (`<<`) are resolved,
 * so a grant can't hide behind one, and a duplicate key is an error.
 */
function read(text: string): Doc {
  const doc = parse(text, { merge: true, uniqueKeys: true }) as unknown;
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('not a mapping');
  return doc as Doc;
}

/** The workflow's trigger names, whichever of its three shapes `on:` takes. */
export function triggers(doc: Doc): string[] {
  // A `%YAML 1.1` document reads a bare `on` key as the boolean true.
  const on = doc.on ?? doc['true'];
  if (typeof on === 'string') return [on];
  if (Array.isArray(on)) return on.filter((t): t is string => typeof t === 'string');
  if (on && typeof on === 'object') return Object.keys(on);
  return [];
}

export function runsOnBranchCode(doc: Doc): string[] {
  return triggers(doc).filter((t) => (BRANCH_CODE_TRIGGERS as readonly string[]).includes(t));
}

function grantsOf(permissions: unknown): string[] {
  if (typeof permissions === 'string') return permissions.trim().toLowerCase() === WRITE_ALL ? [WRITE_ALL] : [];
  if (!permissions || typeof permissions !== 'object' || Array.isArray(permissions)) return [];
  return Object.entries(permissions)
    .filter(([, level]) => String(level).trim().toLowerCase() === 'write')
    .map(([scope]) => scope);
}

/** Every write the file grants: the workflow's own `permissions:` and each job's. */
export function writeGrants(doc: Doc): Set<string> {
  const grants = new Set(grantsOf(doc.permissions));
  const jobs = doc.jobs;
  if (jobs && typeof jobs === 'object' && !Array.isArray(jobs))
    for (const job of Object.values(jobs)) if (job && typeof job === 'object') for (const g of grantsOf((job as Doc).permissions)) grants.add(g);
  return grants;
}

/** Null when the file may be pushed; else what it grants that `main`'s copy doesn't. */
export function newWriteGrants(file: WorkflowFile): Refusal | null {
  let branch: Doc;
  try {
    branch = read(file.branch);
  } catch (e) {
    return { path: file.path, unreadable: (e as Error).message.split('\n')[0] };
  }
  // #1187: checked whatever its triggers; they matter only for #693 below.
  let onMain = new Set<string>();
  let added: string[] = [];
  if (file.main !== null) {
    try {
      const main = read(file.main);
      // #693: main's grants count only for the triggers main's copy already
      // has. Any trigger the branch adds (#1187, the Project Manager's answer
      // of 10 Dec 2026, not only BRANCH_CODE_TRIGGERS) can run those grants
      // before the Project Manager's review, so then none of them count.
      const onMainTriggers = triggers(main);
      added = [...new Set(triggers(branch).filter((t) => !onMainTriggers.includes(t)))].sort();
      if (!added.length) onMain = writeGrants(main);
    } catch {
      // main's copy unreadable: it grants nothing we can count on.
    }
  }
  if (onMain.has(WRITE_ALL)) return null;
  const grants = [...writeGrants(branch)].filter((g) => !onMain.has(g)).sort();
  if (!grants.length) return null;
  return added.length ? { path: file.path, grants, triggers: added } : { path: file.path, grants };
}

export function workflowRefusals(files: WorkflowFile[]): Refusal[] {
  return files.map(newWriteGrants).filter((r): r is Refusal => r !== null);
}

const grantList = (grants: string[]) => grants.map((g) => (g === WRITE_ALL ? `\`${WRITE_ALL}\`` : `\`${g}: write\``)).join(', ');

/** The `why` for the stop comment (harness-push-rules.ts's gateComment). */
export function refusalWhy(refusals: Refusal[]): string {
  const each = refusals.map((r) =>
    'grants' in r
      ? r.triggers?.length
        ? `\`${r.path}\` gains ${r.triggers.map((t) => `\`${t}\``).join(', ')}, which \`main\`'s copy doesn't have, so none of \`main\`'s grants count, and grants ${grantList(r.grants)}`
        : `\`${r.path}\` grants ${grantList(r.grants)}, which \`main\`'s copy doesn't`
      :`\`${r.path}\` can't be read as one YAML workflow (${r.unreadable}), so its triggers and grants can't be checked`,
  );
  return `${each.join('; ')}. A workflow that runs on a pushed branch runs before your review, so the push job refuses a write permission it gives itself, whatever its triggers (#651, #1187). Nothing is pushed.`;
}

/** Whether a path is a workflow file GitHub could run. */
export const isWorkflowFile = (path: string) => /^\.github\/workflows\/.+\.ya?ml$/.test(path);

/**
 * Fetches the bundle into `refs/bundle/<branch>` (after the branch's current
 * head, when it exists, so a fix's bundle has its base), then reads every
 * workflow file on it beside `main`'s copy.
 */
export function bundleWorkflowFiles(branch: string, bundle: string, cwd = process.cwd()): WorkflowFile[] {
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  if (git('ls-remote', '--heads', 'origin', branch).trim() !== '') git('fetch', '-q', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
  git('bundle', 'verify', '-q', bundle);
  git('fetch', '-q', bundle, `+refs/heads/${branch}:refs/bundle/${branch}`);
  const show = (ref: string, path: string): string | null => {
    try {
      return git('show', `${ref}:${path}`);
    } catch {
      return null;
    }
  };
  return git('ls-tree', '-r', '-z', '--name-only', `refs/bundle/${branch}`, '--', '.github/workflows')
    .split('\0')
    .filter(isWorkflowFile)
    .map((path) => ({ path, branch: show(`refs/bundle/${branch}`, path) ?? '', main: show('refs/remotes/origin/main', path) }));
}
