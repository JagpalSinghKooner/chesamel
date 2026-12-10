// Why a Role run ended (#156): the model's final message, its turn count and
// each command it was refused, read from claude-code-action's execution file.
// A run that stops without a pull request or a question used to leave no trace
// of why (#145's three silent runs).
//
// Pure rules, no GitHub client, so the tests import this file directly.
// run-summary-step.ts writes it into the work job's step summary and outputs;
// report.ts, coordinator-apply.ts and designer-apply.ts quote it when they stop.
// #171 Q2 adds `blocked`: each Required step (required-steps.ts) whose command
// was refused and never ran afterwards, which makes those jobs stop.
//
// Only these three things ever leave the job, never the transcript: the repo is
// public, and a transcript can hold tool output.

import { quiet } from './review-rules.ts';

export interface RunSummary {
  finalMessage: string;
  turns: number | null;
  refused: string[];
  /**
   * #171 Q2: each Required step whose command was refused and never ran
   * successfully afterwards (required-steps.ts). Present only when there is
   * one, so a summary without it reads as before.
   */
  blocked?: Blocked[];
}

/** A Required step the run couldn't do: the step's name, the refused command and the refusal (#171). */
export interface Blocked {
  step: string;
  command: string;
  error: string;
}

export const LIMITS = { message: 2000, refusedLines: 20, refusedChars: 200 } as const;
export const BLOCKED_LIMITS = { entries: 10, step: 200, command: 300, error: 500 } as const;

/** Token-shaped strings never reach a comment, even if a run printed one. */
const SECRET = /\b(gh[opsur]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{20,})\b/g;
export const redact = (s: string) => s.replace(SECRET, '[redacted]');

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

type Message = { type?: string; message?: { content?: unknown }; result?: unknown; num_turns?: unknown; permission_denials?: unknown };

/** The execution file is a JSON array of messages, or one message per line. Anything else gives no messages. */
export function parseExecution(text: string): Message[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return trimmed.split('\n').flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
  }
}

/** One refused tool call as a single line: the tool and its command or path. */
function refusedLine(d: unknown): string {
  const { tool_name: tool, tool_input: input } = (d ?? {}) as { tool_name?: string; tool_input?: Record<string, unknown> };
  const what = input?.command ?? input?.file_path ?? input?.url ?? input?.pattern ?? '';
  return `${tool ?? 'unknown tool'}${what ? `: ${String(what)}` : ''}`.replace(/\s+/g, ' ').trim();
}

export function summarise(text: string): RunSummary {
  const messages = parseExecution(text);
  const result = [...messages].reverse().find((m) => m?.type === 'result');
  // The result message carries the final text; without one (a killed run), the last assistant text stands in.
  let finalMessage = typeof result?.result === 'string' ? result.result : '';
  if (!finalMessage) {
    for (const m of [...messages].reverse()) {
      if (m?.type !== 'assistant' || !Array.isArray(m.message?.content)) continue;
      const texts = (m.message!.content as { type?: string; text?: string }[]).filter((c) => c?.type === 'text' && c.text?.trim()).map((c) => c.text!);
      if (texts.length) {
        finalMessage = texts.join('\n');
        break;
      }
    }
  }
  const denials = Array.isArray(result?.permission_denials) ? result.permission_denials : [];
  return {
    finalMessage: cut(redact(finalMessage.trim()), LIMITS.message),
    turns: typeof result?.num_turns === 'number' ? result.num_turns : null,
    refused: denials.slice(0, LIMITS.refusedLines).map((d) => cut(redact(refusedLine(d)), LIMITS.refusedChars)),
  };
}

/** The summary as Markdown for a comment or step summary: quoted, with no live @mention or marker. */
export function render(s: RunSummary | null): string {
  if (!s) return '';
  const quote = (text: string) => text.split('\n').map((l) => `> ${l}`).join('\n');
  const parts = [`**The run's final message** (${s.turns ?? 'unknown'} turns):\n\n${s.finalMessage ? quote(quiet(s.finalMessage)) : '> (none)'}`];
  parts.push(s.refused.length ? `**Refused commands** (${s.refused.length}):\n\n${s.refused.map((r) => `- \`${quiet(r).replace(/`/g, "'")}\``).join('\n')}` : '**Refused commands:** none');
  if (s.blocked?.length) parts.push(renderBlocked(s.blocked));
  return parts.join('\n\n');
}

/** #171: the Required steps that couldn't run, each with its refused command and the refusal quoted, @mentions and markers neutralised. */
export function renderBlocked(blocked: Blocked[]): string {
  const code = (t: string) => `\`${quiet(t).replace(/`/g, "'")}\``;
  const items = blocked.map((b) => `- **${quiet(b.step).replace(/\*/g, '')}**: ${code(b.command)} was refused and never ran afterwards:\n\n${b.error.split('\n').map((l) => `  > ${quiet(l)}`).join('\n')}`);
  return `**Required steps that couldn't run** (${blocked.length}, #171):\n\n${items.join('\n')}`;
}

/** Re-checks blocked entries that travelled between jobs; anything malformed is dropped. */
export function cleanBlocked(value: unknown): Blocked[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((b) => b && typeof b.step === 'string' && typeof b.command === 'string' && typeof b.error === 'string')
    .slice(0, BLOCKED_LIMITS.entries)
    .map((b) => ({ step: cut(redact(b.step), BLOCKED_LIMITS.step), command: cut(redact(b.command), BLOCKED_LIMITS.command), error: cut(redact(b.error), BLOCKED_LIMITS.error) }));
}

/** Job outputs travel as base64 JSON, so newlines and quotes survive. Bad input gives null. */
export const encode = (s: RunSummary) => Buffer.from(JSON.stringify(s)).toString('base64');
export function decode(b64: string | undefined): RunSummary | null {
  if (!b64) return null;
  try {
    const s = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
    if (typeof s?.finalMessage !== 'string' || !Array.isArray(s?.refused)) return null;
    // Re-cut on the way in: the output passed between jobs is not trusted to be ours.
    const blocked = cleanBlocked(s.blocked);
    return {
      finalMessage: cut(redact(s.finalMessage), LIMITS.message),
      turns: typeof s.turns === 'number' ? s.turns : null,
      refused: s.refused.slice(0, LIMITS.refusedLines).map((r: unknown) => cut(redact(String(r)), LIMITS.refusedChars)),
      ...(blocked.length ? { blocked } : {}),
    };
  } catch {
    return null;
  }
}
