import { parse } from 'yaml';

// #981: #975 made .github/agents/slack-approval.ts import ../policy/slack-approved.ts.
// Every test ran with the whole repository, so all passed, but the Agent
// review's Verdict job checks out .github/agents alone, and every Verdict then
// crashed with ERR_MODULE_NOT_FOUND (#979). This module reads each workflow job
// that has a sparse-checkout, finds the scripts its steps run with `node`, and
// follows each one's imports (static, dynamic and re-exports; `import type`
// is erased, so it isn't followed), failing when one reaches a file outside
// what the job checked out before that step. A package import (not `node:`)
// needs an `npm ci` or `npm install` step before it. Static only: nothing is
// run and nothing is fetched (Settled decisions on #981).
//
// #986: with `check: 'reads'` it checks, instead of the imports, the files
// each loaded script reads at run time by a literal path (`readFileSync` or
// `readFile`, or a local wrapper of either called with a literal, as the
// context scripts' `file('site-agents/…')`), from the step's working
// directory: .github/policy/people.json read by a job that checked out
// .github/agents alone would crash it the same way. A path built at run time
// (a variable, `${…}`) isn't followed.

/** The tracked files and a reader for one: the tree a checkout gives. */
export interface Tree {
  tracked: ReadonlySet<string>;
  read(path: string): string | null;
}

interface Checkout {
  /** Where it lands in the workspace, '' for the workspace itself. */
  path: string;
  /** The sparse-checkout lines, or null for the whole repository. */
  sparse: string[] | null;
  cone: boolean;
}

export interface Options {
  /** What to check: the imports (#981, the default) or the files read at run time (#986). */
  check?: 'imports' | 'reads';
}

export interface Analysis {
  /** Jobs with a sparse-checkout. */
  jobs: number;
  /** Scripts those jobs run with `node`, step by step. */
  scripts: number;
  problems: string[];
}

const CHECKOUT = /^actions\/checkout@/;
const INSTALL = /\bnpm\s+(ci|install|i)\b/;
const SCRIPT_EXT = /\.(ts|mts|cts|js|mjs|cjs)$/;

function join(dir: string, rel: string): string {
  const out = dir ? dir.split('/') : [];
  for (const part of rel.split('/')) {
    if (part === '..') out.pop();
    else if (part !== '.' && part !== '') out.push(part);
  }
  return out.join('/');
}

const dirname = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const clean = (p: string) => join('', p);

function lines(value: unknown): string[] {
  return String(value ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
}

function checkoutOf(step: Record<string, unknown>): Checkout | null {
  if (typeof step.uses !== 'string' || !CHECKOUT.test(step.uses)) return null;
  const w = (step.with ?? {}) as Record<string, unknown>;
  const sparse = w['sparse-checkout'] === undefined ? null : lines(w['sparse-checkout']);
  const cone = String(w['sparse-checkout-cone-mode'] ?? 'true') !== 'false';
  return { path: clean(String(w.path ?? '')), sparse: sparse && sparse.length ? sparse : null, cone };
}

/** Whether a sparse checkout's lines bring `file` (a path in the repository). */
export function sparseCovers(sparse: string[] | null, cone: boolean, file: string): boolean {
  if (!sparse) return true;
  if (cone) {
    // Cone mode: every file under a listed folder, and the files directly in
    // the root and in each folder above a listed one.
    const dir = dirname(file);
    return sparse.some((raw) => {
      const d = clean(raw);
      return file.startsWith(`${d}/`) || dir === '' || d === dir || d.startsWith(`${dir}/`);
    });
  }
  // Non-cone: gitignore-style patterns; a plain path brings itself or its folder.
  return sparse.some((raw) => {
    const p = clean(raw.replace(/^\//, ''));
    if (!/[*?[]/.test(p)) return file === p || file.startsWith(`${p}/`);
    const re = p.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*\*/g, '\0').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\0/g, '.*');
    return new RegExp(`^${re}(/.*)?$`).test(file);
  });
}

// A script's text with its comment lines dropped: only whole lines, so a `/*`
// inside a string ('.github/**/*.ts') never hides code.
const code = (source: string) =>
  source
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l))
    .join('\n');

/** The imports a script's text loads when run: static, dynamic and re-exports, never `import type`. */
export function importsOf(source: string): string[] {
  const text = code(source);
  const out: string[] = [];
  for (const m of text.matchAll(/^[ \t]*(?:import|export)\b(?!\s*\()([^;'"`]*?)\bfrom\s*(['"])([^'"]+)\2/gm)) {
    if (/^\s*type\s+[{*\w]/.test(m[1])) continue;
    out.push(m[3]);
  }
  for (const m of text.matchAll(/^[ \t]*import\s*(['"])([^'"]+)\1/gm)) out.push(m[2]);
  for (const m of text.matchAll(/\bimport\(\s*(['"])([^'"]+)\1\s*\)/g)) out.push(m[2]);
  return out;
}

/**
 * The paths a script's text reads at run time by a literal: `readFileSync('…')`
 * and `readFile('…')` (a template with no `${…}` counts), and a call with a
 * literal of a local function that hands its first parameter to either
 * (`const file = (path: string) => readFileSync(path, 'utf8')`). Relative to
 * the process's working directory, as Node reads them.
 */
export function readsOf(source: string): string[] {
  const text = code(source);
  const literal = `(['"\`])([^'"\`$]+)\\1`;
  const callees = ['readFileSync', 'readFile'];
  const wrappers = [
    /\b(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?\(\s*(\w+)[^)]*\)[^=\n]*=>[^\n]*?\b(?:readFileSync|readFile)\(\s*\2\b/g,
    /\bfunction\s+(\w+)\s*\(\s*(\w+)[^)]*\)[^{]*\{[^}]*?\b(?:readFileSync|readFile)\(\s*\2\b/g,
  ];
  for (const re of wrappers) for (const m of text.matchAll(re)) callees.push(m[1]);
  const out: string[] = [];
  for (const name of new Set(callees)) {
    for (const m of text.matchAll(new RegExp(`(?<![\\w.$])(?:\\w+\\.)*${name}\\(\\s*${literal}`, 'g'))) out.push(m[2]);
  }
  return [...new Set(out)];
}

/** The scripts a step's `run` starts with `node`, as workspace paths, or a problem. */
export function nodeScripts(run: string, cwd: string): { scripts: string[]; unread: string[] } {
  const vars = new Map<string, string>();
  for (const m of run.matchAll(/^\s*([A-Za-z_]\w*)=([^\s;"'$`]+)\s*;?\s*$/gm)) vars.set(m[1], m[2]);
  const text = run.replace(/"?\$\{?([A-Za-z_]\w*)\}?"?/g, (all, name: string) => vars.get(name) ?? all);
  const scripts: string[] = [];
  const unread: string[] = [];
  for (const m of text.matchAll(/(?:^|[\s;&|($])node((?:\s+-[^\s]+)*)\s+("[^"]*"|'[^']*'|[^\s;&|)]+)/gm)) {
    const flags = m[1].trim().split(/\s+/);
    if (flags.some((f) => ['-e', '--eval', '-p', '--print'].includes(f))) continue;
    const arg = m[2].replace(/^["']|["']$/g, '');
    if (arg.startsWith('-')) continue;
    if (arg.includes('$')) unread.push(arg);
    else scripts.push(join(cwd, arg));
  }
  // An inline script (`node -e "import('./x.ts')"`) loads what it imports.
  for (const m of text.matchAll(/\bnode\b[^\n]*?\s(?:-e|--eval|-p|--print)\s[^\n]*/g)) {
    for (const spec of importsOf(m[0].replace(/^[^]*?\s(?:-e|--eval|-p|--print)\s/, ''))) if (spec.startsWith('.')) scripts.push(join(cwd, spec));
  }
  return { scripts, unread };
}

function describe(c: Checkout): string {
  const where = c.path ? ` at ${c.path}` : '';
  return c.sparse ? `${c.sparse.join(', ')}${where}` : `the whole repository${where}`;
}

/** Every problem in one workflow: a sparse job's `node` script that would load a file its checkouts don't bring. */
export function analyseWorkflow(name: string, yamlText: string, tree: Tree, options: Options = {}): Analysis {
  const reads = options.check === 'reads';
  const doc = parse(yamlText) as Record<string, unknown>;
  const jobs = (doc.jobs ?? {}) as Record<string, Record<string, unknown>>;
  const workflowCwd = String(((doc.defaults as Record<string, Record<string, unknown>>)?.run ?? {})['working-directory'] ?? '');
  const result: Analysis = { jobs: 0, scripts: 0, problems: [] };
  for (const [id, job] of Object.entries(jobs)) {
    const steps = (job.steps ?? []) as Record<string, unknown>[];
    if (!steps.some((s) => checkoutOf(s)?.sparse)) continue;
    result.jobs++;
    const jobCwd = String(((job.defaults as Record<string, Record<string, unknown>>)?.run ?? {})['working-directory'] ?? workflowCwd);
    let root: Checkout | null = null;
    const nested: Checkout[] = [];
    let installed = false;
    steps.forEach((step, i) => {
      const label = `${name} job ${id} step ${typeof step.name === 'string' ? `"${step.name}"` : i + 1}`;
      const c = checkoutOf(step);
      if (c) {
        if (c.path.includes('${{')) return;
        if (c.path === '') root = c;
        else nested.push(c);
        return;
      }
      if (typeof step.run !== 'string') return;
      const cwd = clean(String(step['working-directory'] ?? jobCwd));
      const { scripts, unread } = nodeScripts(step.run, cwd);
      for (const u of unread) result.problems.push(`${label}: can't tell which script \`node ${u}\` runs`);
      const checkouts = [...nested].reverse();
      /** A workspace path's checkout and its path in the repository. */
      const locate = (ws: string): { c: Checkout; file: string } | null => {
        const c = checkouts.find((n) => ws.startsWith(`${n.path}/`));
        if (c) return { c, file: ws.slice(c.path.length + 1) };
        return root ? { c: root, file: ws } : null;
      };
      /** Why a workspace path isn't there for this step, or where it is. */
      const find = (ws: string): { problem: string } | { c: Checkout; file: string } => {
        const at = locate(ws);
        if (!at) return { problem: 'but no checkout before it brings it' };
        if (!tree.tracked.has(at.file)) return { problem: "which isn't in the repository" };
        if (!sparseCovers(at.c.sparse, at.c.cone, at.file)) return { problem: `outside its checkout (${describe(at.c)})` };
        return at;
      };
      for (const script of scripts) {
        result.scripts++;
        const seen = new Set<string>();
        const stack: { ws: string; from: string | null }[] = [{ ws: script, from: null }];
        while (stack.length) {
          const { ws, from } = stack.pop()!;
          if (seen.has(ws)) continue;
          seen.add(ws);
          const at = find(ws);
          const via = from ? `${script} imports ${ws} (from ${from})` : `runs ${ws}`;
          if ('problem' in at) {
            // A script that can't load is #981's problem; the reads check only follows what loads.
            if (!reads) result.problems.push(`${label}: ${via}, ${at.problem}`);
            continue;
          }
          if (!SCRIPT_EXT.test(ws)) continue;
          const source = tree.read(at.file) ?? '';
          if (reads) {
            for (const path of readsOf(source)) {
              const target = path.startsWith('/') ? null : join(cwd, path);
              if (target === null) continue;
              const found = find(target);
              if ('problem' in found) result.problems.push(`${label}: ${script} reads ${target} (in ${ws}), ${found.problem}`);
            }
          }
          for (const spec of importsOf(source)) {
            if (spec.startsWith('node:')) continue;
            if (spec.startsWith('.') || spec.startsWith('/')) stack.push({ ws: join(dirname(ws), spec), from: ws });
            else if (!installed && !reads) result.problems.push(`${label}: ${script} imports the package ${spec} (from ${ws}), with no npm ci or npm install before it`);
          }
        }
      }
      if (INSTALL.test(step.run)) installed = true;
    });
  }
  return result;
}
