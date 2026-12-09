// #1053 (#1043 follow-up; the Project Manager's yes, Q2, 8 Dec 2026): since
// #1043, slackApi keeps a top-level message's Indigo bar on a chat.update only
// when the body names `thread_ts` equal to its own `ts`. Slack keeps a
// message's old attachments when an update leaves them out, so an edit of a
// top-level message without that marker would show the old words, in the old
// box, under the new. This guard fails CI on such an edit before it ships:
// every chat.update in `.github/agents/**` (through slackApi, a wrapper such
// as updateSlack, or a raw fetch) either names `thread_ts` or carries a
// `// slack-update: reply` comment saying it edits a thread reply.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { updateSlack } from '../.github/agents/slack.ts';

const ROOT = '.github/agents';
const MARKER = '// slack-update: reply';
/**
 * Functions that send a chat.update with a body their caller builds. Each must
 * forward the caller's `thread_ts` (tested below); its own call is then
 * exempt, and every call of it is held to the rule instead. A new function
 * wrapping chat.update fails the guard until it is marked or listed here.
 */
const WRAPPERS = ['updateSlack'];

type Source = { file: string; src: string };
type Finding = { file: string; line: number; what: string };

function lineOf(src: string, i: number): number {
  return src.slice(0, i).split('\n').length;
}

/** True when position `i` sits in a `//` or block comment line. */
function inComment(src: string, i: number): boolean {
  const prefix = src.slice(src.lastIndexOf('\n', i - 1) + 1, i);
  const t = prefix.trimStart();
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') || /(^|\s)\/\/\s/.test(prefix);
}

/** The call whose arguments hold position `i`: its open and close parens, or null. */
function enclosingCall(src: string, i: number): { open: number; close: number } | null {
  let depth = 0;
  let open = -1;
  for (let j = i - 1; j >= 0; j--) {
    const c = src[j];
    if (c === ')') depth++;
    else if (c === '(') {
      if (depth === 0) {
        open = j;
        break;
      }
      depth--;
    }
  }
  if (open < 0) return null;
  depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === '(') depth++;
    else if (src[j] === ')' && --depth === 0) return { open, close: j };
  }
  return null;
}

/** The marker on the call's own line, or in the run of `//` lines just above it. */
function markedReply(src: string, at: number): boolean {
  const lines = src.split('\n');
  let n = lineOf(src, at) - 1;
  if (lines[n].includes(MARKER)) return true;
  for (n--; n >= 0 && lines[n].trim().startsWith('//'); n--) if (lines[n].includes(MARKER)) return true;
  return false;
}

/** [start, end] of each named function's body in `src`. */
function functionBodies(src: string, names: string[]): [number, number][] {
  const out: [number, number][] = [];
  for (const name of names) {
    for (const m of src.matchAll(new RegExp(`function\\s+${name}\\s*\\(`, 'g'))) {
      const params = enclosingCall(src, m.index! + m[0].length);
      if (!params) continue;
      // The body's brace ends the signature's line; a return type's `{` doesn't.
      const open = /\{[ \t]*\n/.exec(src.slice(params.close));
      if (!open) continue;
      const brace = params.close + open.index;
      let depth = 0;
      for (let j = brace; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}' && --depth === 0) {
          out.push([brace, j]);
          break;
        }
      }
    }
  }
  return out;
}

/** Every chat.update send and wrapper call in `sources`, and those breaking the rule. */
function guard(sources: Source[]): { checked: Finding[]; findings: Finding[] } {
  const checked: Finding[] = [];
  const findings: Finding[] = [];
  const judge = (s: Source, at: number, what: string) => {
    const where = { file: s.file, line: lineOf(s.src, at), what };
    checked.push(where);
    const call = enclosingCall(s.src, at);
    if (!call) {
      findings.push({ ...where, what: `${what} outside any call` });
      return;
    }
    if (s.src.slice(call.open, call.close + 1).includes('thread_ts')) return;
    if (markedReply(s.src, call.open)) return;
    findings.push(where);
  };
  for (const s of sources) {
    const wrapped = functionBodies(s.src, WRAPPERS);
    for (const m of s.src.matchAll(/chat\.update/g)) {
      const i = m.index!;
      if (inComment(s.src, i)) continue;
      const before = s.src.slice(s.src.lastIndexOf('\n', i - 1) + 1, i).replace(/['"`]$/, '');
      if (/([!=]==?|case)\s*$/.test(before)) continue;
      if (wrapped.some(([a, b]) => i > a && i < b)) continue;
      judge(s, i, 'chat.update');
    }
    for (const name of WRAPPERS) {
      for (const m of s.src.matchAll(new RegExp(`\\b${name}\\s*\\(`, 'g'))) {
        const i = m.index!;
        if (inComment(s.src, i) || /function\s+$/.test(s.src.slice(Math.max(0, i - 20), i))) continue;
        judge(s, i + m[0].length, `${name}()`);
      }
    }
  }
  return { checked, findings };
}

function agentSources(): Source[] {
  return (readdirSync(ROOT, { recursive: true }) as string[])
    .filter((f) => /\.(ts|mts|js|mjs)$/.test(f))
    .map((f) => ({ file: join(ROOT, f), src: readFileSync(join(ROOT, f), 'utf8') }));
}

function recorder() {
  const calls: { url: string; body: Record<string, any> }[] = [];
  const fake = async (url: string, init: { body: string }) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { status: 200, headers: { get: () => null }, json: async () => ({ ok: true }) };
  };
  return { calls, fake };
}

const one = (src: string) => guard([{ file: 'x.ts', src }]);

test.describe('every chat.update says top-level or reply (#1053)', () => {
  test('decision 1: every chat.update in .github/agents names thread_ts or is marked a reply', () => {
    const { checked, findings } = guard(agentSources());
    expect(checked.length, 'the guard found no chat.update at all: has the scan broken?').toBeGreaterThan(0);
    expect(findings, `each needs \`thread_ts\` (its own ts, for a top-level message) or a "${MARKER}" comment`).toEqual([]);
  });

  test('decision 2: #932/#1006\'s button removal is marked as a thread reply', () => {
    const src = readFileSync(join(ROOT, 'slack-buttons.ts'), 'utf8');
    const { checked, findings } = one(src);
    expect(checked.map((c) => c.what)).toEqual(['updateSlack()']);
    expect(findings).toEqual([]);
    expect(src).toContain(MARKER);
  });

  test('a direct slackApi chat.update with neither fails', () => {
    const { findings } = one("await slackApi('chat.update', { channel, ts, text }, token);");
    expect(findings).toEqual([{ file: 'x.ts', line: 1, what: 'chat.update' }]);
  });

  test('naming thread_ts, or the reply comment on the line or just above, passes', () => {
    expect(one("await slackApi('chat.update', { channel, ts, thread_ts: ts, text }, token);").findings).toEqual([]);
    expect(one("await slackApi('chat.update', { channel, ts, text }, token); // slack-update: reply").findings).toEqual([]);
    expect(one("// slack-update: reply (a Request Summary)\n// its buttons come off\nawait slackApi(\n  'chat.update',\n  { channel, ts, text },\n  token,\n);").findings).toEqual([]);
  });

  test('a reply comment cut off from the call by code doesn\'t count', () => {
    const { findings } = one("// slack-update: reply\nconst x = 1;\nawait slackApi('chat.update', { channel, ts, text }, token);");
    expect(findings).toHaveLength(1);
  });

  test('a wrapper call with neither fails; with thread_ts or the comment it passes', () => {
    expect(one('await updateSlack({ channel, ts, text }, token);').findings).toEqual([{ file: 'x.ts', line: 1, what: 'updateSlack()' }]);
    expect(one('await updateSlack({ channel, ts, thread_ts: ts, text }, token);').findings).toEqual([]);
    expect(one('// slack-update: reply\nawait updateSlack({ channel, ts, text }, token);').findings).toEqual([]);
  });

  test('a raw fetch to chat.update is held to the same rule', () => {
    expect(one('await fetch(`${SLACK_API}/chat.update`, { method: "POST", body: JSON.stringify({ channel, ts, text }) });').findings).toHaveLength(1);
    expect(one('await fetch("https://slack.com/api/chat.update", { body: JSON.stringify({ channel, ts, thread_ts: ts, text }) });').findings).toEqual([]);
  });

  test('a new function wrapping chat.update fails until it is marked or listed', () => {
    const src = "export async function editIt(body, token) {\n  await slackApi('chat.update', body, token);\n}";
    expect(one(src).findings).toEqual([{ file: 'x.ts', line: 2, what: 'chat.update' }]);
  });

  test('a comparison or a comment naming chat.update is not a send', () => {
    const src = "// a chat.update keeps the bar\nif (method === 'chat.update' && 'thread_ts' in body) top = true;\nswitch (m) { case 'chat.update': break; }";
    expect(one(src)).toEqual({ checked: [], findings: [] });
  });

  test('updateSlack forwards the caller\'s thread_ts, so naming it keeps a top-level bar', async () => {
    const { calls, fake } = recorder();
    await updateSlack({ channel: 'C1', ts: '5.5', thread_ts: '5.5', text: 'Approved' }, 'xoxb-1', fake as never);
    await updateSlack({ channel: 'C1', ts: '6.6', text: 'Summary', blocks: [] }, 'xoxb-1', fake as never);
    expect(calls[0].body.thread_ts).toBeUndefined();
    expect(calls[0].body.attachments?.[0]?.color).toBe('#7342FF');
    expect(calls[1].body).toEqual({ channel: 'C1', ts: '6.6', text: 'Summary', blocks: [] });
  });
});
