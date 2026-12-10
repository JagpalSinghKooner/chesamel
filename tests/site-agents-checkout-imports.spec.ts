import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { selectTests } from '../.github/agents/test-selection.ts';
import { analyseWorkflow, importsOf, nodeScripts, sparseCovers, type Tree } from './site-agents-checkout-walk.ts';

// #981: a step's script loads with only its job's checkout. The check itself is
// in site-agents-checkout-walk.ts, shared with #986's check of the files a
// script reads (site-agents-checkout-reads.spec.ts).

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
    expect(sparseCovers(['.github/agents'], true, '.github/actions-policies.json')).toBe(true);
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
