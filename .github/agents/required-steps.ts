// Required steps (#171, ADR-0010 decision 1). Each Role's run rules carry one
// `## Required steps` section: the steps the Role must not skip, when each
// applies, and its commands. This module is the only reader of that section,
// so the Role, the Reviewer and the backstop all use the same list and it can't
// drift (no second copy in code).
//
// - review-context.ts hands the ticket Role's list to the Reviewer;
// - run-summary-step.ts marks each Required command the run was refused and
//   never later ran successfully (Q2), which report.ts, designer-apply.ts,
//   coordinator-apply.ts and verdict.ts turn into `needs-human`.
//
// Pure, no network; tests/site-agents-required-steps.spec.ts runs it on fixtures.
//
// Section format, one step per bullet, nothing else read:
//
//   - **<step>**, <when it applies>: `<command>`, `<command>`
//
// Commands joined by "or" (`a` or `b`) are alternatives: either one running
// is enough. Otherwise each command is needed.

import { readFileSync } from 'node:fs';
import { BLOCKED_LIMITS, parseExecution, redact, type Blocked } from './run-summary.ts';

export type { Blocked };

export interface RequiredStep {
  step: string;
  when: string;
  commands: string[];
  /** The commands are alternatives ("or"): any one of them is the step. */
  anyOf: boolean;
}

/** Every Role with a `## Required steps` section, and its run rules file. */
export const RUN_RULES = {
  developer: 'run-developer.md',
  'content-writer': 'run-content-writer.md',
  'seo-specialist': 'run-seo-specialist.md',
  'harness-developer': 'run-harness-developer.md',
  designer: 'run-designer.md',
  coordinator: 'run-coordinator.md',
  reviewer: 'run-reviewer.md',
} as const;
export type RequiredRole = keyof typeof RUN_RULES;

export const HEADING = '## Required steps';

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const BULLET = /^-\s+\*\*(.+?)\*\*,\s*(.+?):\s*(`.+)$/;

/** The `## Required steps` section's bullets, in order. The section ends at the next heading of any level. No section gives []. */
export function parseRequiredSteps(markdown: string): RequiredStep[] {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+Required steps\b/.test(l));
  if (start < 0) return [];
  const steps: RequiredStep[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(line)) break;
    const m = line.match(BULLET);
    if (!m) continue;
    const commands = [...m[3].matchAll(/`([^`]+)`/g)].map((c) => c[1].trim());
    if (!commands.length) continue;
    const between = m[3].replace(/`[^`]+`/g, '\u0000').split('\u0000').slice(1, -1).map((s) => s.trim());
    steps.push({ step: m[1].trim(), when: m[2].trim(), commands, anyOf: between.length > 0 && between.every((s) => s === 'or') });
  }
  return steps;
}

/** A Role's Required steps, read from its run rules in `dir` (main's `.github/agents`). */
export function requiredSteps(role: RequiredRole, dir = '.github/agents'): RequiredStep[] {
  return parseRequiredSteps(readFileSync(`${dir}/${RUN_RULES[role]}`, 'utf8'));
}

export const isRequiredRole = (role: string | null | undefined): role is RequiredRole => !!role && Object.hasOwn(RUN_RULES, role);

/**
 * Which Role a workflow run belongs to, from GITHUB_WORKFLOW_REF
 * (`owner/repo/.github/workflows/role-developer.yml@refs/heads/main`):
 * `role-<role>.yml` is that Role, `review.yml` the Reviewer. Anything else is null.
 */
export function roleFromWorkflowRef(ref: string | null | undefined): RequiredRole | null {
  const file = (ref ?? '').split('@')[0].split('/').pop() ?? '';
  if (file === 'review.yml') return 'reviewer';
  const m = file.match(/^role-([a-z-]+)\.yml$/);
  return m && isRequiredRole(m[1]) ? m[1] : null;
}

/**
 * What identifies a command when matching a run's Bash calls: a script's last
 * two path segments (`measure-live/shots.mjs`, so `tools/scripts/…` matches
 * too), else the words before the first flag or placeholder (`npm run check`,
 * `npx playwright test`).
 */
export function commandKey(command: string): string {
  const words = command.trim().split(/\s+/);
  if (/^(node|python3?|tsx)$/.test(words[0] ?? '') && words[1]) return words[1].split('/').slice(-2).join('/');
  const out: string[] = [];
  for (const w of words) {
    if (/^[-<{]/.test(w)) break;
    out.push(w);
  }
  return out.join(' ');
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A Bash string with what never runs taken out (#360): each heredoc's body
 * dropped, and the text inside quotes blanked (the quotes stay, so a quoted
 * word still ends where it did). A comment from `#` to the line's end goes too.
 * A quoted string may span lines: its quote state carries to the next line
 * (#429). A heredoc opens only where `<<` stands outside quotes, never `<<<`
 * (a here-string), so `"handle <<EOF"` hides nothing (#429).
 */
export function withoutQuotedText(bash: string): string {
  const lines = bash.split(/\r?\n/);
  const out: string[] = [];
  let quote: Quote = null;
  for (let i = 0; i < lines.length; i++) {
    const blanked = blankQuotes(lines[i], quote);
    quote = blanked.quote;
    const line = blanked.line;
    out.push(line);
    // Every heredoc opened on this line, in order: `<<EOF`, `<<-EOF`, `<<'EOF'`, `<<"EOF"`.
    // The `<<` is found on the blanked line (so it stands outside quotes) and
    // the word read from the raw line at the same place, since a quoted word
    // (`<<'EOF'`) is blanked; the blanked line keeps every column up to a comment.
    const ends = [...line.matchAll(/(?<!<)<<(?!<)/g)].flatMap((m) => {
      const open = /^<<(-?)\s*(['"]?)([A-Za-z_][\w.-]*)\2/.exec(lines[i].slice(m.index));
      return open ? [{ tabs: open[1] === '-', word: open[3] }] : [];
    });
    for (const end of ends) {
      while (i + 1 < lines.length) {
        const body = lines[++i];
        if ((end.tabs ? body.replace(/^\t+/, '') : body) === end.word) break;
      }
    }
  }
  return out.join('\n');
}

type Quote = "'" | '"' | null;

/**
 * One line with the text inside single and double quotes blanked, and an
 * unquoted `#` comment dropped. `quote` is the quote still open from the line
 * before; the one still open at the line's end comes back with it (#429).
 * Every column is kept up to a comment, so a place on the blanked line is the
 * same place on the raw one.
 */
function blankQuotes(line: string, open: Quote = null): { line: string; quote: Quote } {
  let out = '';
  let quote: Quote = open;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (quote === '"' && ch === '\\') { out += i + 1 < line.length ? '  ' : ' '; i++; continue; }
      if (ch === quote) { quote = null; out += ch; } else out += ' ';
      continue;
    }
    if (ch === '\\') { out += line.slice(i, i + 2); i++; continue; }
    if (ch === "'" || ch === '"') { quote = ch; out += ch; continue; }
    if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) break;
    out += ch;
  }
  return { line: out, quote };
}

/**
 * Whether a Bash command line runs the Required command (`npm run check` never
 * matches `npm run check:toolkit`). Only where a command starts counts (#360):
 * the line's start, or after a newline, `;`, `&&`, `||`, `|`, `&` or `(`, with
 * any `NAME=value` in front, never text inside a heredoc or quotes. A script
 * key (`measure-live/shots.mjs`) needs its interpreter first and matches the
 * script's path from its end (`tools/scripts/measure-live/…` too).
 */
export function runsCommand(bash: string, command: string): boolean {
  const key = commandKey(command);
  if (!key) return false;
  const interpreter = command.trim().split(/\s+/)[0];
  const script = /^(node|python3?|tsx)$/.test(interpreter) && key.includes('/');
  const head = script ? `(?:node|python3?|tsx)\\s+(?:\\S*/)?${escape(key)}` : escape(key).replace(/ /g, '\\s+');
  const starts = new RegExp(`^(?:[A-Za-z_]\\w*=\\S*\\s+)*${head}(?=$|[\\s;&|)])`);
  return withoutQuotedText(bash)
    .split(/\n|;|&&|\|\||\||&|\(/)
    .some((segment) => starts.test(segment.trim()));
}

type Content = { type?: string; id?: string; name?: string; input?: { command?: unknown }; tool_use_id?: string; content?: unknown; is_error?: unknown };

/** The text of a tool result, which is a string or a list of text blocks. */
function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c) => (typeof c?.text === 'string' ? c.text : '')).join('\n');
  return '';
}

/** A tool result that is a permission refusal, for runs cut off before their result message lists them. */
const REFUSAL = /requested permissions|haven't granted|permission(s)? (was |were )?denied|not allowed to use/i;

interface Call {
  order: number;
  id: string;
  command: string;
  result: { error: boolean; text: string } | null;
}

/**
 * Q2's backstop: each Required command the run was refused and never ran
 * successfully afterwards, one entry per step, from the execution file's tool
 * calls and results. A refusal followed by a successful run of the same
 * command (or, for an "or" step, of any of its commands) doesn't count.
 * Success is a result that isn't an error; a later run that errors doesn't
 * recover the step. Strings are redacted and cut as #156's summary is.
 */
export function blockedSteps(executionText: string, steps: RequiredStep[]): Blocked[] {
  const messages = parseExecution(executionText) as { type?: string; message?: { content?: unknown }; permission_denials?: unknown }[];
  const calls: Call[] = [];
  const byId = new Map<string, Call>();
  let order = 0;
  for (const m of messages) {
    const content = Array.isArray(m?.message?.content) ? (m.message!.content as Content[]) : [];
    for (const c of content) {
      if (c?.type === 'tool_use' && c.name === 'Bash' && typeof c.input?.command === 'string') {
        const call: Call = { order: order++, id: String(c.id ?? ''), command: c.input.command, result: null };
        calls.push(call);
        if (call.id) byId.set(call.id, call);
      } else if (c?.type === 'tool_result' && c.tool_use_id && byId.has(c.tool_use_id)) {
        byId.get(c.tool_use_id)!.result = { error: c.is_error === true, text: resultText(c.content) };
      }
    }
  }

  // Refused calls: listed in the result's permission_denials, or answered with a refusal.
  const result = [...messages].reverse().find((m) => m?.type === 'result');
  const denials = (Array.isArray(result?.permission_denials) ? result.permission_denials : []) as { tool_name?: string; tool_use_id?: string; tool_input?: { command?: unknown } }[];
  const refused: { order: number; command: string; error: string }[] = [];
  const seen = new Set<string>();
  for (const d of denials) {
    if (d?.tool_name !== 'Bash' || typeof d.tool_input?.command !== 'string') continue;
    const call = d.tool_use_id ? byId.get(d.tool_use_id) : undefined;
    if (call) seen.add(call.id);
    // With no call to place it, the refusal could have come first: any success recovers it.
    refused.push({ order: call?.order ?? -1, command: d.tool_input.command, error: call?.result?.text.trim() || 'The command was refused (permission denied).' });
  }
  for (const c of calls) {
    if (seen.has(c.id) || !c.result?.error || !REFUSAL.test(c.result.text)) continue;
    refused.push({ order: c.order, command: c.command, error: c.result.text.trim() });
  }
  refused.sort((a, b) => a.order - b.order);

  const succeeded = (command: string, after: number) => calls.some((c) => c.order > after && c.result && !c.result.error && runsCommand(c.command, command));
  const out: Blocked[] = [];
  for (const s of steps) {
    for (const r of refused) {
      const hit = s.commands.find((cmd) => runsCommand(r.command, cmd));
      if (!hit) continue;
      const recovered = s.anyOf ? s.commands.some((cmd) => succeeded(cmd, r.order)) : succeeded(hit, r.order);
      if (recovered) continue;
      out.push({ step: cut(redact(s.step), BLOCKED_LIMITS.step), command: cut(redact(r.command.replace(/\s+/g, ' ').trim()), BLOCKED_LIMITS.command), error: cut(redact(r.error), BLOCKED_LIMITS.error) });
      break; // one entry per step
    }
  }
  return out.slice(0, BLOCKED_LIMITS.entries);
}

/** The plain-words reason for a stop: each blocked step, its command and the refusal, for `quiet` and quoting by the caller. */
export function blockedReason(blocked: Blocked[]): string {
  const names = blocked.map((b) => `"${b.step}"`).join(', ');
  return `a Required step couldn't run (#171): ${names}. Its command was refused and never ran afterwards, so the step was skipped and the run stops here.`;
}

/** The `blocked` answer's limits, shared by the Reviewer's and the Coordinator's schemas (#171 Q3). */
export const BLOCKED_ANSWER = { step: 200, error: 2000 } as const;

/** What is wrong with a model's `blocked` answer ({ step, error }), if anything. */
export function blockedAnswerProblems(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['blocked must be an object with step and error'];
  const b = value as Record<string, unknown>;
  const problems: string[] = [];
  const extra = Object.keys(b).filter((k) => !['step', 'error'].includes(k));
  if (extra.length) problems.push(`blocked: unknown fields ${extra.join(', ')}`);
  for (const [k, max] of Object.entries(BLOCKED_ANSWER)) {
    if (typeof b[k] !== 'string' || !(b[k] as string).trim() || (b[k] as string).length > max) problems.push(`blocked.${k} must be 1 to ${max} characters`);
  }
  return problems;
}

/** The stop comment's words for a model that answered `blocked`: the step, and its error quoted. The caller neutralises them. */
export function blockedAnswerText(b: { step: string; error: string }): string {
  return `it couldn't do the Required step "${b.step.trim()}" (#171), so it stopped instead of working around it:\n\n${b.error.trim().split('\n').map((l) => `> ${l}`).join('\n')}`;
}

/** The Reviewer's prompt section (#171 item 3): the ticket Role's Required steps, read from the same run rules the Role followed. */
export function requiredStepsSection(role: string | null, dir = '.github/agents'): string {
  const heading = '### The ticket Role\'s Required steps (#171)';
  if (!isRequiredRole(role) || role === 'reviewer') return `${heading}\n\nThe ticket has no single \`role:\` label with run rules, so there is no Required steps list to check against; judge the work by the ticket alone.`;
  const steps = requiredSteps(role, dir);
  if (!steps.length) return `${heading}\n\n\`${RUN_RULES[role]}\` lists no Required steps.`;
  return [
    heading,
    `From \`.github/agents/${RUN_RULES[role]}\`, the list the ${role} followed. A step whose condition holds and which the pull request doesn't show done is a \`blocking\` finding (rule \`ADR-0010 decision 1\`), never a note:`,
    steps.map((s) => `- **${s.step}**, ${s.when}: ${s.commands.map((c) => `\`${c}\``).join(s.anyOf ? ' or ' : ', ')}`).join('\n'),
  ].join('\n\n');
}
