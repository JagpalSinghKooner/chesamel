// #1037: a Site Agent's context file is read with the Read tool, which refuses
// a file over 25,000 tokens. A context file still over the cap is written as
// numbered parts, each under it, and part 1's first lines tell the run to read
// every part, in order, in full: the run never stops for size. Every context
// builder writes through writeContext(). Pure but for writeContext(), so it is
// tested without GitHub (tests/site-agents-context-parts.spec.ts).

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** The Read tool's cap on one call, in tokens. */
export const READ_CAP_TOKENS = 25_000;

/**
 * The most a part may hold, in estimated tokens: 55,000 bytes, about 20,400
 * real tokens at 2.7 bytes a token, under the cap with room for the estimate's
 * error and the Read tool's line numbers.
 */
export const PART_TOKENS = 22_000;

/**
 * Bytes per token for the estimate. The Read tool reported 52,484 tokens for
 * #1037's own context file, 141,546 bytes (2.7 bytes a token, its line numbers
 * included); 2.5 errs on the safe side, so the estimate runs over the real count.
 */
export const BYTES_PER_TOKEN = 2.5;

/** The most lines in a part, under the Read tool's 2,000-line default. */
export const PART_LINES = 1_500;

/** The most parts a context is written in: a larger one throws, never silently drops text. */
export const MAX_PARTS = 20;

export const estimateTokens = (text: string): number => Math.ceil(Buffer.byteLength(text, 'utf8') / BYTES_PER_TOKEN);

const lineCount = (text: string): number => text.split('\n').length;

/** Part 1 is `out` itself; part n is `out` with `-n` before its extension (`context-2.md`). */
export function partPath(out: string, n: number): string {
  if (n === 1) return out;
  const m = out.match(/^(.*?)(\.[^./]+)?$/)!;
  return `${m[1]}-${n}${m[2] ?? ''}`;
}

/** Splits text into blocks at each `##` or `###` heading outside a fenced code block. */
function blocks(text: string): string[] {
  const out: string[] = [];
  let current: string[] = [];
  let fence = '';
  for (const line of text.split('\n')) {
    const f = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (f && !fence) fence = f[1];
    else if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = '';
    else if (!fence && /^#{2,3} /.test(line) && current.length) {
      out.push(current.join('\n'));
      current = [];
    }
    current.push(line);
  }
  out.push(current.join('\n'));
  return out;
}

/** Cuts one over-long line into pieces under `max` tokens. */
function cutLine(line: string, max: number): string[] {
  const pieces: string[] = [];
  let rest = line;
  while (estimateTokens(rest) > max) {
    let len = Math.floor(max * BYTES_PER_TOKEN);
    while (estimateTokens(rest.slice(0, len)) > max) len = Math.floor(len * 0.9);
    pieces.push(rest.slice(0, len));
    rest = rest.slice(len);
  }
  pieces.push(rest);
  return pieces;
}

/** Packs units, joined by "\n", greedily into chunks that `fits`; a unit that doesn't fit alone is cut by `cut`. */
function pack(units: string[], fits: (s: string) => boolean, cut: (u: string) => string[]): string[] {
  const chunks: string[] = [];
  let current: string | null = null;
  for (const unit of units) {
    for (const p of fits(unit) ? [unit] : cut(unit)) {
      const joined: string = current === null ? p : `${current}\n${p}`;
      if (fits(joined)) current = joined;
      else {
        if (current !== null) chunks.push(current);
        current = p;
      }
    }
  }
  if (current !== null) chunks.push(current);
  return chunks;
}

/**
 * Splits text into chunks each under `max` estimated tokens and `PART_LINES`
 * lines, at headings where it can, else at line breaks, else inside a line.
 * Joined back with "\n" they give the text again (a line cut inside gains a
 * line break where it was cut), so nothing is cut out.
 */
export function splitParts(text: string, max = PART_TOKENS, maxLines = PART_LINES): string[] {
  const fits = (s: string) => estimateTokens(s) <= max && lineCount(s) <= maxLines;
  const byLines = (block: string) => pack(block.split('\n'), fits, (l) => cutLine(l, max));
  return pack(blocks(text), fits, byLines);
}

/** Room each part keeps for its own header lines. */
const HEADER_TOKENS = 600;
const HEADER_LINES = MAX_PARTS + 4;

/** Part 1's first lines: every part's path, in order. */
export function partsHeader(paths: string[]): string {
  return [
    `**This context is in ${paths.length} parts** (#1037): it is over the Read tool's ${READ_CAP_TOKENS.toLocaleString('en-GB')}-token cap, so it is written in parts, each under it. Read every part in full, in this order, before anything else, one Read call each with no \`offset\` or \`limit\`:`,
    ...paths.map((p, i) => `${i + 1}. \`${p}\`${i === 0 ? ' (this one)' : ''}`),
  ].join('\n');
}

/** A later part's first line. */
export const partLine = (n: number, paths: string[]): string =>
  `**Part ${n} of ${paths.length}** of the context file (#1037), read after \`${paths[n - 2]}\`${n < paths.length ? ` and before \`${paths[n]}\`` : ''}.`;

/** The files a context is written as: one when it fits a part, else numbered parts. */
export function contextFiles(out: string, text: string, max = PART_TOKENS): { path: string; content: string }[] {
  const body = text.trimEnd() + '\n';
  if (estimateTokens(body) <= max && lineCount(body) <= PART_LINES) return [{ path: out, content: body }];
  const chunks = splitParts(body.trimEnd(), max - HEADER_TOKENS, PART_LINES - HEADER_LINES);
  if (chunks.length > MAX_PARTS) throw new Error(`The context file would need ${chunks.length} parts, over ${MAX_PARTS}: not written (#1037)`);
  const paths = chunks.map((_, i) => partPath(out, i + 1));
  return chunks.map((c, i) => ({
    path: paths[i],
    content: `${i === 0 ? partsHeader(paths) : partLine(i + 1, paths)}\n\n${c}\n`,
  }));
}

/** Writes the context as contextFiles() says, removing parts an earlier write left, and returns a line for the log. */
export function writeContext(out: string, text: string): string {
  const files = contextFiles(out, text);
  mkdirSync(dirname(out), { recursive: true });
  for (let n = files.length + 1; n <= MAX_PARTS; n++) rmSync(partPath(out, n), { force: true });
  for (const f of files) writeFileSync(f.path, f.content);
  return files.length === 1 ? `one file, about ${estimateTokens(files[0].content)} tokens` : `${files.length} parts: ${files.map((f) => f.path).join(', ')}`;
}
