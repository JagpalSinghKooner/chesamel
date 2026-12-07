// The Designer's rules (#81, ADR-0009 decisions 23, 34, 39 and 41), as pure
// functions with no network, so tests/site-agents-designer.spec.ts can run
// them on fixtures. The scripts that use them:
//
//   designer-context.ts  role-designer.yml  the pre-filtered context file
//   designer-tools.ts    role-designer.yml  allowed commands and --json-schema
//   designer-apply.ts    role-designer.yml  validates the answer and applies it
//
// Decision 41: the Designer makes no pull request and has no Contents write.
// The model holds a read-only token and answers JSON matching
// designer-output.schema.json (the Coordinator's pattern, #79 Q60). The apply
// job pushes live's screenshots to the `screenshots` branch, posts the
// `## Design Brief` as the handoff on the Designer's ticket and each ticket it
// blocks, closes the ticket and frees its slot (Q76).
//
// #171 Q5: an optional `blocked` ({ step, error }) means the Designer couldn't
// do a Required step (a script error, live that won't load): whatever
// `action` says, the apply job adds `needs-human` and posts no Brief.

import { blockedAnswerProblems } from './required-steps.ts';
import { GREP_RULE } from './grep-rule.ts';

import { isAudience, type Audience } from './audience.ts';

export const DESIGNER_MAX_TURNS = 80; // Q75
export const DESIGNER_TIMEOUT_MINUTES = 30; // Q75
/** Where the apply job keeps live's screenshots (decision 41). */
export const SCREENSHOTS_BRANCH = 'screenshots';
/** Cloudflare Pages builds every pushed branch unless the commit says this (as on `diaries`, #25). */
export const SKIP_PAGES = '[CF-Pages-Skip]';
/** Where shots.mjs writes live's screenshots, relative to the checkout. */
export const SHOTS_DIR = 'scripts/measure-live/out/shots/live';
export const MAX_SCREENSHOTS = 12;
export const MAX_SCREENSHOT_BYTES = 8 * 1024 * 1024;
/** Sections every Brief must carry (decision 41); live's screenshots are added by the apply step. */
export const BRIEF_HEADINGS = ['### Live measurements', '### Tokens', '### Components', '### Interactions'];

export type Action = 'ask' | 'brief';

export interface Screenshot {
  file: string;
  caption: string;
}

export interface Output {
  action: Action;
  summary: string;
  brief: string;
  screenshots: Screenshot[];
  /** #171 Q5: the Required step the Designer couldn't do, and its error. Present means blocked, whatever `action` says. */
  blocked?: { step: string; error: string };
  /** #176: only on `ask`, who the question is for. Left out, it is the Project Manager. */
  audience?: Audience;
}

/** shots.mjs's names: `<page>_<width>_<segment>.png`. */
const SHOT = /^[a-z0-9_-]{1,80}_(1440|390)_\d{1,2}\.png$/;

/** Validates the model's answer. Returns the output, or the reasons it was refused. */
export function parseOutput(raw: string): { ok: true; output: Output } | { ok: false; problems: string[] } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, problems: ['not JSON'] };
  }
  const o = data as Partial<Output> | null;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, problems: ['not an object'] };
  const problems: string[] = [];
  const extra = Object.keys(o).filter((k) => !['action', 'summary', 'brief', 'screenshots', 'blocked', 'audience'].includes(k));
  if (extra.length) problems.push(`unknown fields: ${extra.join(', ')}`);
  if (o.action !== 'ask' && o.action !== 'brief') problems.push(`action ${JSON.stringify(o.action)} isn't ask or brief`);
  if (typeof o.summary !== 'string' || !o.summary.trim() || o.summary.length > 4000) problems.push('summary must be 1 to 4000 characters');
  if (typeof o.brief !== 'string' || o.brief.length > 40000) problems.push('brief must be text of at most 40000 characters');
  if (!Array.isArray(o.screenshots)) return { ok: false, problems: [...problems, 'screenshots must be a list'] };
  // #171 Q5: a blocked answer is checked for its step and error only; the Brief and screenshots are never used.
  if (o.blocked !== undefined) {
    problems.push(...blockedAnswerProblems(o.blocked));
    return problems.length ? { ok: false, problems } : { ok: true, output: o as Output };
  }

  if (o.audience !== undefined && !isAudience(o.audience)) problems.push(`audience ${JSON.stringify(o.audience)} isn't requester or project-manager`);
  else if (o.audience !== undefined && o.action !== 'ask') problems.push('only ask takes an audience');
  if (o.action === 'ask') {
    if (typeof o.brief === 'string' && o.brief.trim()) problems.push('ask takes no brief');
    if (o.screenshots.length) problems.push('ask takes no screenshots');
  }
  if (o.action === 'brief' && typeof o.brief === 'string') {
    if (!o.brief.trim()) problems.push('brief needs the Design Brief');
    for (const h of BRIEF_HEADINGS) if (!new RegExp(`^${h}\\s*$`, 'm').test(o.brief)) problems.push(`brief lacks "${h}"`);
    // The apply step writes the `## Design Brief` heading, the handoff heading and the screenshots itself.
    if (/^#{1,2} /m.test(o.brief)) problems.push('brief must use ### headings or smaller (the apply step adds the ## ones)');
    if (!o.screenshots.length) problems.push("brief needs at least one of live's screenshots");
  }
  if (o.screenshots.length > MAX_SCREENSHOTS) problems.push(`at most ${MAX_SCREENSHOTS} screenshots`);
  const seen = new Set<string>();
  for (const [i, s] of o.screenshots.entries()) {
    const at = `screenshot ${i + 1}`;
    if (!s || typeof s !== 'object') {
      problems.push(`${at} isn't an object`);
      continue;
    }
    const sExtra = Object.keys(s).filter((k) => !['file', 'caption'].includes(k));
    if (sExtra.length) problems.push(`${at}: unknown fields ${sExtra.join(', ')}`);
    if (typeof s.file !== 'string' || !SHOT.test(s.file)) problems.push(`${at}: file must be a shots.mjs name like what-we-do_1440_0.png`);
    else if (seen.has(s.file)) problems.push(`${at}: ${s.file} listed twice`);
    else seen.add(s.file);
    if (typeof s.caption !== 'string' || !s.caption.trim() || s.caption.length > 200 || /[[\]\n]/.test(s.caption)) problems.push(`${at}: caption must be 1 to 200 characters on one line, without [ or ]`);
  }
  return problems.length ? { ok: false, problems } : { ok: true, output: o as Output };
}

/** True when the bytes are a PNG (the apply step checks every file it pushes). */
export const isPng = (b: Uint8Array) => b.length > 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v);

/** A screenshot's path on the `screenshots` branch: one folder per run, so a restart never overwrites a posted Brief's images. */
export const shotPath = (ticket: number, runId: string, file: string) => `designer/${ticket}/${runId}/${file}`;

/** The image URL a comment embeds. `blob/…?raw=true` keeps working if the repo goes private (decision 42). */
export const shotUrl = (server: string, repo: string, path: string) => `${server}/${repo}/blob/${SCREENSHOTS_BRANCH}/${path}?raw=true`;

/** The Brief's marker before #272, keyed on the run. No longer posted; hasBrief still finds it, so an old Brief isn't reposted. */
export const briefMark = (ticket: number, runId: string) => `<!-- design-brief: #${ticket} run ${runId} -->`;

/**
 * #272: marks the Brief's comment, keyed on the Designer ticket and never the
 * run, so neither a re-run of the apply job nor a restarted run (a new run ID)
 * posts it twice on one ticket.
 */
export const briefTicketMark = (ticket: number) => `<!-- design-brief: #${ticket} -->`;

/**
 * Whether one of these comments is the Brief of Designer ticket `ticket`: a
 * comment by `chesamel-bot` that opens with its marker, the ticket-keyed one or
 * the run-keyed one posted before #272. Only the bot's own comments, and only
 * the opening line, count, so no one else's comment and no marker quoted
 * inside a Brief stops a Brief being posted.
 */
export function hasBrief(comments: { body: string; user?: { login: string } | null }[], ticket: number, bot: string): boolean {
  const opening = new RegExp(`^<!-- design-brief: #${ticket}(?: run \\d+)? -->(?:\\n|$)`);
  return comments.some((c) => c.user?.login === bot && opening.test(c.body ?? ''));
}

/**
 * The comment posted on the Designer's ticket and on each ticket it blocks: the
 * handoff shape (docs/agents/handoff.md) with the `## Design Brief` the
 * Developer builds from and the Reviewer checks against (decision 34: live
 * still wins).
 */
export function briefComment(o: {
  ticket: number;
  title: string;
  runUrl: string;
  summary: string;
  brief: string;
  shots: { caption: string; url: string }[];
}): string {
  return [
    `## Handoff from #${o.ticket}: ${o.title}`,
    '',
    `**Landed:** no pull request (the Designer changes no files, decision 41). Run: ${o.runUrl}`,
    '',
    o.summary.trim(),
    '',
    '## Design Brief',
    '',
    `_From the Designer on #${o.ticket}. Live chesamel.com wins over this Brief: re-measure before building (decision 34)._`,
    '',
    o.brief.trim(),
    '',
    "### Live's screenshots",
    '',
    ...o.shots.flatMap((s) => [`**${s.caption}**`, '', `![${s.caption}](${s.url})`, '']),
  ].join('\n');
}

/** The Designer's allowed and banned tools: read only, and measuring live chesamel.com (decision 41). A ban wins over an allow. */
export function designerTools() {
  const allowed = ['Read', 'Glob', 'Grep', GREP_RULE, 'Bash(git log:*)', 'Bash(git show:*)', 'Bash(git diff:*)'];
  // No BASE: live only. The Developer measures ours and re-measures live.
  for (const script of ['measure.mjs', 'colours.mjs', 'shots.mjs', 'motion.mjs']) allowed.push(`Bash(node scripts/measure-live/${script}:*)`);
  const banned = [
    'Edit',
    'MultiEdit',
    'Write',
    'NotebookEdit',
    'WebFetch',
    'WebSearch',
    'Bash(gh:*)',
    'Bash(git push:*)',
    'Bash(git commit:*)',
    'Bash(git log --output:*)',
    'Bash(git show --output:*)',
    'Bash(git diff --output:*)',
    'Bash(npm:*)',
    'Bash(npx:*)',
    'Bash(curl:*)',
    'Bash(wget:*)',
  ];
  return { allowed, banned };
}
