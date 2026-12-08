import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { selectTests } from '../.github/agents/test-selection.ts';

// #981: #975 made .github/agents/slack-approval.ts import ../policy/slack-approved.ts.
// Every test ran with the whole repository, so all passed, but the Agent
// review's Verdict job checks out .github/agents alone, and every Verdict then
// crashed with ERR_MODULE_NOT_FOUND (#979). This spec reads each workflow job
// that has a sparse-checkout, finds the scripts its steps run with `node`, and
// follows each one's imports (static, dynamic and re-exports; `import type`
// is erased, so it isn't followed), failing when one reaches a file outside
// what the job checked out before that step. A package import (not `node:`)
// needs an `npm ci` or `npm install` step before it. Static only: nothing is
// run and nothing is fetched (Settled decisions on #981).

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

/** The imports a script's text loads when run: static, dynamic and re-exports, never `import type`. */
export function importsOf(source: string): string[] {
  // Comment lines only: a `/*` inside a string ('.github/**/*.ts') must not hide code.
  const code = source
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l))
    .join('\n');
  const out: string[] = [];
  for (const m of code.matchAll(/^[ \t]*(?:import|export)\b(?!\s*\()([^;'"`]*?)\bfrom\s*(['"])([^'"]+)\2/gm)) {
    if (/^\s*type\s+[{*\w]/.test(m[1])) continue;
    out.push(m[3]);
  }
  for (const m of code.matchAll(/^[ \t]*import\s*(['"])([^'"]+)\1/gm)) out.push(m[2]);
  for (const m of code.matchAll(/\bimport\(\s*(['"])([^'"]+)\1\s*\)/g)) out.push(m[2]);
  return out;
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
export function analyseWorkflow(name: string, yamlText: string, tree: Tree): Analysis {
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
      for (const script of scripts) {
        result.scripts++;
        const seen = new Set<string>();
        const stack: { ws: string; from: string | null }[] = [{ ws: script, from: null }];
        while (stack.length) {
          const { ws, from } = stack.pop()!;
          if (seen.has(ws)) continue;
          seen.add(ws);
          const at = locate(ws);
          const via = from ? `${script} imports ${ws} (from ${from})` : `runs ${ws}`;
          if (!at) {
            result.problems.push(`${label}: ${via}, but no checkout before it brings it`);
            continue;
          }
          if (!tree.tracked.has(at.file)) {
            result.problems.push(`${label}: ${via}, which isn't in the repository`);
            continue;
          }
          if (!sparseCovers(at.c.sparse, at.c.cone, at.file)) {
            result.problems.push(`${label}: ${via}, outside its checkout (${describe(at.c)})`);
            continue;
          }
          if (!SCRIPT_EXT.test(ws)) continue;
          for (const spec of importsOf(tree.read(at.file) ?? '')) {
            if (spec.startsWith('node:')) continue;
            if (spec.startsWith('.') || spec.startsWith('/')) stack.push({ ws: join(dirname(ws), spec), from: ws });
            else if (!installed) result.problems.push(`${label}: ${script} imports the package ${spec} (from ${ws}), with no npm ci or npm install before it`);
          }
        }
      }
      if (INSTALL.test(step.run)) installed = true;
    });
  }
  return result;
}

// --- Fixtures ------------------------------------------------------------------

function fixture(files: Record<string, string>): Tree {
  return { tracked: new Set(Object.keys(files)), read: (p) => files[p] ?? null };
}

const verdictJob = (sparse: string) => `
jobs:
  verdict:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          ref: main
          sparse-checkout: ${sparse}
      - name: Verdict
        run: node .github/agents/verdict.ts
`;

const slackRepo = fixture({
  '.github/agents/verdict.ts': "import { readFileSync } from 'node:fs';\nimport { approve } from './slack-approval.ts';\n",
  '.github/agents/slack-approval.ts': "import { approved } from '../policy/slack-approved.ts';\nexport const approve = approved;\n",
  '.github/policy/slack-approved.ts': 'export const approved = 1;\n',
});

test.describe('the import check (#981)', () => {
  test('#979: the Verdict job checks out .github/agents alone, and slack-approval.ts imports ../policy/', () => {
    const a = analyseWorkflow('review.yml', verdictJob('.github/agents'), slackRepo);
    expect(a.jobs).toBe(1);
    expect(a.scripts).toBe(1);
    expect(a.problems).toEqual([
      'review.yml job verdict step "Verdict": .github/agents/verdict.ts imports .github/policy/slack-approved.ts (from .github/agents/slack-approval.ts), outside its checkout (.github/agents)',
    ]);
  });

  test('the same import passes when the job also checks out .github/policy', () => {
    expect(analyseWorkflow('review.yml', verdictJob('|\n            .github/agents\n            .github/policy'), slackRepo).problems).toEqual([]);
  });

  test('a job without a sparse-checkout is not checked', () => {
    const yml = 'jobs:\n  a:\n    steps:\n      - uses: actions/checkout@v7\n      - run: node .github/agents/verdict.ts\n';
    expect(analyseWorkflow('x.yml', yml, slackRepo)).toEqual({ jobs: 0, scripts: 0, problems: [] });
  });

  test('a script missing from the repository, or an import of one, fails', () => {
    const repo = fixture({ '.github/agents/a.ts': "import './gone.ts';\n" });
    const yml = 'jobs:\n  a:\n    steps:\n      - uses: actions/checkout@v7\n        with:\n          sparse-checkout: .github/agents\n      - run: node .github/agents/a.ts\n      - run: node .github/agents/b.ts\n';
    expect(analyseWorkflow('x.yml', yml, repo).problems).toEqual([
      "x.yml job a step 2: .github/agents/a.ts imports .github/agents/gone.ts (from .github/agents/a.ts), which isn't in the repository",
      "x.yml job a step 3: runs .github/agents/b.ts, which isn't in the repository",
    ]);
  });

  test('`import type` is erased, so it is not followed; dynamic imports and re-exports are', () => {
    expect(
      importsOf(
        [
          "import type { A } from '../policy/a.ts';",
          "export type { B } from '../policy/b.ts';",
          "import { c, type C } from './c.ts';",
          'import {',
          '  d,',
          "} from './d.ts';",
          "export { e } from './e.ts';",
          "export * from './f.ts';",
          "import './g.ts';",
          "  const { h } = await import('./h.ts');",
          "// import { x } from '../policy/x.ts';",
          " * import { y } from '../policy/y.ts';",
          "const glob = '.github/**/*.ts';",
          "import { z } from './z.ts';",
        ].join('\n'),
      ).sort(),
    ).toEqual(['./c.ts', './d.ts', './e.ts', './f.ts', './g.ts', './h.ts', './z.ts']);
  });

  test('a checkout at a path: the script and its imports resolve inside that path', () => {
    const repo = fixture({ '.github/agents/run-summary-step.ts': "import '../policy/p.ts';\n", '.github/policy/p.ts': '' });
    const yml = [
      'jobs:',
      '  work:',
      '    steps:',
      '      - uses: actions/checkout@v7',
      '      - uses: actions/checkout@v7',
      '        with:',
      '          path: .run-summary',
      '          sparse-checkout: .github/agents',
      '      - run: node .run-summary/.github/agents/run-summary-step.ts',
    ].join('\n');
    expect(analyseWorkflow('x.yml', yml, repo).problems).toEqual([
      'x.yml job work step 3: .run-summary/.github/agents/run-summary-step.ts imports .run-summary/.github/policy/p.ts (from .run-summary/.github/agents/run-summary-step.ts), outside its checkout (.github/agents at .run-summary)',
    ]);
  });

  test('only checkouts before the step count', () => {
    const yml = 'jobs:\n  a:\n    steps:\n      - run: node .github/agents/verdict.ts\n      - uses: actions/checkout@v7\n        with:\n          sparse-checkout: .github\n';
    expect(analyseWorkflow('x.yml', yml, slackRepo).problems).toEqual(['x.yml job a step 1: runs .github/agents/verdict.ts, but no checkout before it brings it']);
  });

  test('a shell variable naming the script is followed (ci.yml)', () => {
    const run = 'rule=.main-rules/.github/agents/docs-only-check.ts\nif [ -f "$rule" ]; then node "$rule"; else echo "only=false" >> "$GITHUB_OUTPUT"; fi\n';
    expect(nodeScripts(run, '')).toEqual({ scripts: ['.main-rules/.github/agents/docs-only-check.ts'], unread: [] });
    expect(nodeScripts('node "$WHO_KNOWS"', '')).toEqual({ scripts: [], unread: ['$WHO_KNOWS'] });
    expect(nodeScripts('node --input-type=module -e "import(\'./.github/agents/production-rules.ts\').then(() => 1)"', '')).toEqual({
      scripts: ['.github/agents/production-rules.ts'],
      unread: [],
    });
    expect(nodeScripts('node tools/x.mjs a b', 'worker')).toEqual({ scripts: ['worker/tools/x.mjs'], unread: [] });
  });

  test('cone mode brings the root files and the files directly above a listed folder; non-cone only what is listed', () => {
    expect(sparseCovers(['.github/agents'], true, '.github/agents/a/b.ts')).toBe(true);
    expect(sparseCovers(['.github/agents'], true, '.node-version')).toBe(true);
    expect(sparseCovers(['.github/agents'], true, '.github/CODEOWNERS')).toBe(true);
    expect(sparseCovers(['.github/agents'], true, '.github/policy/p.ts')).toBe(false);
    expect(sparseCovers(['.github/agents'], true, '.github/agentsx/p.ts')).toBe(false);
    expect(sparseCovers(['.github/agents', 'tests/pages.ts', '.node-version'], false, 'tests/pages.ts')).toBe(true);
    expect(sparseCovers(['.github/agents', 'tests/pages.ts', '.node-version'], false, 'package.json')).toBe(false);
    expect(sparseCovers(['tests/*.ts'], false, 'tests/pages.ts')).toBe(true);
  });

  test('a package import needs an npm ci or npm install step before it', () => {
    const repo = fixture({ '.github/agents/a.ts': "import { parse } from 'yaml';\nimport { readFileSync } from 'node:fs';\n" });
    const yml = (install: boolean) =>
      ['jobs:', '  a:', '    steps:', '      - uses: actions/checkout@v7', '        with:', '          sparse-checkout: .github/agents', ...(install ? ['      - run: npm ci'] : []), '      - run: node .github/agents/a.ts'].join('\n');
    expect(analyseWorkflow('x.yml', yml(false), repo).problems).toEqual(['x.yml job a step 2: .github/agents/a.ts imports the package yaml (from .github/agents/a.ts), with no npm ci or npm install before it']);
    expect(analyseWorkflow('x.yml', yml(true), repo).problems).toEqual([]);
  });
});

// --- The real workflows ----------------------------------------------------------

// The files under .github are read from disk as a whole folder, which is also
// how #792's test selection finds this spec for a change to any file there;
// everything else (tests/pages.ts, say) from git.
const underGithub = readdirSync('.github', { recursive: true, encoding: 'utf8' }).map((p) => `.github/${p.split('\\').join('/')}`);
const tracked = new Set([
  ...execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter((p) => p && !p.startsWith('.github/')),
  ...underGithub,
]);
const realTree: Tree = { tracked, read: (p) => readFileSync(p, 'utf8') };
const workflows = readdirSync('.github/workflows').filter((f) => /\.ya?ml$/.test(f));

test.describe("every workflow step's script loads with only its job's checkout (#981)", () => {
  for (const file of workflows) {
    test(file, () => {
      expect(analyseWorkflow(file, readFileSync(`.github/workflows/${file}`, 'utf8'), realTree).problems).toEqual([]);
    });
  }

  test("#979 again: slack-approval.ts importing ../policy/ fails review.yml's Verdict job", () => {
    const broken: Tree = {
      tracked,
      read: (p) => (p === '.github/agents/slack-approval.ts' ? `import { x } from '../policy/slack-approved.ts';\n${readFileSync(p, 'utf8')}` : readFileSync(p, 'utf8')),
    };
    const problems = analyseWorkflow('review.yml', readFileSync('.github/workflows/review.yml', 'utf8'), broken).problems;
    expect(problems.some((p) => /^review\.yml job verdict .*imports \.github\/policy\/slack-approved\.ts \(from \.github\/agents\/slack-approval\.ts\), outside its checkout \(\.github\/agents\)$/.test(p)), problems.join('\n')).toBe(true);
  });

  test('the check reads the jobs it should (so it never passes on nothing)', () => {
    let jobs = 0;
    let scripts = 0;
    for (const file of workflows) {
      const a = analyseWorkflow(file, readFileSync(`.github/workflows/${file}`, 'utf8'), realTree);
      jobs += a.jobs;
      scripts += a.scripts;
    }
    // 48 sparse checkouts across 20 workflows on 8 Dec 2026.
    expect(jobs).toBeGreaterThanOrEqual(30);
    expect(scripts).toBeGreaterThanOrEqual(40);
  });

  test("a pull request changing any engine file runs this spec (#792's test selection)", () => {
    const files = [...tracked];
    const repo = { files, read: (p: string) => (tracked.has(p) ? readFileSync(p, 'utf8') : null) };
    for (const path of ['.github/agents/slack-approval.ts', '.github/policy/policy.ts', '.github/actions/api-budget/budget.mjs', '.github/workflows/status.yml']) {
      const selection = selectTests([{ path }], repo);
      // `specs` is relative to tests/.
      expect(selection.mode === 'full' || selection.specs.includes('site-agents-checkout-imports.spec.ts'), `${path}: ${selection.reasons.join('; ')}`).toBe(true);
    }
  });
});
