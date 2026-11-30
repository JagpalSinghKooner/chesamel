// Reads a content file's frontmatter as data, for Role scope (#95). The
// `Policy check` runs without `npm install` (#16), so this is a small YAML
// reader covering what src/content uses: block mappings and sequences, flow
// `{ }` and `[ ]`, plain, single- and double-quoted scalars, comments, and
// plain or quoted scalars folded over several lines. Anything else (block
// scalars, anchors, tags, a flow collection over several lines) throws, and
// the check then waits for the Project Manager rather than guess.
// tests/role-scope.spec.ts checks it gives the same data as the `yaml`
// package on every content file in the repo.

export type Yaml = null | boolean | number | string | Yaml[] | { [key: string]: Yaml };

export class FrontmatterError extends Error {}

const fail = (why: string, line?: number): never => {
  throw new FrontmatterError(line === undefined ? why : `line ${line + 1}: ${why}`);
};

/** The frontmatter's data and the Markdown body. A file without frontmatter has empty data. */
export function splitFrontmatter(text: string): { data: { [key: string]: Yaml }; body: string } {
  const src = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const m = src.match(/^---\n([\s\S]*?\n)?---[ \t]*(\n|$)/);
  if (!m) return { data: {}, body: src };
  const data = parseYaml(m[1] ?? '');
  if (data !== null && (typeof data !== 'object' || Array.isArray(data))) fail('frontmatter is not a mapping');
  return { data: (data ?? {}) as { [key: string]: Yaml }, body: src.slice(m[0].length) };
}

interface Line {
  n: number;
  indent: number;
  text: string; // without indent or comment
}

/** Strips a comment: `#` at the start or after whitespace, outside quotes. */
function stripComment(s: string): string {
  let quote: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (quote === '"' && c === '\\') i++;
      else if (c === quote) {
        if (quote === "'" && s[i + 1] === "'") i++;
        else quote = null;
      }
    } else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) {
      return s.slice(0, i).trimEnd();
    } else if ((c === '"' || c === "'") && (i === 0 || /[\s,[{:]/.test(s[i - 1]))) {
      quote = c;
    }
  }
  return s.trimEnd();
}

export function parseYaml(src: string): Yaml {
  const raw = src.split('\n');
  const lines: Line[] = [];
  raw.forEach((l, n) => {
    if (/^\s*%|^---|^\.\.\./.test(l)) fail('directives and document markers are not supported', n);
    if (/^\t/.test(l)) fail('tab indentation', n);
    const indent = l.match(/^ */)![0].length;
    const text = stripComment(l.slice(indent));
    lines.push({ n, indent, text });
  });
  const p = new BlockParser(lines);
  const value = p.block(-1);
  p.skipBlank();
  if (p.i < lines.length) fail('unexpected content', lines[p.i].n);
  return value;
}

class BlockParser {
  i = 0;
  lines: Line[];
  constructor(lines: Line[]) {
    this.lines = lines;
  }

  skipBlank() {
    while (this.i < this.lines.length && this.lines[this.i].text === '') this.i++;
  }

  /** The block nested under a parent at `parentIndent`, or null if there is none. */
  block(parentIndent: number, allowSameIndentSeq = false): Yaml {
    this.skipBlank();
    const line = this.lines[this.i];
    if (!line) return null;
    const isSeq = /^-( |$)/.test(line.text);
    if (line.indent > parentIndent || (allowSameIndentSeq && isSeq && line.indent === parentIndent)) {
      return isSeq ? this.sequence(line.indent) : this.mapping(line.indent);
    }
    return null;
  }

  sequence(indent: number): Yaml[] {
    const out: Yaml[] = [];
    for (;;) {
      this.skipBlank();
      const line = this.lines[this.i];
      if (!line || line.indent < indent) break;
      if (line.indent > indent) fail('unexpected indentation', line.n);
      if (!/^-( |$)/.test(line.text)) break;
      const rest = line.text.slice(1).trimStart();
      const col = indent + (line.text.length - rest.length);
      if (rest === '') {
        this.i++;
        out.push(this.block(indent));
      } else if (/^-( |$)/.test(rest)) {
        fail('a sequence inside a sequence on one line is not supported', line.n);
      } else if (splitKey(rest)) {
        // `- key: value` starts a mapping whose keys sit at the column after "- ".
        this.lines[this.i] = { n: line.n, indent: col, text: rest };
        out.push(this.mapping(col));
      } else {
        out.push(this.inlineValue(rest, indent, line.n));
      }
    }
    return out;
  }

  mapping(indent: number): { [key: string]: Yaml } {
    const out: { [key: string]: Yaml } = {};
    for (;;) {
      this.skipBlank();
      const line = this.lines[this.i];
      if (!line || line.indent < indent) break;
      if (line.indent > indent) fail('unexpected indentation', line.n);
      if (/^-( |$)/.test(line.text)) break;
      const kv = splitKey(line.text);
      if (!kv) fail('expected `key: value`', line.n);
      const key = keyString(kv!.key, line.n);
      if (key in out) fail(`duplicate key ${key}`, line.n);
      if (kv!.value === '') {
        this.i++;
        out[key] = this.block(indent, true);
      } else {
        out[key] = this.inlineValue(kv!.value, indent, line.n);
      }
    }
    return out;
  }

  /** A value on the key's line, folded with any more-indented lines after it. */
  inlineValue(first: string, parentIndent: number, n: number): Yaml {
    this.i++;
    if (/^[&*!|>]/.test(first)) fail('anchors, aliases, tags and block scalars are not supported', n);
    if (first[0] === '[' || first[0] === '{') {
      const value = parseFlow(first, n);
      const next = this.lines[this.i];
      if (next && next.text !== '' && next.indent > parentIndent) fail('a flow collection over several lines is not supported', n);
      return value;
    }
    const parts = [first];
    const blanks: number[] = [0];
    for (;;) {
      let j = this.i;
      let blank = 0;
      while (j < this.lines.length && this.lines[j].text === '' ) {
        blank++;
        j++;
      }
      const next = this.lines[j];
      if (!next || next.indent <= parentIndent) break;
      parts.push(next.text);
      blanks.push(blank);
      this.i = j + 1;
    }
    if (parts.length === 1) return first[0] === '"' || first[0] === "'" ? quoted(first, n, true) : plain(first);
    // Fold: a line break is a space, each blank line a newline.
    const joined = parts.reduce((acc, p, k) => (k === 0 ? p : acc + (blanks[k] ? '\n'.repeat(blanks[k]) : ' ') + p), '');
    if (first[0] === '"' || first[0] === "'") return quoted(joined, n, true);
    if (/: |\s#/.test(parts.slice(1).join(' '))) fail('a folded plain scalar with a `: ` or comment', n);
    return joined;
  }
}

/** `key: value` with a plain or quoted key, or null if the text is not one. */
function splitKey(text: string): { key: string; value: string } | null {
  if (text[0] === '"' || text[0] === "'") {
    const end = quotedEnd(text, 0);
    if (end < 0) return null;
    const after = text.slice(end + 1);
    const m = after.match(/^\s*:(\s+|$)/);
    return m ? { key: text.slice(0, end + 1), value: after.slice(m[0].length).trim() } : null;
  }
  if (/^[[{]/.test(text)) return null;
  const m = text.match(/^(.*?):(\s+|$)/);
  if (!m || m[1].trim() === '') return null;
  return { key: m[1].trimEnd(), value: text.slice(m[0].length).trim() };
}

function keyString(raw: string, n: number): string {
  const v = raw[0] === '"' || raw[0] === "'" ? quoted(raw, n, true) : plain(raw);
  if (v !== null && typeof v === 'object') fail('a collection as a key', n);
  return String(v === null ? '' : v);
}

/** Index of the closing quote of the quoted scalar starting at `start`, or -1. */
function quotedEnd(s: string, start: number): number {
  const q = s[start];
  for (let i = start + 1; i < s.length; i++) {
    if (q === '"' && s[i] === '\\') i++;
    else if (s[i] === q) {
      if (q === "'" && s[i + 1] === "'") i++;
      else return i;
    }
  }
  return -1;
}

const ESCAPES: Record<string, string> = {
  '0': '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b',
  ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0', L: ' ', P: ' ',
};

/** A quoted scalar; `whole` means nothing may follow its closing quote. */
function quoted(s: string, n: number, whole: boolean): string {
  const end = quotedEnd(s, 0);
  if (end < 0) fail('unterminated quoted scalar', n);
  if (whole && s.slice(end + 1).trim() !== '') fail('text after a quoted scalar', n);
  const inner = s.slice(1, end);
  if (s[0] === "'") return inner.replace(/''/g, "'");
  let out = '';
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c !== '\\') {
      out += c;
      continue;
    }
    const e = inner[++i];
    if (e in ESCAPES) out += ESCAPES[e];
    else if (e === 'x' || e === 'u' || e === 'U') {
      const len = e === 'x' ? 2 : e === 'u' ? 4 : 8;
      const hex = inner.slice(i + 1, i + 1 + len);
      if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length !== len) fail('bad escape', n);
      out += String.fromCodePoint(parseInt(hex, 16));
      i += len;
    } else fail(`unknown escape \\${e}`, n);
  }
  return out;
}

/** A plain scalar resolved by YAML 1.2's core schema, as the `yaml` package does. */
function plain(s: string): Yaml {
  const v = s.trim();
  if (/^(~|null|Null|NULL)?$/.test(v)) return null;
  if (/^(true|True|TRUE)$/.test(v)) return true;
  if (/^(false|False|FALSE)$/.test(v)) return false;
  if (/^[-+]?[0-9]+$/.test(v)) return Number(v);
  if (/^0o[0-7]+$/.test(v)) return parseInt(v.slice(2), 8);
  if (/^0x[0-9a-fA-F]+$/.test(v)) return parseInt(v.slice(2), 16);
  if (/^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/.test(v)) return Number(v);
  if (/^[-+]?\.(inf|Inf|INF)$/.test(v)) return v[0] === '-' ? -Infinity : Infinity;
  if (/^\.(nan|NaN|NAN)$/.test(v)) return NaN;
  if (/^[&*!|>%@`]/.test(v)) fail(`unsupported plain scalar ${v.slice(0, 20)}`);
  return v;
}

/** A flow collection that opens and closes on one line. */
function parseFlow(text: string, n: number): Yaml {
  let i = 0;
  const ws = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };
  const flowPlain = (inMap: boolean): string => {
    const start = i;
    while (i < text.length) {
      const c = text[i];
      if (c === ',' || c === '[' || c === ']' || c === '{' || c === '}') break;
      if (c === ':' && (i + 1 >= text.length || /[\s,[\]{}]/.test(text[i + 1]))) break;
      if (c === '#' && /\s/.test(text[i - 1] ?? '')) fail('a comment inside a flow collection', n);
      i++;
    }
    void inMap;
    return text.slice(start, i).trim();
  };
  const scalarOrNode = (inMap: boolean): Yaml => {
    ws();
    const c = text[i];
    if (c === '{') return map();
    if (c === '[') return seq();
    if (c === '"' || c === "'") {
      const end = quotedEnd(text, i);
      if (end < 0) fail('unterminated quoted scalar', n);
      const v = quoted(text.slice(i, end + 1), n, true);
      i = end + 1;
      return v;
    }
    if (c && /[&*!|>%@`]/.test(c)) fail('anchors, aliases and tags are not supported', n);
    return plain(flowPlain(inMap));
  };
  const entry = (inMap: boolean): [Yaml, Yaml, boolean] => {
    const key = scalarOrNode(inMap);
    ws();
    if (text[i] === ':') {
      i++;
      ws();
      if (text[i] === ',' || text[i] === '}' || text[i] === ']') return [key, null, true];
      return [key, scalarOrNode(inMap), true];
    }
    return [key, null, false];
  };
  const map = (): Yaml => {
    i++; // {
    const out: { [key: string]: Yaml } = {};
    for (;;) {
      ws();
      if (text[i] === '}') {
        i++;
        return out;
      }
      const [k, v] = entry(true);
      if (k !== null && typeof k === 'object') fail('a collection as a key', n);
      const key = String(k === null ? '' : k);
      if (key in out) fail(`duplicate key ${key}`, n);
      out[key] = v;
      ws();
      if (text[i] === ',') i++;
      else if (text[i] !== '}') fail('expected `,` or `}`', n);
    }
  };
  const seq = (): Yaml => {
    i++; // [
    const out: Yaml[] = [];
    for (;;) {
      ws();
      if (text[i] === ']') {
        i++;
        return out;
      }
      const [k, v, pair] = entry(false);
      if (pair) {
        if (k !== null && typeof k === 'object') fail('a collection as a key', n);
        out.push({ [String(k === null ? '' : k)]: v });
      } else out.push(k);
      ws();
      if (text[i] === ',') i++;
      else if (text[i] !== ']') fail('expected `,` or `]`', n);
    }
  };
  const value = scalarOrNode(false);
  ws();
  if (i !== text.length) fail('text after a flow collection, or one over several lines', n);
  return value;
}
