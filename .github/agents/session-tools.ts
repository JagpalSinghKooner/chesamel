// Glob and Grep in every Site Agent session (#659).
//
// On Linux, Claude Code leaves Glob and Grep out of its default tool set, and
// `find` and `grep` in Bash run embedded tools instead. An allow rule in a
// settings file doesn't bring them back; naming them in `--allowedTools` at
// session start does (Claude Code's tools reference,
// https://code.claude.com/docs/en/tools-reference.md, "Glob tool behavior" and
// "Grep tool behavior", quoted on #659). So every claude-code-action step
// passes SESSION_TOOLS_ARG in its `claude_args`, which the action hands to
// Claude Code as `allowedTools` (base-action/src/parse-sdk-options.ts). Every
// Role already allows both in its settings, so nothing is widened.
//
// The run summary then lists the tools the session really had, from the
// execution file's `system`/`init` message, and flags each tool the Role's
// settings allow that the session lacked, so a run shows whether the fix held.
//
// Pure rules, no GitHub client, so the tests import this file directly.

import { parseExecution } from './run-summary.ts';

/** The tools every session must have though Claude Code may leave them out. */
export const SESSION_TOOLS = ['Glob', 'Grep'] as const;

/** What each claude-code-action step's `claude_args` carries (#659). */
export const SESSION_TOOLS_ARG = `--allowedTools ${SESSION_TOOLS.join(',')}`;

/** The tools the session started with (its `system`/`init` message), or null when the file has none. */
export function sessionTools(text: string): string[] | null {
  const init = parseExecution(text).find((m) => (m as { type?: string })?.type === 'system' && (m as { subtype?: string }).subtype === 'init') as { tools?: unknown } | undefined;
  if (!init || !Array.isArray(init.tools)) return null;
  return init.tools.filter((t): t is string => typeof t === 'string');
}

/** The tool names a list of permission rules allows: `Bash(git:*)` is Bash. */
export function allowedToolNames(rules: string[]): string[] {
  return [...new Set(rules.map((r) => r.split('(')[0].trim()).filter(Boolean))];
}

/** The allow rules from a Role's settings JSON (`permissions.allow`); SESSION_TOOLS when it can't be read. */
export function allowRules(settings: string | undefined): string[] {
  try {
    const allow = JSON.parse(settings ?? '')?.permissions?.allow;
    if (Array.isArray(allow) && allow.every((a) => typeof a === 'string')) return allow;
  } catch {
    // fall through
  }
  return [...SESSION_TOOLS];
}

/** Each allowed tool the session didn't have, in the allow list's order. */
export function missingTools(session: string[], allowed: string[]): string[] {
  const have = new Set(session);
  return allowedToolNames(allowed).filter((t) => !have.has(t));
}

/** The run summary's lines: the session's tools, and the allowed ones it lacked. */
export function renderTools(session: string[] | null, allowed: string[]): string {
  if (!session) return '**Session tools:** unknown (the execution file has no `init` message)';
  const missing = missingTools(session, allowed);
  const lines = [`**Session tools** (${session.length}): ${session.length ? [...session].sort().join(', ') : 'none'}`];
  lines.push(missing.length ? `**Allowed but missing from the session** (${missing.length}, #659): ${missing.join(', ')}` : '**Allowed but missing from the session:** none');
  return lines.join('\n\n');
}
