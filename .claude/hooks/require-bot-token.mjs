#!/usr/bin/env node
// Judges one Bash command for require-bot-token.sh (#446). Reads the command on
// stdin; exits 2 with a message on stderr when a GitHub write in it could run
// without a chesamel-bot token, so gh (or git) would fall back to the Project
// Manager's own login. Exits 0 otherwise.
//
// A gh write (a gh command that changes GitHub) is allowed when:
//   - the token is guaranteed at that point: this process's GH_TOKEN is set and
//     nothing in the command may have emptied it, or the command minted it and
//     only reaches the write through `&&` after the mint succeeded
//     (`T=$(node scripts/bot-token.mjs) && [ -n "$T" ] && export GH_TOKEN=$T && gh …`); or
//   - since #1167 (ADR-0019 decision 8), that one command carries the
//     `PM_ACCOUNT=yes` prefix (only after the Project Manager said yes in the
//     chat to that pull request at that head) and is the one approval shape:
//     `gh api --method POST repos/JagpalSinghKooner/chesamel/pulls/<n>/reviews
//     -f event=APPROVE -f commit_id=<40-hex sha>`, with GH_TOKEN the Project
//     Manager's review-only token minted by `node scripts/bot-token.mjs
//     --pm-review` in the same `&&` chain. Every other command under
//     `PM_ACCOUNT=yes` is refused: merges, `gh pr review`, comments, labels,
//     settings and pushes. A `--pm-review` token never counts as chesamel-bot's.
// A `git push` is allowed only to a URL naming its own `x-access-token:` token
// (#572): git signs in through the Keychain's stored login, never GH_TOKEN, so a
// token in the env proves nothing. `PM_ACCOUNT=yes` no longer passes a push (#1167).
// `gh auth token`, and `gh auth status` with `-t`/`--show-token`, print a token
// and are always refused (#1167).
// `export GH_TOKEN=$(node scripts/bot-token.mjs)` and the inline
// `GH_TOKEN=$(node scripts/bot-token.mjs) gh …` never count: a failed mint
// doesn't stop either. Reads are never refused: only the gh commands in GH_READS
// (and `gh api` GETs) are reads, and every other gh command is a write (#588). An
// unquoted heredoc's `$(…)` and backticks are judged with the command carrying it.
//
// This is a small shell reader, not a full one: on doubt it refuses a write.
//
// Local windows only: with GITHUB_ACTIONS=true (claude-code-action runs project
// hooks too) it allows everything, as require-bot-token.sh does.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// ---------- Lexer ----------

const META = ' \t\n;&|()<>';

/** Index just past the `)` that closes a `$(` whose content starts at `start`. */
function substEnd(src, start) {
  let depth = 1;
  let i = start;
  const heredocs = [];
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === "'") { const j = src.indexOf("'", i + 1); i = j === -1 ? src.length : j + 1; continue; }
    if (c === '"') {
      i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === '\\') i += 2;
        else if (src[i] === '$' && src[i + 1] === '(') i = substEnd(src, i + 2);
        else i++;
      }
      i++;
      continue;
    }
    if (c === '<' && src[i + 1] === '<' && src[i + 2] !== '<') {
      const h = readHeredocOp(src, i);
      heredocs.push(h);
      i = h.end;
      continue;
    }
    if (c === '\n' && heredocs.length) { i = skipHeredocBodies(src, i + 1, heredocs); continue; }
    if (c === '#' && (i === start || /\s/.test(src[i - 1]))) {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '(') depth++;
    if (c === ')') { depth--; if (depth === 0) return i + 1; }
    i++;
  }
  return src.length + 1;
}

/**
 * Reads `<<DELIM`, `<<-'DELIM'` or `<<"DELIM"` at i. A delimiter written with a
 * quote or backslash is quoted: bash runs nothing in its body. An unquoted one's
 * body still runs `$(…)` and backticks (#588), collected into `substs` when the
 * body is skipped.
 */
function readHeredocOp(src, i) {
  let j = i + 2;
  const strip = src[j] === '-';
  if (strip) j++;
  while (src[j] === ' ' || src[j] === '\t') j++;
  let delim = '';
  let quoted = false;
  while (j < src.length && !META.includes(src[j])) {
    if (src[j] === "'" || src[j] === '"' || src[j] === '\\') quoted = true;
    else delim += src[j];
    j++;
  }
  return { delim, strip, quoted, substs: [], end: j };
}

/** The `$(…)` and backtick substitutions an unquoted heredoc body runs. */
function bodySubsts(body) {
  const substs = [];
  let i = 0;
  while (i < body.length) {
    const c = body[i];
    if (c === '\\') { i += 2; continue; } // \$ and \` stay literal in an unquoted body
    if (c === '$' && body[i + 1] === '(') {
      const end = substEnd(body, i + 2);
      substs.push(body.slice(i + 2, end - 1));
      i = end;
      continue;
    }
    if (c === '`') {
      let j = i + 1;
      while (j < body.length && body[j] !== '`') j += body[j] === '\\' ? 2 : 1;
      substs.push(body.slice(i + 1, j));
      i = j + 1;
      continue;
    }
    i++;
  }
  return substs;
}

/** Skips heredoc bodies starting at i (just after a newline); returns the index after the last delimiter line. */
function skipHeredocBodies(src, i, heredocs) {
  for (const h of heredocs) {
    const lines = [];
    while (i < src.length) {
      let end = src.indexOf('\n', i);
      if (end === -1) end = src.length;
      const line = src.slice(i, end);
      i = end + 1;
      if ((h.strip ? line.replace(/^\t+/, '') : line) === h.delim) break;
      lines.push(line);
    }
    if (!h.quoted) h.substs.push(...bodySubsts(lines.join('\n')));
  }
  heredocs.length = 0;
  return Math.min(i, src.length);
}

function readWord(src, i) {
  let raw = '';
  let text = '';
  const substs = [];
  const n = src.length;
  const subst = (from) => {
    const end = substEnd(src, from + 2);
    const inner = src.slice(from + 2, end - 1);
    substs.push(inner);
    raw += src.slice(from, end);
    text += src.slice(from, end);
    return end;
  };
  const backtick = (from) => {
    let j = from + 1;
    while (j < n && src[j] !== '`') j += src[j] === '\\' ? 2 : 1;
    substs.push(src.slice(from + 1, j));
    raw += src.slice(from, j + 1);
    text += src.slice(from, j + 1);
    return j + 1;
  };
  while (i < n) {
    const c = src[i];
    if (META.includes(c)) break;
    if (c === '\\') { text += src[i + 1] ?? ''; raw += src.slice(i, i + 2); i += 2; continue; }
    if (c === "'") {
      const j = src.indexOf("'", i + 1);
      const e = j === -1 ? n : j;
      text += src.slice(i + 1, e);
      raw += src.slice(i, e + 1);
      i = e + 1;
      continue;
    }
    if (c === '"') {
      raw += '"';
      i++;
      while (i < n && src[i] !== '"') {
        if (src[i] === '\\') { text += src[i + 1] ?? ''; raw += src.slice(i, i + 2); i += 2; continue; }
        if (src[i] === '$' && src[i + 1] === '(') { i = subst(i); continue; }
        if (src[i] === '`') { i = backtick(i); continue; }
        text += src[i];
        raw += src[i];
        i++;
      }
      raw += '"';
      i++;
      continue;
    }
    if (c === '$' && src[i + 1] === '(') { i = subst(i); continue; }
    if (c === '$' && src[i + 1] === '{') {
      const j = src.indexOf('}', i);
      const e = j === -1 ? n : j + 1;
      text += src.slice(i, e);
      raw += src.slice(i, e);
      i = e;
      continue;
    }
    if (c === '`') { i = backtick(i); continue; }
    text += c;
    raw += c;
    i++;
  }
  return { tok: { t: 'word', raw, text, substs }, end: i };
}

function lex(src) {
  const toks = [];
  const heredocs = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    if (c === '\\' && src[i + 1] === '\n') { i += 2; continue; }
    if (c === '\n') {
      toks.push({ t: 'op', v: '\n' });
      i = heredocs.length ? skipHeredocBodies(src, i + 1, heredocs) : i + 1;
      continue;
    }
    if (c === '#') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '<<' && src[i + 2] !== '<') {
      const h = readHeredocOp(src, i);
      heredocs.push(h);
      toks.push({ t: 'redir', v: '<<', heredoc: h });
      i = h.end;
      continue;
    }
    if (src.slice(i, i + 3) === '<<<') { toks.push({ t: 'redir', v: '<<<' }); i += 3; continue; }
    if (two === '&&' || two === '||' || two === ';;') { toks.push({ t: 'op', v: two === ';;' ? ';' : two }); i += 2; continue; }
    if (two === '&>' || two === '>>' || two === '>&' || two === '<&' || two === '>|') { toks.push({ t: 'redir', v: two }); i += 2; continue; }
    if (c === '|') { toks.push({ t: 'op', v: '|' }); i += src[i + 1] === '&' ? 2 : 1; continue; }
    if (';&()'.includes(c)) { toks.push({ t: 'op', v: c }); i++; continue; }
    if (c === '<' || c === '>') { toks.push({ t: 'redir', v: c }); i++; continue; }
    const fd = /^\d+(?=[<>])/.exec(src.slice(i, i + 4));
    if (fd) { i += fd[0].length; continue; }
    const w = readWord(src, i);
    toks.push(w.tok);
    i = w.end;
  }
  return toks;
}

// ---------- Parser ----------

const OPENERS = new Set(['if', 'while', 'until', 'for', 'case', 'select']);
const CLOSERS = new Set(['fi', 'done', 'esac']);
const KEYWORDS = new Set(['then', 'else', 'elif', 'do', 'fi', 'done', 'esac', 'in']);

function parse(toks) {
  let p = 0;
  const peek = () => toks[p];
  const isOp = (t, v) => t && t.t === 'op' && (v === undefined || t.v === v);
  const isWord = (t, v) => t && t.t === 'word' && (v === undefined || t.text === v);

  // stop: a function telling the list parser to end before this token.
  function list(stop) {
    const items = [];
    while (p < toks.length) {
      const t = peek();
      if (stop(t)) break;
      if (isOp(t, ';') || isOp(t, '\n') || isOp(t, '&')) { p++; continue; }
      const startP = p;
      const node = andOr(stop);
      let sep = ';';
      const s = peek();
      if (isOp(s, '&')) { sep = '&'; p++; }
      else if (isOp(s, ';') || isOp(s, '\n')) p++;
      if (node.parts.length) items.push({ node, sep });
      if (p === startP) p++; // never stall on an unexpected token
    }
    return { type: 'list', items };
  }

  function andOr(stop) {
    const parts = [];
    let op = null;
    for (;;) {
      const node = pipeline(stop);
      if (node) parts.push({ op, node });
      const t = peek();
      if (isOp(t, '&&') || isOp(t, '||')) {
        op = t.v;
        p++;
        while (isOp(peek(), '\n')) p++;
        continue;
      }
      break;
    }
    return { type: 'andor', parts };
  }

  function pipeline(stop) {
    let negate = false;
    if (isWord(peek(), '!')) { negate = true; p++; }
    const cmds = [];
    for (;;) {
      const c = command(stop);
      if (c) cmds.push(c);
      if (isOp(peek(), '|')) { p++; while (isOp(peek(), '\n')) p++; continue; }
      break;
    }
    return cmds.length ? { type: 'pipe', cmds, negate } : null;
  }

  function command(stop) {
    const t = peek();
    if (!t || stop(t)) return null;
    if (isOp(t, '(')) {
      p++;
      const body = list((x) => isOp(x, ')'));
      if (isOp(peek(), ')')) p++;
      return { type: 'group', subshell: true, body, substs: skipRedirs() };
    }
    if (isWord(t, '{')) {
      p++;
      const body = list((x) => isWord(x, '}'));
      if (isWord(peek(), '}')) p++;
      return { type: 'group', subshell: false, body, substs: skipRedirs() };
    }
    if (t.t === 'word' && OPENERS.has(t.text)) return compound();
    return simple(stop);
  }

  // Redirects after a group or compound: returns the substitutions they run.
  function skipRedirs() {
    const substs = [];
    while (peek() && peek().t === 'redir') {
      const r = toks[p++];
      // `<<DELIM` took its delimiter in the lexer: the next word isn't its target (#588).
      if (r.heredoc) { substs.push(...r.heredoc.substs); continue; }
      if (peek() && peek().t === 'word') substs.push(...toks[p++].substs);
    }
    return substs;
  }

  // if/while/until/for/case: the body's commands, keywords dropped, as one list.
  function compound() {
    let depth = 0;
    const inner = [];
    let cmdPos = true;
    let header = null; // the word that ends a for/select/case header: 'do' or 'in'
    while (p < toks.length) {
      const t = toks[p++];
      const word = t.t === 'word' ? t.text : null;
      if (header) {
        if (word === header) { header = null; cmdPos = true; inner.push({ t: 'op', v: ';' }); }
        continue;
      }
      if (word && cmdPos && OPENERS.has(word)) {
        depth++;
        if (word === 'for' || word === 'select') header = 'do';
        if (word === 'case') header = 'in';
        inner.push({ t: 'op', v: ';' });
        continue;
      }
      if (word && cmdPos && CLOSERS.has(word)) {
        depth--;
        inner.push({ t: 'op', v: ';' });
        if (depth === 0) break;
        continue;
      }
      if (word && cmdPos && KEYWORDS.has(word)) { inner.push({ t: 'op', v: ';' }); continue; }
      if (t.t === 'op' && t.v === ')') { inner.push({ t: 'op', v: ';' }); cmdPos = true; continue; } // a case pattern
      inner.push(t);
      cmdPos = t.t === 'op';
    }
    return { type: 'compound', body: parse(inner), substs: skipRedirs() };
  }

  function simple(stop) {
    const words = [];
    while (p < toks.length) {
      const t = peek();
      if (stop(t)) break;
      if (t.t === 'op') break;
      if (t.t === 'redir') {
        p++;
        // An unquoted heredoc's body runs its substitutions with this command (#588);
        // the lexer already took its delimiter, so the next word is an argument.
        if (t.heredoc) {
          words.push({ t: 'word', raw: '', text: '', substs: t.heredoc.substs, redirTarget: true });
          continue;
        }
        // A redirect target is a word; keep its substitutions, drop it from the arguments.
        if (peek() && peek().t === 'word') {
          const target = toks[p++];
          if (target.substs.length) words.push({ ...target, redirTarget: true });
        }
        continue;
      }
      if (t.t === 'word' && (t.text === '}' || (KEYWORDS.has(t.text) && words.length === 0))) break;
      words.push(t);
      p++;
    }
    return words.length ? { type: 'simple', words } : null;
  }

  return list(() => false);
}

// ---------- Judging ----------

const MINT = /^\$\(\s*node\s+(?:\S*\/)?scripts\/bot-token\.mjs(?:\s+--(?:reader|maintainer))?\s*\)$/;
// The Project Manager's review-only token (#1167): never a chesamel-bot token.
const PM_MINT = /^\$\(\s*node\s+(?:\S*\/)?scripts\/bot-token\.mjs\s+--pm-review\s*\)$/;
const VAR_REF = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/;
const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)\+?=([\s\S]*)$/;

/** What an assignment's value guarantees: 'mint', { ref }, 'literal' (non-empty, no expansion) or 'unknown'. */
function valueKind(rawValue) {
  let v = rawValue;
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
  if (MINT.test(v)) return 'mint';
  if (PM_MINT.test(v)) return 'pm-mint';
  const ref = VAR_REF.exec(v);
  if (ref) return { ref: ref[1] };
  if (v && !/[$`]/.test(v) && v !== "''" && v !== '""') return 'literal';
  return 'unknown';
}

// A variable holding the Project Manager's review token (state.pm) is never a
// chesamel-bot token (#1167), so it guarantees no bot write.
function guaranteed(kind, state) {
  if (kind === 'literal') return true;
  if (kind && typeof kind === 'object') return state.nonEmpty.has(kind.ref) && !state.pm.has(kind.ref);
  return false;
}

/** Whether `kind` is sure to hold a non-empty `--pm-review` token here (#1167). */
function pmGuaranteed(kind, state) {
  return Boolean(kind && typeof kind === 'object' && state.nonEmpty.has(kind.ref) && state.pm.has(kind.ref));
}

/** Copies whether `name` holds the review token from `kind` (#1167). */
function setPm(next, name, kind, s) {
  if (kind && typeof kind === 'object' && s.pm.has(kind.ref)) next.pm.add(name);
  else next.pm.delete(name);
}

function cloneState(s, status) {
  return { nonEmpty: new Set(s.nonEmpty), exported: new Set(s.exported), pm: new Set(s.pm), status };
}

function dedupe(states) {
  const seen = new Map();
  for (const s of states) {
    const key = `${s.status}|${[...s.nonEmpty].sort()}|${[...s.exported].sort()}|${[...s.pm].sort()}`;
    if (!seen.has(key)) seen.set(key, s);
  }
  return [...seen.values()];
}

const both = (states) => dedupe(states.flatMap((s) => [cloneState(s, 'ok'), cloneState(s, 'fail')]));

// Known reads (#588): any other gh subcommand counts as a write, so one gh adds
// later, or one missing here, is refused without a token rather than let through.
// '*' means every subcommand of that group reads.
const GH_READS = {
  pr: ['view', 'list', 'status', 'checks', 'diff'],
  issue: ['view', 'list', 'status'],
  run: ['view', 'list', 'watch', 'download'],
  workflow: ['view', 'list'],
  repo: ['view', 'list', 'clone'],
  release: ['view', 'list', 'download'],
  label: ['list'],
  search: '*',
  auth: ['status'], // `gh auth token` prints a token: always refused (#1167)
  cache: ['list'],
  secret: ['list'],
  gist: ['list', 'view'],
  ruleset: ['list', 'view'],
  variable: ['list', 'get'],
};
const GH_TOP_READS = new Set(['status', 'version', 'help', '--version', '--help']);

const API_VALUE_FLAGS = new Set(['-X', '--method', '-H', '--header', '-f', '-F', '--field', '--raw-field', '--input', '-q', '--jq', '-t', '--template', '--cache', '--hostname', '-p', '--preview']);
const API_BODY_FLAGS = new Set(['-f', '-F', '--field', '--raw-field', '--input']);

function ghApiIsWrite(args) {
  let method = null;
  let body = false;
  let endpoint = null;
  const values = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const eq = /^(--[a-z-]+)=([\s\S]*)$/.exec(a);
    const flag = eq ? eq[1] : /^-[XfFHqtp]./.test(a) ? a.slice(0, 2) : a;
    const inlineValue = eq ? eq[2] : flag !== a ? a.slice(2) : null;
    if (API_VALUE_FLAGS.has(flag)) {
      const value = inlineValue ?? args[++i] ?? '';
      if (flag === '-X' || flag === '--method') method = value.toUpperCase();
      if (API_BODY_FLAGS.has(flag)) { body = true; values.push(value); }
      continue;
    }
    if (a.startsWith('-')) continue;
    if (endpoint === null) endpoint = a;
  }
  if (method) return method !== 'GET' && method !== 'HEAD';
  if (endpoint === 'graphql') return values.some((v) => /\bmutation\b/.test(v) || v.startsWith('@')) || args.includes('--input');
  return body;
}

function ghIsWrite(args) {
  if (args.length === 0 || GH_TOP_READS.has(args[0])) return false;
  if (args[0] === 'api') return ghApiIsWrite(args.slice(1));
  // `--help` reads only as the last word: earlier it may be a flag's value
  // (`gh issue comment 1 --body --help` posts a comment).
  if (args[args.length - 1] === '--help' && args[args.length - 2]?.startsWith('-') !== true) return false;
  const reads = GH_READS[args[0]];
  if (!reads) return true;
  if (args.length === 1 || reads === '*') return false; // a bare group prints its help
  return !reads.includes(args[1]);
}

const GIT_VALUE_OPTS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env']);

/** The words after `git`, its global options skipped: is it a push? */
function gitIsPush(args) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (GIT_VALUE_OPTS.has(a)) { i++; continue; }
    if (a.startsWith('-')) continue;
    return a === 'push';
  }
  return false;
}

/**
 * #1167: the one command PM_ACCOUNT=yes may run, an approving review that names
 * its commit: `gh api --method POST repos/JagpalSinghKooner/chesamel/pulls/<n>/reviews
 * -f event=APPROVE -f commit_id=<40-hex sha>`, its options in any order, nothing else.
 */
export function isPmApproval(argv) {
  if (argv[0] !== 'api') return false;
  let method = null;
  let path = null;
  const fields = [];
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--method' || a === '-X') { if (method !== null) return false; method = argv[++i]; continue; }
    const m = /^(?:--method=|-X)(.+)$/.exec(a);
    if (m) { if (method !== null) return false; method = m[1]; continue; }
    if (a === '-f' || a === '--raw-field') { fields.push(argv[++i]); continue; }
    const f = /^(?:--raw-field=|-f)(.+)$/.exec(a);
    if (f) { fields.push(f[1]); continue; }
    if (a.startsWith('-') || path !== null) return false;
    path = a;
  }
  return method === 'POST'
    && /^\/?repos\/JagpalSinghKooner\/chesamel\/pulls\/[1-9]\d*\/reviews$/.test(path ?? '')
    && fields.length === 2
    && fields.includes('event=APPROVE')
    && fields.some((x) => /^commit_id=[0-9a-f]{40}$/.test(x ?? ''));
}

/** #1167: `gh auth token`, and `gh auth status -t`/`--show-token`, print a token. */
function printsToken(argv) {
  const i = argv.findIndex((a) => !a.startsWith('-'));
  if (argv[i] !== 'auth') return false;
  const sub = argv.slice(i + 1).find((a) => !a.startsWith('-'));
  if (sub === 'token') return true;
  return sub === 'status' && argv.some((a) => a === '-t' || a === '--show-token');
}

const WRAPPERS = new Set(['command', 'builtin', 'exec', 'nohup', 'time', 'sudo', 'nice', 'noglob', 'caffeinate']);
const SHELLS = new Set(['bash', 'sh', 'zsh']);
const base = (w) => w.split('/').pop();

// A --pm-review token in GH_TOKEN is never chesamel-bot's (#1167).
const tokenOk = (s) => s.nonEmpty.has('GH_TOKEN') && s.exported.has('GH_TOKEN') && !s.pm.has('GH_TOKEN');

export function judge(command, env = {}) {
  const refused = [];
  const initial = { nonEmpty: new Set(), exported: new Set(), pm: new Set(), status: null };
  if ('GH_TOKEN' in env && env.GH_TOKEN !== undefined) initial.exported.add('GH_TOKEN');
  if (env.GH_TOKEN) initial.nonEmpty.add('GH_TOKEN');

  function runScript(src, states) {
    return evalList(parse(lex(src)), states);
  }

  function evalList(list, states) {
    let cur = states;
    for (const { node, sep } of list.items) {
      const run = cur.map((s) => cloneState(s, null));
      const out = evalAndOr(node, run);
      cur = sep === '&' ? both(cur) : out; // a background job changes nothing here
    }
    return cur;
  }

  function evalAndOr(andor, states) {
    let cur = states;
    for (const { op, node } of andor.parts) {
      const runs = op === '&&' ? cur.filter((s) => s.status !== 'fail') : op === '||' ? cur.filter((s) => s.status === 'fail') : cur;
      const skipped = cur.filter((s) => !runs.includes(s));
      cur = dedupe(skipped.concat(runs.length ? evalPipe(node, runs) : []));
    }
    return cur;
  }

  function evalPipe(pipe, states) {
    let out;
    if (pipe.cmds.length === 1) out = evalCommand(pipe.cmds[0], states);
    else {
      for (const c of pipe.cmds) evalCommand(c, states.map((s) => cloneState(s, null)));
      out = both(states);
    }
    if (pipe.negate) out = out.map((s) => cloneState(s, s.status === 'ok' ? 'fail' : 'ok'));
    return out;
  }

  function evalCommand(cmd, states) {
    if (cmd.type === 'simple') return evalSimple(cmd.words, states);
    // Substitutions in a group's or compound's redirects (an unquoted heredoc) run first.
    for (const inner of cmd.substs ?? []) runScript(inner, states.map((s) => cloneState(s, null)));
    if (cmd.type === 'group' && cmd.subshell) {
      evalList(cmd.body, states.map((s) => cloneState(s, null)));
      return both(states);
    }
    if (cmd.type === 'group') return evalList(cmd.body, states);
    // A loop may run no times and an if may take no branch.
    const body = evalList(cmd.body, states.map((s) => cloneState(s, null)));
    return dedupe(both(states).concat(both(body)));
  }

  function childStates(states) {
    return dedupe(states.map((s) => ({
      nonEmpty: new Set([...s.nonEmpty].filter((v) => s.exported.has(v))),
      exported: new Set(s.exported),
      pm: new Set([...s.pm].filter((v) => s.exported.has(v))),
      status: null,
    })));
  }

  const pmAccount = (prefix) => prefix.PM_ACCOUNT?.text === 'yes';

  // cleared: `env -u GH_TOKEN` or `env -i` took the token away from this one command.
  function checkWrite(label, prefix, states, cleared, argv) {
    if (pmAccount(prefix)) {
      // #1167: only the one approval shape, on the review token minted in this chain.
      const kind = prefix.GH_TOKEN ? valueKind(prefix.GH_TOKEN.raw) : { ref: 'GH_TOKEN' };
      const token = !cleared && states.every((s) => pmGuaranteed(kind, s) && (prefix.GH_TOKEN || s.exported.has('GH_TOKEN')));
      if (!(isPmApproval(argv) && token)) refused.push(`PM_ACCOUNT=yes ${label}`);
      return;
    }
    const kind = prefix.GH_TOKEN ? valueKind(prefix.GH_TOKEN.raw) : null;
    const bad = kind ? states.some((s) => !guaranteed(kind, s)) : cleared || states.some((s) => !tokenOk(s));
    if (bad) refused.push(label.length > 60 ? `${label.slice(0, 57)}...` : label);
  }

  function evalSimple(words, states) {
    // Command substitutions run first, in a subshell, with this point's states.
    for (const w of words) for (const inner of w.substs) runScript(inner, states.map((s) => cloneState(s, null)));
    const args = words.filter((w) => !w.redirTarget);

    const prefix = {};
    let i = 0;
    const assigns = [];
    for (; i < args.length; i++) {
      const m = ASSIGN.exec(args[i].raw);
      if (!m) break;
      const value = { raw: m[2], text: args[i].text.slice(m[1].length + 1) };
      prefix[m[1]] = value;
      assigns.push([m[1], value]);
    }
    let rest = args.slice(i);

    if (rest.length === 0) {
      // Plain assignments: the status is the last substitution's.
      const ok = [];
      const fail = [];
      const hasSubst = assigns.some(([, v]) => /\$\(|`/.test(v.raw));
      for (const s of states) {
        const good = cloneState(s, 'ok');
        const bad = cloneState(s, 'fail');
        for (const [name, v] of assigns) {
          const kind = valueKind(v.raw);
          if (kind === 'mint' || kind === 'pm-mint' || guaranteed(kind, s) || pmGuaranteed(kind, s)) good.nonEmpty.add(name);
          else good.nonEmpty.delete(name);
          if (guaranteed(kind, s) || pmGuaranteed(kind, s)) bad.nonEmpty.add(name);
          else bad.nonEmpty.delete(name);
          if (kind === 'pm-mint') good.pm.add(name);
          else setPm(good, name, kind, s);
          setPm(bad, name, kind, s);
        }
        ok.push(good);
        if (hasSubst) fail.push(bad);
      }
      return dedupe(ok.concat(fail));
    }

    // Wrappers: env, timeout, xargs and the like run the command that follows.
    let cleared = false;
    for (;;) {
      const name = base(rest[0].text);
      if (name === 'env') {
        let j = 1;
        for (; j < rest.length; j++) {
          const a = rest[j].text;
          const m = ASSIGN.exec(rest[j].raw);
          if (m) { prefix[m[1]] = { raw: m[2], text: rest[j].text.slice(m[1].length + 1) }; continue; }
          const unset = a === '-u' || a === '--unset' ? rest[++j]?.text : /^(?:-u|--unset=)(.+)$/.exec(a)?.[1];
          if (unset !== undefined) {
            if (unset === 'GH_TOKEN') { cleared = true; delete prefix.GH_TOKEN; }
            continue;
          }
          if (a === '-i' || a === '-' || a === '--ignore-environment') {
            cleared = true;
            delete prefix.GH_TOKEN; // PM_ACCOUNT is the hook's marker, never read by the command
            continue;
          }
          if (a.startsWith('-')) continue;
          break;
        }
        rest = rest.slice(j);
      } else if (name === 'xargs' || name === 'timeout' || name === 'parallel') {
        const k = rest.findIndex((w, idx) => idx > 0 && ['gh', 'git', 'bash', 'sh', 'zsh'].includes(base(w.text)));
        rest = k === -1 ? [] : rest.slice(k);
      } else if (WRAPPERS.has(name)) {
        let j = 1;
        while (j < rest.length && rest[j].text.startsWith('-')) j++;
        rest = rest.slice(j);
      } else break;
      if (rest.length === 0) return both(states);
    }

    const name = base(rest[0].text);
    const argv = rest.slice(1).map((w) => w.text);

    if (name === 'export') {
      return dedupe(states.map((s) => {
        const next = cloneState(s, 'ok');
        for (const w of rest.slice(1)) {
          const m = ASSIGN.exec(w.raw);
          if (m) {
            const kind = valueKind(m[2]);
            if (guaranteed(kind, s) || pmGuaranteed(kind, s)) next.nonEmpty.add(m[1]);
            else next.nonEmpty.delete(m[1]); // export hides a failed $(…)
            setPm(next, m[1], kind, s);
            next.exported.add(m[1]);
          } else if (!w.text.startsWith('-')) next.exported.add(w.text);
        }
        return next;
      }));
    }
    if (name === 'unset') {
      return dedupe(states.map((s) => {
        const next = cloneState(s, 'ok');
        for (const a of argv) { next.nonEmpty.delete(a); next.exported.delete(a); next.pm.delete(a); }
        return next;
      }));
    }
    if (name === 'exit' || name === 'return') return [];
    if (name === '[' || name === 'test' || name === '[[') {
      const a = argv.filter((x) => x !== ']' && x !== ']]');
      let v = null;
      const ref = (x) => VAR_REF.exec(x)?.[1] ?? null;
      const len = (x) => /^\$\{#([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(x)?.[1] ?? null;
      if (a.length === 2 && a[0] === '-n') v = ref(a[1]);
      else if (a.length === 1) v = ref(a[0]);
      else if (a.length === 3 && len(a[0]) && /^\d+$/.test(a[2])) {
        const k = Number(a[2]);
        if ((a[1] === '-gt' && k >= 0) || (a[1] === '-ge' && k >= 1) || (a[1] === '-ne' && k === 0)) v = len(a[0]);
      }
      return dedupe(states.flatMap((s) => {
        const good = cloneState(s, 'ok');
        if (v) good.nonEmpty.add(v);
        return [good, cloneState(s, 'fail')];
      }));
    }
    if (name === 'eval') return runScript(argv.join(' '), states);
    if (SHELLS.has(name)) {
      const k = argv.findIndex((x) => /^-[a-z]*c[a-z]*$/.test(x));
      if (k !== -1 && argv[k + 1] !== undefined) {
        const child = childStates(states).map((s) => {
          for (const [n, v] of Object.entries(prefix)) {
            const kind = valueKind(v.raw);
            if (guaranteed(kind, s) || pmGuaranteed(kind, s)) s.nonEmpty.add(n);
            else s.nonEmpty.delete(n);
            setPm(s, n, kind, s);
            s.exported.add(n);
          }
          return s;
        });
        runScript(argv[k + 1], child);
      }
      return both(states);
    }
    if (name === 'gh' && printsToken(argv)) refused.push(`gh auth ${argv[1] ?? ''}`.trim());
    else if (name === 'gh' && ghIsWrite(argv)) checkWrite(`gh ${argv.slice(0, 2).join(' ')}`, prefix, states, cleared, argv);
    // Every push names its token in the URL (#572); PM_ACCOUNT=yes no longer passes one (#1167).
    if (name === 'git' && gitIsPush(argv) && !argv.some((a) => a.includes('x-access-token:'))) {
      refused.push(pmAccount(prefix) ? 'PM_ACCOUNT=yes git push' : 'git push');
    }
    return both(states);
  }

  try {
    runScript(command, [initial]);
  } catch {
    // On a command this reader can't follow, refuse only what looks like a write without a token.
    if (/(^|[^\w.-])git\s/.test(command) && /\bpush\b/.test(command)) refused.push('a command this check could not read');
    else if (!env.GH_TOKEN && /(^|[^\w.-])gh\s/.test(command)) refused.push('a command this check could not read');
  }
  return [...new Set(refused)];
}

const PM_LINE = `PM_ACCOUNT=yes passes one command only (#1167): the Project Manager's approval of a pull request they named in this chat, at the head shown to them, on their review token:
  T=$(node scripts/bot-token.mjs --pm-review) && [ -n "$T" ] && PM_ACCOUNT=yes GH_TOKEN=$T gh api --method POST repos/JagpalSinghKooner/chesamel/pulls/<n>/reviews -f event=APPROVE -f commit_id=<40-hex sha>
Then post a chesamel-bot note on the pull request: "Approved as the Project Manager after their yes in chat, head <sha>". Never merge as them; auto-merge merges. Away from the laptop, their #web-pm Approve does the same job.`;

function message(refused) {
  const pushes = refused.filter((r) => r === 'git push');
  const prints = refused.filter((r) => r.startsWith('gh auth'));
  const writes = refused.filter((r) => r !== 'git push' && !r.startsWith('gh auth'));
  const parts = [];
  if (prints.length) {
    parts.push(`Blocked (#1167): ${prints.map((r) => `\`${r}\``).join(', ')} prints a GitHub token, the Project Manager's own login's. Never print or copy it.`);
  }
  if (writes.length) {
    parts.push(`Blocked (#446): ${writes.map((r) => `\`${r}\``).join(', ')} writes to GitHub, but no chesamel-bot token is sure to be set when it runs, so gh would fall back to the Project Manager's own login.

Mint the token in the same && chain, refusing an empty one:
  T=$(node scripts/bot-token.mjs) && [ -n "$T" ] && export GH_TOKEN=$T && gh …
(--maintainer for workflow files). \`export GH_TOKEN=$(node scripts/bot-token.mjs)\` and \`GH_TOKEN=$(node scripts/bot-token.mjs) gh …\` don't stop on a failed mint, and a newline or ; after the mint doesn't either.`);
  }
  if (pushes.length) {
    parts.push(`Blocked (#572): \`git push\` signs in with the Keychain's stored login, not GH_TOKEN, so every push names its token in the URL:
  T=$(node scripts/bot-token.mjs) && [ -n "$T" ] && git push "https://x-access-token:$T@github.com/JagpalSinghKooner/chesamel.git" HEAD:refs/heads/<branch>
(--maintainer for workflow files).`);
  }
  parts.push(PM_LINE);
  return parts.join('\n\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.GITHUB_ACTIONS === 'true') process.exit(0);
  const refused = judge(readFileSync(0, 'utf8'), process.env);
  if (refused.length) {
    process.stderr.write(message(refused) + '\n');
    process.exit(2);
  }
}
