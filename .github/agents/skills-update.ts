// The weekly skills update check (#972, ADR-0016 decision 31, Q23, Q26): the
// rules, plain logic with no network. Docs in docs/agents/slack/skills-update.md.
//
// - The check (skills-update-check.ts) rides on the dispatcher's `slack-due`
//   job, so on the normal runs, with no `cron:` line, and compares at most
//   once a week (checkDue(); the last check is kept in the Actions cache).
// - It compares our copy (site-agents/skills/mattpocock/, #960) with his
//   repository's default branch, file by file by git blob sha: his LICENSE
//   and every file in the skill folders we copied (copiedFolders()), never
//   the files the copy leaves out (README.md and the like).
// - When they differ it asks in #web-pm "Update?" with Update and Skip, once
//   per change of his (fingerprintOf(): his content of our folders), so Skip,
//   or no answer, waits for his next change.
// - Update (slack-pm-skills.ts) opens one pull request refreshing the copy at
//   the commit asked about (updatePlan()); it is on the Project Manager's list
//   (site-agents/**), so it waits for their Approve on its own #web-pm item
//   (#1046, ADR-0018 decision 3).
// - #1176 (#1134 finding M8, ADR-0019): Update refuses his update when a file
//   it adds or changes isn't a plain file (mode 100644) ending `.md` or
//   `.yaml` (refusedChanges()), so a symlink, an executable or a script never
//   lands; the question marks such a file. The pull request's "For the
//   Project Manager" section, which the #web-pm item quotes, lists each
//   changed file with the lines his compare view adds and removes, and links it.

import { createHash } from 'node:crypto';
import { PM_ACTION, PM_EVENT_TYPE } from './slack-pm.ts';
import { slackSafe } from './slack-summary.ts';

/** His repository, and our copy's folder. */
export const UPSTREAM_REPO = 'mattpocock/skills';
export const COPY_DIR = 'site-agents/skills/mattpocock';
/** The file that holds our pin besides UPSTREAM.md. */
export const SKILLS_TS = '.github/agents/skills.ts';
/**
 * The Update pull request's branch: `skills-update-<his commit, 7>`. Not the
 * `<n>-slug` rule: like a Lesson pull request it has no ticket, so the
 * `Policy check` waits for the Project Manager's approval, which it needs anyway.
 */
export const SKILLS_BRANCH_PREFIX = 'skills-update-';
/** The metadata `kind` of the #web-pm message (not a ticket's item: slack-pm.ts pmItemOf() ignores it). */
export const SKILLS_KIND = 'skills-update';

/** At most once a week; a check that couldn't read his repository is tried again a day later. */
export const CHECK_EVERY_DAYS = 7;
export const RETRY_AFTER_HOURS = 24;

/** One entry of a git tree, as GitHub's trees API gives it. */
export interface TreeEntry {
  path: string;
  mode: string;
  type: string;
  sha: string;
}

export interface Change {
  path: string;
  change: 'added' | 'changed' | 'removed';
  /** His blob, or null for a removed file. */
  sha: string | null;
  mode: string;
}

export interface SkillsDiff {
  changes: Change[];
  /** Folders we copied that are gone from his repository: kept as they are, and named. */
  gone: string[];
}

/** What the copy leaves out (UPSTREAM.md, #960), wherever it is. */
const LEFT_OUT = /(^|\/)(CLAUDE|AGENTS|GLOSSARY|README)\.md$|(^|\/)(in-progress|deprecated|misc|docs|\.github|\.claude-plugin)\//;

/** The skill folders our copy holds (`engineering/tdd`), from its subtree. */
export function copiedFolders(ours: TreeEntry[]): string[] {
  const out = new Set<string>();
  for (const e of ours) {
    const m = e.path.match(/^skills\/([^/]+\/[^/]+)\//);
    if (m && e.type === 'blob') out.add(m[1]);
  }
  return [...out].sort();
}

const inFolder = (path: string, folder: string) => path.startsWith(`skills/${folder}/`);

/** The files compared: LICENSE and every file in a folder we copied, minus what the copy leaves out. */
function compared(tree: TreeEntry[], folders: string[]): Map<string, TreeEntry> {
  const out = new Map<string, TreeEntry>();
  for (const e of tree) {
    if (e.type !== 'blob' || LEFT_OUT.test(e.path)) continue;
    if (e.path === 'LICENSE' || folders.some((f) => inFolder(e.path, f))) out.set(e.path, e);
  }
  return out;
}

/**
 * Our copy (its subtree, paths relative to site-agents/skills/mattpocock)
 * against his repository (its whole tree). A folder gone from his
 * repository is named in `gone` and never removed.
 */
export function skillsDiff(ours: TreeEntry[], theirs: TreeEntry[]): SkillsDiff {
  const folders = copiedFolders(ours);
  const gone = folders.filter((f) => !theirs.some((e) => e.type === 'blob' && inFolder(e.path, f)));
  const kept = folders.filter((f) => !gone.includes(f));
  const mine = compared(ours, kept);
  const his = compared(theirs, kept);
  const changes: Change[] = [];
  for (const path of [...new Set([...mine.keys(), ...his.keys()])].sort()) {
    const a = mine.get(path);
    const b = his.get(path);
    if (a && b && a.sha === b.sha && a.mode === b.mode) continue;
    if (!b) changes.push({ path, change: 'removed', sha: null, mode: a!.mode });
    else changes.push({ path, change: a ? 'changed' : 'added', sha: b.sha, mode: b.mode });
  }
  return { changes, gone };
}

/** His content of our folders, 12 hex: the same change of his always gives the same one. */
export function fingerprintOf(ours: TreeEntry[], theirs: TreeEntry[]): string {
  const his = compared(theirs, copiedFolders(ours));
  const lines = [...his.values()].map((e) => `${e.path} ${e.sha}`).sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 12);
}

// ---------------------------------------------------------------- what a copy may hold (#1176)

/** The one mode a copied file may have: a plain, non-executable file. */
export const ALLOWED_MODE = '100644';
/** The only kinds of file a refresh copies. */
const ALLOWED_NAME = /\.(md|yaml)$/;

export interface Refusal {
  path: string;
  why: 'a symlink' | 'an executable' | 'a submodule' | 'not a plain file' | 'not a .md or .yaml file';
}

const modeWhy = (mode: string): Refusal['why'] =>
  mode === '120000' ? 'a symlink' : mode === '100755' ? 'an executable' : mode === '160000' ? 'a submodule' : 'not a plain file';

/**
 * The files his update adds or changes that our copy won't take: any whose
 * mode isn't 100644, and any that isn't `.md` or `.yaml` (his LICENSE and a
 * skill's scripts included). A file he removed is never refused: removing it
 * writes nothing.
 */
export function refusedChanges(diff: SkillsDiff): Refusal[] {
  const out: Refusal[] = [];
  for (const c of diff.changes) {
    if (c.change === 'removed') continue;
    if (c.mode !== ALLOWED_MODE) out.push({ path: c.path, why: modeWhy(c.mode) });
    else if (!ALLOWED_NAME.test(c.path)) out.push({ path: c.path, why: 'not a .md or .yaml file' });
  }
  return out;
}

/** Lines added and removed per file, from his compare view. */
export type LineCounts = Record<string, { added: number; removed: number }>;

/** His compare view's `files[]` as line counts; a file it leaves out (or a bad entry) has none. */
export function lineCountsOf(compare: { files?: unknown } | null | undefined): LineCounts {
  const out: LineCounts = {};
  const files = Array.isArray(compare?.files) ? compare.files : [];
  for (const f of files as { filename?: unknown; additions?: unknown; deletions?: unknown }[]) {
    if (typeof f?.filename !== 'string' || !Number.isInteger(f.additions) || !Number.isInteger(f.deletions)) continue;
    out[f.filename] = { added: f.additions as number, removed: f.deletions as number };
  }
  return out;
}

// ---------------------------------------------------------------- once a week

export interface CheckState {
  /** When the last check ran (ISO). */
  checkedAt: string;
  /** Whether it read his repository. */
  ok: boolean;
  /** The fingerprint last asked about in #web-pm. */
  asked?: string;
}

export function parseCheckState(text: string | null | undefined): CheckState | null {
  try {
    const s = JSON.parse(text ?? '') as Partial<CheckState>;
    if (typeof s.checkedAt !== 'string' || Number.isNaN(Date.parse(s.checkedAt)) || typeof s.ok !== 'boolean') return null;
    return { checkedAt: s.checkedAt, ok: s.ok, ...(typeof s.asked === 'string' && /^[0-9a-f]{12}$/.test(s.asked) ? { asked: s.asked } : {}) };
  } catch {
    return null;
  }
}

/** Whether this run compares: no state, a week since the last check, or a day since a failed one. */
export function checkDue(state: CheckState | null, now: Date): boolean {
  if (!state) return true;
  const hours = (now.getTime() - Date.parse(state.checkedAt)) / 3_600_000;
  return hours >= (state.ok ? CHECK_EVERY_DAYS * 24 : RETRY_AFTER_HOURS);
}

/** Ask, or not: nothing differs, or this change of his was asked about already (answered or not). */
export function checkStep(o: { diff: SkillsDiff; fingerprint: string; asked: string | null | undefined }): { do: 'none'; why: string } | { do: 'ask' } {
  if (!o.diff.changes.length) return { do: 'none', why: 'our copy matches his repository' };
  if (o.asked === o.fingerprint) return { do: 'none', why: `this change of his (${o.fingerprint}) was asked about already; Skip waits for his next one` };
  return { do: 'ask' };
}

type SlackMessageLike = { bot_id?: string; metadata?: { event_type?: string; event_payload?: unknown } };

/** Whether #web-pm's recent messages already ask about this change (the state lost from the cache). */
export function askedBefore(messages: SlackMessageLike[], fingerprint: string): boolean {
  return messages.some((m) => {
    const p = m.metadata?.event_payload as { kind?: unknown; fingerprint?: unknown } | undefined;
    return !!m.bot_id && m.metadata?.event_type === PM_EVENT_TYPE && p?.kind === SKILLS_KIND && p?.fingerprint === fingerprint;
  });
}

// ---------------------------------------------------------------- the message

const SHA = /^[0-9a-f]{40}$/;
const FINGERPRINT = /^[0-9a-f]{12}$/;

/** The value both buttons carry: `<his commit>:<fingerprint>`. */
export const skillsValue = (commit: string, fingerprint: string) => `${commit}:${fingerprint}`;
export function parseSkillsValue(v: string): { commit: string; fingerprint: string } | null {
  const [commit, fingerprint, ...rest] = v.split(':');
  return !rest.length && SHA.test(commit ?? '') && FINGERPRINT.test(fingerprint ?? '') ? { commit, fingerprint } : null;
}

export const compareUrl = (from: string, to: string) => `https://github.com/${UPSTREAM_REPO}/compare/${from}...${to}`;

/** At most this many changed files are listed; the compare link has the rest. */
const LIST_MAX = 20;

function changeLines(diff: SkillsDiff): string[] {
  const refused = new Map(refusedChanges(diff).map((r) => [r.path, r.why]));
  const lines = diff.changes.slice(0, LIST_MAX).map((c) => `• \`${slackSafe(c.path)}\`: ${c.change}${refused.has(c.path) ? `, refused: ${refused.get(c.path)}` : ''}`);
  if (diff.changes.length > LIST_MAX) lines.push(`• and ${diff.changes.length - LIST_MAX} more`);
  for (const f of diff.gone) lines.push(`• \`${slackSafe(f)}\`: gone from his repository, so our copy keeps it as it is`);
  if (refused.size) lines.push(`Update would refuse ${refused.size} file${refused.size === 1 ? '' : 's'}: our copy takes only plain \`.md\` and \`.yaml\` files (#1176), so Update opens nothing while his change holds one.`);
  return lines;
}

/** The #web-pm message: what changed, "Update?", Update and Skip. */
export function skillsMessage(o: { from: string; to: string; diff: SkillsDiff; fingerprint: string }): {
  text: string;
  blocks: unknown[];
  metadata: { event_type: string; event_payload: Record<string, unknown> };
} {
  if (!SHA.test(o.to) || !FINGERPRINT.test(o.fingerprint)) throw new Error('a skills update needs his commit and a fingerprint');
  const text = [
    `Matt Pocock has changed the skills we copy (<${compareUrl(o.from, o.to)}|${o.from.slice(0, 7)} to ${o.to.slice(0, 7)}>):`,
    ...changeLines(o.diff),
    '*Update?* Update opens a pull request refreshing our copy, which you approve with its own Approve here. Skip waits for his next change.',
  ].join('\n');
  const value = skillsValue(o.to, o.fingerprint);
  const button = (action_id: string, label: string, style?: 'primary') => ({ type: 'button', action_id, text: { type: 'plain_text', text: label }, value, ...(style ? { style } : {}) });
  return {
    text,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text } },
      { type: 'actions', block_id: `web_pm_skills_${o.fingerprint}`, elements: [button(PM_ACTION.skillsUpdate, 'Update', 'primary'), button(PM_ACTION.skillsSkip, 'Skip')] },
    ],
    metadata: { event_type: PM_EVENT_TYPE, event_payload: { kind: SKILLS_KIND, commit: o.to, fingerprint: o.fingerprint } },
  };
}

export const SKILLS_REPLY = {
  opened: (pr: number) => `Opened pull request #${pr} refreshing our copy. It touches your list, so it waits for your Approve on its own item here, posted once its review passes, then merges by itself.`,
  open: (pr: number) => `Pull request #${pr} for this update is already open; it waits for your Approve on its own item here.`,
  matches: 'Our copy already matches his repository at that commit, so there is nothing to update.',
  skipped: "Skipped. I won't ask about this change again; I'll ask when he makes his next change.",
  older: (pin: string) => `Our copy is already at his commit ${pin.slice(0, 7)} or newer, so this older update would go backwards. Nothing was opened.`,
  newerOpen: (pr: number) => `Pull request #${pr} already updates to a newer commit of his, so this older one isn't opened.`,
  failed: "I couldn't open the pull request (GitHub refused a call). Press Update again later; the run's log has the error.",
  refused: (files: Refusal[]) =>
    `His update has ${files.length === 1 ? 'a file' : 'files'} our copy doesn't take: ${files
      .slice(0, LIST_MAX)
      .map((r) => `\`${slackSafe(r.path)}\` (${r.why})`)
      .join(', ')}${files.length > LIST_MAX ? ` and ${files.length - LIST_MAX} more` : ''}. Only plain \`.md\` and \`.yaml\` files are copied (#1176), so nothing was opened.`,
} as const;

// ---------------------------------------------------------------- the Update pull request

export type TreeWrite = { path: string; mode: string; type: 'blob'; sha: string | null } | { path: string; mode: string; type: 'blob'; content: string };

/** The pin moved from `from` to `to`, or an error naming the file that lacks it. */
function movePin(text: string, from: string, to: string, file: string): string {
  if (!text.includes(from)) throw new Error(`${file} doesn't name our pin ${from}`);
  return text.split(from).join(to);
}

/**
 * The Update pull request's content: his added and changed files (blobs to
 * copy from his repository, `copy`), his removed files deleted, and the pin
 * moved in UPSTREAM.md and skills.ts, as one git tree on main's.
 */
export function updatePlan(o: { diff: SkillsDiff; from: string; to: string; upstreamMd: string; skillsTs: string }): {
  branch: string;
  copy: string[];
  tree: TreeWrite[];
  title: string;
  message: string;
} {
  const tree: TreeWrite[] = o.diff.changes.map((c) => ({ path: `${COPY_DIR}/${c.path}`, mode: c.mode, type: 'blob', sha: c.sha }));
  tree.push({ path: `${COPY_DIR}/UPSTREAM.md`, mode: '100644', type: 'blob', content: movePin(o.upstreamMd, o.from, o.to, 'UPSTREAM.md') });
  const pinLine = `SKILLS_COMMIT = '${o.from}'`;
  if (!o.skillsTs.includes(pinLine)) throw new Error(`skills.ts doesn't name our pin ${o.from}`);
  tree.push({ path: SKILLS_TS, mode: '100644', type: 'blob', content: o.skillsTs.replace(pinLine, `SKILLS_COMMIT = '${o.to}'`) });
  const title = `Refresh our copy of Matt Pocock's skills to ${o.to.slice(0, 7)}`;
  return {
    branch: `${SKILLS_BRANCH_PREFIX}${o.to.slice(0, 7)}`,
    copy: [...new Set(o.diff.changes.flatMap((c) => (c.sha ? [c.sha] : [])))],
    tree,
    title,
    message: `${title} (ADR-0016 decision 31)\n\nFrom ${compareUrl(o.from, o.to)}, asked for with Update in #web-pm (#972).`,
  };
}

/** At most this many changed files are listed in "For the Project Manager", so the #web-pm item quoting it stays whole. */
export const PR_LIST_MAX = 10;

/** One changed file, with the lines his compare view adds and removes. */
function prLine(c: Change, lines: LineCounts): string {
  const n = lines[c.path];
  return `- \`${c.path}\`: ${c.change}${n ? `, ${n.added} line${n.added === 1 ? '' : 's'} added and ${n.removed} removed` : ' (his compare view gives no line counts for it)'}`;
}

/**
 * The Update pull request's body (docs/agents/handoff.md's shape; no ticket,
 * like a Lesson pull request). Its "For the Project Manager" section, which
 * the #web-pm item quotes (#1046), links his compare view and lists the
 * changed files with their line counts (#1176), cut at PR_LIST_MAX; the full
 * list follows under `## Changed files`.
 */
export function updatePrBody(o: { diff: SkillsDiff; from: string; to: string; name: string; lines?: LineCounts }): string {
  const lines = o.lines ?? {};
  const all = o.diff.changes.map((c) => prLine(c, lines));
  const shown = all.slice(0, PR_LIST_MAX);
  if (all.length > PR_LIST_MAX) shown.push(`- and ${all.length - PR_LIST_MAX} more, listed under Changed files below`);
  const gone = o.diff.gone.map((f) => `- \`skills/${f}\`: gone from his repository, kept as it is`);
  return [
    '## For the Project Manager',
    '',
    `This refreshes our copy of Matt Pocock's skills to his latest commit, as you asked with Update in #web-pm. The Roles use the new wording from their next run, and our run rules still win where a skill says otherwise. If a change doesn't suit us, close this pull request and the old copy stays.`,
    '',
    `What he changed: ${compareUrl(o.from, o.to)}`,
    '',
    ...shown,
    ...gone,
    '',
    '## Changed files',
    '',
    `Refreshes \`${COPY_DIR}/\` from github.com/${UPSTREAM_REPO} at \`${o.to}\` (was \`${o.from}\`), as ${o.name} asked with **Update** in \`#web-pm\` (ADR-0016 decision 31, #972). Only plain \`.md\` and \`.yaml\` files are copied (#1176). Line counts are his compare view's.`,
    '',
    ...all,
    ...gone,
    '',
    `The pin moves in \`${COPY_DIR}/UPSTREAM.md\` and \`${SKILLS_TS}\` (\`SKILLS_COMMIT\`). \`site-agents/**\` is on the Project Manager's list, so this waits for their Approve on its own item in \`#web-pm\` (ADR-0018, #1046); the Update button only opened it.`,
    '',
    '## Follow-ups',
    '',
    'None',
    '',
    '## Handoff',
    '',
    `**Landed:** our copy at his commit \`${o.to.slice(0, 7)}\`.`,
    '',
    '**For the next ticket:** a skill whose name changed needs its Role\'s plugin in `.claude-plugin/marketplace.json` and `ROLE_SKILLS` in `skills.ts` changed to match (`tests/site-agents-skills.spec.ts` fails until then).',
    '',
  ].join('\n');
}
