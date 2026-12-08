import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { selectTests } from '../.github/agents/test-selection.ts';
import { analyseWorkflow, readsOf, type Tree } from './site-agents-checkout-walk.ts';

// #986, a follow-up from #981: #981 checks that a sparse job's scripts import
// only files its checkout brings. A script also reads files at run time
// (.github/policy/people.json and channels.json for the Slack scripts,
// site-agents/… for the context scripts), and one read outside the checkout
// crashes the job with ENOENT the same way. This spec follows the same
// scripts and their imports and checks each file read by a literal path.
// Static only, like #981: nothing is run and nothing is fetched.

function fixture(files: Record<string, string>): Tree {
  return { tracked: new Set(Object.keys(files)), read: (p) => files[p] ?? null };
}

const job = (sparse: string, extra = '') => `
jobs:
  slack:
    runs-on: ubuntu-latest${extra}
    steps:
      - uses: actions/checkout@v7
        with:
          sparse-checkout: ${sparse}
      - name: Receive
        run: node .github/agents/slack-receive.ts
`;

const slackRepo = fixture({
  '.github/agents/slack-receive.ts': "import { readFileSync } from 'node:fs';\nimport { people } from './who.ts';\nconst channels = readFileSync('.github/policy/channels.json', 'utf8');\n",
  '.github/agents/who.ts': "import * as fs from 'node:fs';\nexport const people = fs.readFileSync(`.github/policy/people.json`, 'utf8');\n",
  '.github/policy/people.json': '[]',
  '.github/policy/channels.json': '[]',
});

test.describe('the reads check (#986)', () => {
  test('a job checking out .github/agents alone fails on people.json and channels.json, read in the script or a file it imports', () => {
    const a = analyseWorkflow('dispatcher.yml', job('.github/agents'), slackRepo, { check: 'reads' });
    expect(a.jobs).toBe(1);
    expect(a.problems.sort()).toEqual([
      'dispatcher.yml job slack step "Receive": .github/agents/slack-receive.ts reads .github/policy/channels.json (in .github/agents/slack-receive.ts), outside its checkout (.github/agents)',
      'dispatcher.yml job slack step "Receive": .github/agents/slack-receive.ts reads .github/policy/people.json (in .github/agents/who.ts), outside its checkout (.github/agents)',
    ]);
  });

  test('the same reads pass when the job also checks out .github/policy', () => {
    expect(analyseWorkflow('dispatcher.yml', job('|\n            .github/agents\n            .github/policy'), slackRepo, { check: 'reads' }).problems).toEqual([]);
  });

  test('a read of a file missing from the repository fails', () => {
    const repo = fixture({ '.github/agents/a.ts': "readFileSync('.github/agents/gone.json', 'utf8');\n" });
    const yml = 'jobs:\n  a:\n    steps:\n      - uses: actions/checkout@v7\n        with:\n          sparse-checkout: .github/agents\n      - run: node .github/agents/a.ts\n';
    expect(analyseWorkflow('x.yml', yml, repo, { check: 'reads' }).problems).toEqual([
      "x.yml job a step 2: .github/agents/a.ts reads .github/agents/gone.json (in .github/agents/a.ts), which isn't in the repository",
    ]);
  });

  test('reads resolve from the working directory, not the script', () => {
    const repo = fixture({ 'worker/tools/x.mjs': "readFileSync('people.json');\n", 'worker/people.json': '', 'tools/people.json': '' });
    const yml = 'jobs:\n  a:\n    defaults:\n      run:\n        working-directory: worker\n    steps:\n      - uses: actions/checkout@v7\n        with:\n          sparse-checkout: worker\n      - run: node tools/x.mjs\n';
    expect(analyseWorkflow('x.yml', yml, repo, { check: 'reads' }).problems).toEqual([]);
  });

  test("a script that can't load is #981's problem, so the reads check leaves it", () => {
    const yml = job('.github/agents');
    const repo = fixture({ '.github/agents/slack-receive.ts': "import '../policy/x.ts';\n", '.github/policy/x.ts': "readFileSync('site-agents/a.md');\n" });
    expect(analyseWorkflow('x.yml', yml, repo, { check: 'reads' }).problems).toEqual([]);
    expect(analyseWorkflow('x.yml', yml, repo).problems).toHaveLength(1);
  });

  test('literal reads, a local wrapper called with a literal, never a path built at run time', () => {
    expect(
      readsOf(
        [
          "import { readFileSync } from 'node:fs';",
          "import { readFile } from 'node:fs/promises';",
          "const a = readFileSync('a.json', 'utf8');",
          'const b = readFileSync(`b.json`);',
          "const c = await readFile(\"c.md\", 'utf8');",
          "const d = fs.readFileSync('d.json');",
          'const e = readFileSync(`run-${role}.md`);',
          'const f = readFileSync(process.env.EVENT ?? "");',
          "// const g = readFileSync('g.json');",
          'const file = (path: string) => `### ${path}\\n\\n${readFileSync(path, \'utf8\').trim()}\\n`;',
          "const parts = [file('site-agents/h.md'), file(`site-agents/${role}/role.md`)];",
          'function load(p: string) {',
          "  return JSON.parse(readFileSync(p, 'utf8'));",
          '}',
          "load('i.json');",
          "await fs.promises.readFile('j.json');",
          "fsp.readFile('k.json');",
          "notreadFileSync('l.json');",
        ].join('\n'),
      ).sort(),
    ).toEqual(['a.json', 'b.json', 'c.md', 'd.json', 'i.json', 'j.json', 'k.json', 'site-agents/h.md']);
  });
});

// --- The real workflows ----------------------------------------------------------

// .github is read from disk as a whole folder, as in #981's spec, so #792's
// test selection runs this spec for a change to any file there.
const underGithub = readdirSync('.github', { recursive: true, encoding: 'utf8' }).map((p) => `.github/${p.split('\\').join('/')}`);
const tracked = new Set([
  ...execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter((p) => p && !p.startsWith('.github/')),
  ...underGithub,
]);
const realTree: Tree = { tracked, read: (p) => readFileSync(p, 'utf8') };
const workflows = readdirSync('.github/workflows').filter((f) => /\.ya?ml$/.test(f));

test.describe("every file a sparse job's scripts read is in its checkout (#986)", () => {
  for (const file of workflows) {
    test(file, () => {
      expect(analyseWorkflow(file, readFileSync(`.github/workflows/${file}`, 'utf8'), realTree, { check: 'reads' }).problems).toEqual([]);
    });
  }

  test("verdict.ts reading people.json would fail review.yml's Verdict job, which checks out .github/agents alone", () => {
    const broken: Tree = {
      tracked,
      read: (p) => (p === '.github/agents/verdict.ts' ? `${readFileSync(p, 'utf8')}\nreadFileSync('.github/policy/people.json', 'utf8');\n` : readFileSync(p, 'utf8')),
    };
    const problems = analyseWorkflow('review.yml', readFileSync('.github/workflows/review.yml', 'utf8'), broken, { check: 'reads' }).problems;
    expect(problems.some((p) => /^review\.yml job verdict .*reads \.github\/policy\/people\.json \(in \.github\/agents\/verdict\.ts\), outside its checkout \(\.github\/agents\)$/.test(p)), problems.join('\n')).toBe(true);
  });

  test('the check sees the reads it should (so it never passes on nothing)', () => {
    // On 8 Dec 2026 the Slack and context scripts read people.json, channels.json
    // and site-agents/… from sparse jobs; a broken reader would find none.
    for (const f of ['.github/agents/slack-receive.ts', '.github/agents/coordinator-context.ts']) {
      expect(readsOf(readFileSync(f, 'utf8'))).toEqual(expect.arrayContaining(['.github/policy/people.json', '.github/policy/channels.json']));
    }
  });

  test("a pull request changing any engine file runs this spec (#792's test selection)", () => {
    const files = [...tracked];
    const repo = { files, read: (p: string) => (tracked.has(p) ? readFileSync(p, 'utf8') : null) };
    for (const path of ['.github/agents/slack-receive.ts', '.github/policy/people.json', '.github/workflows/dispatcher.yml']) {
      const selection = selectTests([{ path }], repo);
      // `specs` is relative to tests/.
      expect(selection.mode === 'full' || selection.specs.includes('site-agents-checkout-reads.spec.ts'), `${path}: ${selection.reasons.join('; ')}`).toBe(true);
    }
  });
});
