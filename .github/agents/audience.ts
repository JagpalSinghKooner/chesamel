// Every question names its audience (#176, ADR-0010 decision 10, Q109), as
// pure functions with no network, so tests/site-agents-audience.spec.ts can
// run them on fixtures. The scripts that use them:
//
//   report.ts             every PR Role's Report job  the stop comment of a needs-info run
//   designer-apply.ts     role-designer.yml           a Brief's `ask`
//   coordinator-apply.ts  role-coordinator.yml        a request's `ask`
//   audience-github.ts    all three                   whether the ticket has a Requester
//   slack-progress.ts     status.yml                  a Slack Role ticket's Requester question, to its thread (#936)
//   slack-receive.ts      dispatcher.yml `slack`      the Requester's answer there, back to that ticket (#936)
//
// - The Developer, Content Writer and SEO Specialist start every question with
//   a first line `Audience: Requester` or `Audience: Project Manager`; the
//   Designer and the Coordinator carry `audience` in their `ask` answer.
// - Only a ticket under a `change-request` parent, or the Change Request
//   itself (the Coordinator's `ask`, #249), may ask its Requester, and since
//   #936 a Role ticket under a `slack-request` parent, whose question goes to
//   the request's Slack thread (Q5 on #936, ADR-0016 decision 29). Every
//   other question goes to the Project Manager.
// - A Requester question fails the plain-words check if it has backticks, a
//   file path, a label name, "ADR", "PR" or "pull request", a `#` and a number,
//   or more than one question mark. A failure is relabelled, never rejected.
// - A missing audience is the Project Manager ("when unsure, the Project Manager").
// - The comment opens with a bold top line naming the audience. On a GitHub
//   Change Request both still reach the Project Manager; a Slack request's
//   Role ticket's Requester question is asked in its thread (#936).

import { AGENT_PR, CHANGE_REQUEST, IN_PROGRESS, NEEDS_HUMAN, NEEDS_INFO, PRODUCTION_RED, READY, SLACK_REQUEST } from './engine.ts';

export const AUDIENCES = ['requester', 'project-manager'] as const;
export type Audience = (typeof AUDIENCES)[number];

/** The bold line every question comment opens with (the grilling's Q7). */
export const TOP_LINE: Record<Audience, string> = {
  requester: '**Question for the Requester (until Slack, the Project Manager answers)**',
  'project-manager': '**Question for the Project Manager**',
};

/** The first line a PR Role writes: `Audience: Requester` or `Audience: Project Manager`. */
const AUDIENCE_LINE = /^\s*\**\s*audience\s*:\s*\**\s*(requester|project[ -]manager)\s*\**\s*\.?\s*$/i;

/** The labels a Requester shouldn't read (docs/agents/triage-labels.md and the engine's own). */
export const LABEL_NAMES = [NEEDS_INFO, NEEDS_HUMAN, 'needs-triage', READY, 'ready-for-human', 'wontfix', IN_PROGRESS, AGENT_PR, CHANGE_REQUEST, 'request-done', PRODUCTION_RED];

/** Top-level folders of this repo, so `src/pages/…` reads as a file path. */
const REPO_DIRS = ['src', 'public', 'docs', 'tests', 'scripts', 'site-agents', 'urls', '.github', '.claude', 'node_modules', 'dist', 'project-files'];
const FILE_EXT = /(?<![\w/])[\w.-]+\.(?:astro|tsx?|jsx?|mjs|cjs|json|mdx?|css|ya?ml|html|sh|py|toml|lock|txt)(?![\w-])/i;
const ROOTED = new RegExp(`(?<![\\w/])(?:\\.{1,2}/|~/|/?(?:${REPO_DIRS.map((d) => d.replace('.', '\\.')).join('|')})/)`, 'i');
/** `a/b/` with no leading slash: a path, unlike a page's address (`/about/`). */
const NESTED = /(?<![\w/.:-])[\w.-]+\/[\w.-]+\//;
const URL = /\bhttps?:\/\/[^\s)>\]]+/gi;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Why a Requester question fails the plain-words check, or [] when it passes.
 * Web addresses (`https://…`) are left out of every check: a page's address is
 * fair for "which page".
 */
export function plainWordsProblems(question: string): string[] {
  const text = question.replace(URL, ' ');
  const problems: string[] = [];
  if (text.includes('`')) problems.push('it has backticks');
  if (FILE_EXT.test(text) || ROOTED.test(text) || NESTED.test(text)) problems.push('it names a file path');
  const label = LABEL_NAMES.find((l) => new RegExp(`(?<![\\w-])${escape(l)}(?![\\w-])`, 'i').test(text)) ?? text.match(/(?<![\w-])role:[a-z-]+/i)?.[0];
  if (label) problems.push(`it names the label ${label}`);
  if (/\bADRs?\b/i.test(text)) problems.push('it says "ADR"');
  if (/\bPRs?\b/.test(text)) problems.push('it says "PR"');
  if (/\bpull[- ]requests?\b/i.test(text)) problems.push('it says "pull request"');
  if (/#\d/.test(text)) problems.push('it has a # and a number');
  if ((text.match(/\?/g) ?? []).length > 1) problems.push('it asks more than one question');
  return problems;
}

/**
 * Only a ticket under a `change-request` parent may ask its Requester (the
 * grilling's answer), and so may the Change Request itself, whose author is its
 * Requester: its own `change-request` label counts too (#249, the Project
 * Manager's answer of 3 Dec 2026). Since #936 a Role ticket under a
 * `slack-request` parent may too: its question goes to the request's thread
 * (the Project Manager's answer, Q5 on #936). A `slack-request`'s own label
 * doesn't count here: the intake asks in its thread by its own path (#921).
 */
export const hasRequester = (parentLabels: string[] | null, ownLabels: string[] = []) =>
  (parentLabels ?? []).includes(CHANGE_REQUEST) || (parentLabels ?? []).includes(SLACK_REQUEST) || ownLabels.includes(CHANGE_REQUEST);

export interface Decision {
  audience: Audience;
  /** Why a Requester question went to the Project Manager; null when it wasn't relabelled. */
  why: string | null;
}

/** The audience a question is sent to: what it asked for, unless a rule above sends it to the Project Manager. */
export function decideAudience(asked: Audience | null | undefined, question: string, requester: boolean): Decision {
  if (asked !== 'requester') return { audience: 'project-manager', why: asked ? null : 'it named no audience' };
  if (!requester) return { audience: 'project-manager', why: 'only a Change Request, or a ticket under one, has a Requester to ask' };
  const problems = plainWordsProblems(question);
  if (problems.length) return { audience: 'project-manager', why: `it isn't in plain words for the Requester: ${problems.join(', ')}` };
  return { audience: 'requester', why: null };
}

/** The question comment's head: the bold top line and, when it was relabelled, why. */
export function questionHead(d: Decision): string {
  return d.why ? `${TOP_LINE[d.audience]}\n\n_Sent to the Project Manager: ${d.why} (#176)._` : TOP_LINE[d.audience];
}

/**
 * Reads the audience a PR Role's stop comment names on its first line
 * (`Audience: Requester` or `Audience: Project Manager`, any case, bold or
 * not). Returns the rest of the comment as the question.
 */
export function readAudience(body: string): { asked: Audience | null; question: string } {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const first = lines.findIndex((l) => l.trim() !== '');
  const m = first < 0 ? null : lines[first].trim().match(AUDIENCE_LINE);
  if (!m) return { asked: null, question: body.trim() };
  return { asked: /requester/i.test(m[1]) ? 'requester' : 'project-manager', question: lines.slice(first + 1).join('\n').trim() };
}

/** True when a comment already opens with a top line. */
export const hasTopLine = (body: string) => Object.values(TOP_LINE).includes(body.trim().split('\n')[0].trim());

/**
 * The Report job's rewrite of a PR Role's stop comment: the bold top line in
 * place of `Audience: …`, relabelled to the Project Manager when a rule says so.
 * A comment that already opens with the Project Manager's top line, or with the
 * Requester's over a question that passes, is left be (`changed` false), so a
 * re-run of the Report job changes nothing; a Role that wrote the Requester's
 * top line itself is still checked.
 */
export function relabelStopComment(body: string, requester: boolean): { body: string; decision: Decision | null; changed: boolean } {
  const text = body.replace(/\r\n/g, '\n').trim();
  const top = text.split('\n')[0].trim();
  if (top === TOP_LINE['project-manager']) return { body, decision: null, changed: false };
  let asked: Audience | null;
  let question: string;
  if (top === TOP_LINE.requester) {
    asked = 'requester';
    question = text.slice(top.length).trim();
  } else ({ asked, question } = readAudience(body));
  const decision = decideAudience(asked, question, requester);
  if (top === TOP_LINE.requester && decision.audience === 'requester') return { body, decision, changed: false };
  return { body: `${questionHead(decision)}\n\n${question}`, decision, changed: true };
}

/**
 * The stop comment of a PR Role's `needs-info` run: chesamel-bot's newest
 * comment on the ticket, made no earlier than a few minutes before the newest
 * `needs-info` label (a Role labels first, then comments). Null when there is none.
 */
export function stopComment<C extends { user: { login: string } | null; created_at: string }>(comments: C[], labelledAt: string | null, bot: string, slackMinutes = 10): C | null {
  if (!labelledAt) return null;
  const since = Date.parse(labelledAt) - slackMinutes * 60_000;
  const mine = comments.filter((c) => c.user?.login === bot && Date.parse(c.created_at) >= since);
  return mine.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)).at(-1) ?? null;
}

/**
 * #936: where a question for the Requester ends in its comment, when the
 * comment carries more after it (the Designer's note to the Project Manager).
 */
export const QUESTION_END = '<!-- question-end -->';

/**
 * #936: the question a Role's `needs-info` comment puts to the Requester, on a
 * ticket that has one (a Slack request's Role ticket), or null when it goes to
 * the Project Manager. It reads the comment as the Report job leaves it, or as
 * the Role wrote it before that rewrite (`Audience: Requester`), with the same
 * rules (relabelStopComment), so the thread and GitHub always agree. The
 * question is the text after the top line, up to QUESTION_END when present.
 */
export function requesterQuestion(body: string): string | null {
  const end = body.indexOf(QUESTION_END);
  const out = relabelStopComment(end < 0 ? body : body.slice(0, end), true);
  if (out.decision?.audience !== 'requester') return null;
  const text = out.body.replace(/\r\n/g, '\n').trim();
  return text.slice(text.split('\n')[0].length).trim() || null;
}

/** Whether an answer's `audience` field is valid: absent, or one of AUDIENCES. */
export const isAudience = (v: unknown): v is Audience => typeof v === 'string' && (AUDIENCES as readonly string[]).includes(v);
