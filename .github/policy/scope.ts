// Role scope (#95): which files, and which fields inside content files, a
// pull request's Role may change, from site-agents/scopes.json. Plain logic,
// no network: run.ts fetches the files' text through the API, and this reads
// it as data with frontmatter.ts, never running anything from the pull
// request.

import { isDeepStrictEqual } from 'node:util';
import { splitFrontmatter, type Yaml } from './frontmatter.ts';
import type { ChangedFile, FileStatus } from './policy.ts';

export interface RoleScopeRules {
  files: string[];
  except?: string[];
  /** Globs the Role may only add a file under, never change, rename or delete one (#173). They win over files and except. */
  addOnly?: string[];
  fields: string[];
}

export interface Scopes {
  contentFiles: string[];
  fieldGroups: Record<string, string[]>;
  roles: Record<string, RoleScopeRules>;
}

export interface ScopeInput {
  scopes: Scopes;
  /** The ticket the pull request names, or null. */
  ticket: number | null;
  /** The ticket's one `role:` label, without `role:`, or null. */
  role: string | null;
  /** Why the ticket or Role couldn't be told, when it couldn't. */
  problem?: string;
  /** Each changed content file's text on the merge base and the head (absent when the file doesn't exist there; null when it couldn't be fetched). */
  contents: Record<string, { base?: string | null; head?: string | null }>;
}

/** A glob as a regular expression over `sep`-separated segments: `*` is one segment's characters, `**` any number of segments. */
export function globRegExp(pattern: string, sep: '/' | '.'): RegExp {
  const s = sep === '/' ? '/' : '\\.';
  const notSep = sep === '/' ? '[^/]*' : '[^.]*';
  const parts = pattern.split(sep);
  let re = '';
  parts.forEach((p, i) => {
    const last = i === parts.length - 1;
    if (p === '**') {
      // Any number of segments, including none, with its separator.
      re += last ? (i === 0 ? '.*' : `(?:${s}.*)?`) : i === 0 ? `(?:.*${s})?` : `(?:${s}.*)?${s}`;
      return;
    }
    const seg = p
      .split('*')
      .map((x) => x.replace(/[.+?^${}()|[\]\\/]/g, '\\$&'))
      .join(notSep);
    const prevDouble = i > 0 && parts[i - 1] === '**';
    re += i === 0 || prevDouble ? seg : s + seg;
  });
  return new RegExp(`^${re}$`);
}

const matchesAny = (value: string, patterns: string[], sep: '/' | '.') => patterns.some((p) => globRegExp(p, sep).test(value));

export const isContentFile = (path: string, scopes: Scopes) => matchesAny(path, scopes.contentFiles, '/');

/** A Role's field patterns with `@group` names expanded. */
export function roleFields(scopes: Scopes, role: string): string[] {
  return (scopes.roles[role]?.fields ?? []).flatMap((f) => (f.startsWith('@') ? (scopes.fieldGroups[f.slice(1)] ?? []) : [f]));
}

export function roleMayTouchFile(scopes: Scopes, role: string, path: string, status?: FileStatus): boolean {
  const r = scopes.roles[role];
  if (!r) return false;
  if (matchesAny(path, r.addOnly ?? [], '/')) return status === 'added';
  return matchesAny(path, r.files, '/') && !matchesAny(path, r.except ?? [], '/');
}

type Obj = { [key: string]: Yaml };
const isObj = (v: Yaml | undefined): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const join = (path: string, key: string | number) => (path ? `${path}.${key}` : String(key));

/** Every scalar's path in a value: each field a new value brings or an old one takes away. */
function leaves(v: Yaml | undefined, path: string, out: Set<string>) {
  if (v === undefined) return;
  if (Array.isArray(v)) v.forEach((x, i) => leaves(x, join(path, i), out));
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) leaves(x, join(path, k), out);
  else out.add(path);
}

function diff(a: Yaml | undefined, b: Yaml | undefined, path: string, out: Set<string>) {
  if (isDeepStrictEqual(a, b)) return;
  if (path === 'sections' && Array.isArray(a) && Array.isArray(b)) return diffSections(a, b, out);
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) diff(a[i], b[i], join(path, i), out);
  } else if (isObj(a) && isObj(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], join(path, k), out);
  } else {
    leaves(a, path, out);
    leaves(b, path, out);
  }
}

const sectionType = (s: Yaml) => (isObj(s) ? s.type : undefined);

/**
 * Sections are matched by content, so moving one counts only as `sections`
 * (adding, removing or reordering Sections, a design change) and not as a
 * change to every field after it. An unmatched Section pairs with an unmatched
 * one of the same type, in order, and its fields are compared; any left over
 * was added or removed whole.
 */
function diffSections(before: Yaml[], after: Yaml[], out: Set<string>) {
  const used = new Set<number>();
  const pairOf = new Map<number, number>(); // after index -> before index
  after.forEach((s, i) => {
    const j = before.findIndex((b, k) => !used.has(k) && isDeepStrictEqual(b, s));
    if (j >= 0) {
      used.add(j);
      pairOf.set(i, j);
    }
  });
  after.forEach((s, i) => {
    if (pairOf.has(i)) return;
    const j = before.findIndex((b, k) => !used.has(k) && sectionType(b) === sectionType(s));
    if (j >= 0) {
      used.add(j);
      pairOf.set(i, j);
      diff(before[j], s, `sections.${i}`, out);
    } else {
      leaves(s, `sections.${i}`, out);
    }
  });
  before.forEach((b, k) => {
    if (!used.has(k)) leaves(b, `sections.${k}`, out);
  });
  const moved = before.length !== after.length || [...pairOf].some(([i, j]) => i !== j);
  if (moved) out.add('sections');
}

/** The fields a change to a content file touches: frontmatter paths, `body` and `sections`. */
export function changedFields(base: string | undefined, head: string | undefined): string[] {
  const a = base === undefined ? { data: {}, body: '' } : splitFrontmatter(base);
  const b = head === undefined ? { data: {}, body: '' } : splitFrontmatter(head);
  const out = new Set<string>();
  diff(a.data, b.data, '', out);
  if (a.body !== b.body) out.add('body');
  return [...out].sort();
}

/** Each file, and each field inside a content file, that falls outside the Role's scope. Empty when all is in scope. */
export function outOfScope(files: ChangedFile[], input: ScopeInput): string[] {
  const { scopes, role } = input;
  if (input.problem) return [input.problem];
  if (input.ticket === null) return ['no ticket: the body has no Ticket: #<n> line and the branch is not <n>-slug'];
  if (!role) return [`#${input.ticket} has no single role: label`];
  if (!scopes.roles[role]) return [`role:${role} is not in site-agents/scopes.json`];
  const allowed = roleFields(scopes, role);
  const out: string[] = [];
  for (const f of files) {
    const paths = [f.filename, f.previous_filename].filter((p): p is string => !!p);
    const content = paths.some((p) => isContentFile(p, scopes));
    if (!paths.every((p) => roleMayTouchFile(scopes, role, p, f.status))) {
      out.push(f.filename);
      continue;
    }
    if (!content) continue;
    if (f.status === 'removed' || f.status === 'renamed') {
      out.push(`${f.filename} (a content file ${f.status === 'removed' ? 'deleted' : 'renamed'})`);
      continue;
    }
    const text = input.contents[f.filename];
    if (!text || text.head === null || text.base === null) {
      out.push(`${f.filename} (could not be fetched)`);
      continue;
    }
    let fields: string[];
    try {
      fields = changedFields(text.base, text.head);
    } catch (err) {
      out.push(`${f.filename} (its frontmatter could not be read: ${(err as Error).message})`);
      continue;
    }
    const outside = fields.filter((field) => !matchesAny(field, allowed, '.'));
    if (outside.length) out.push(`${f.filename}: ${outside.join(', ')}`);
  }
  return out;
}

/** `Ticket: #<n>` in the body, else the `<n>-slug` branch; the same rule as .github/agents/engine.ts. Null when the two disagree. */
export function ticketOf(body: string, branch: string): { ticket: number | null; problem?: string } {
  const named = body.match(/^Ticket:\s*#(\d+)\b/m)?.[1];
  const fromBranch = branch.match(/^(\d+)-/)?.[1];
  if (named && fromBranch && named !== fromBranch) {
    return { ticket: null, problem: `the body names #${named} but the branch names #${fromBranch}` };
  }
  const n = named ?? fromBranch;
  return { ticket: n ? Number(n) : null };
}
