import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// #672: a fix run started by the Project Manager's restart can stop with
// `needs-info` (a question) while its work job still succeeds. The "Turn on
// auto-merge" step then skips, as it does for `needs-human` (#247), so a
// pull request whose head is already green never merges before the question
// is answered. Every Role workflow with the step (role-developer.yml,
// role-content-writer.yml, role-seo-specialist.yml). These tests run the
// step's own shell with a stand-in `gh`, as tests/site-agents-auto-merge.spec.ts does.
// `needs-info` added later doesn't turn auto-merge off: out of scope (#286).

const files = readdirSync('.github/workflows').filter((f) => /^role-.*\.yml$/.test(f));
const yml = (f: string) => readFileSync(`.github/workflows/${f}`, 'utf8');
const merging = files.filter((f) => /gh pr merge/.test(yml(f)));

/** The step's `run: |` script, dedented. */
function script(file: string) {
  const text = yml(file);
  const at = text.indexOf('      - name: Turn on auto-merge\n');
  expect(at, `${file} has a Turn on auto-merge step`).toBeGreaterThan(-1);
  const rest = text.slice(at + 1);
  const end = rest.search(/\n( {6}- | {2}[a-z-]+:\n|\n {2}#)/);
  const lines = (end < 0 ? rest : rest.slice(0, end)).split('\n');
  const from = lines.findIndex((l) => /^ {8}run: \|$/.test(l));
  expect(from).toBeGreaterThan(-1);
  return lines
    .slice(from + 1)
    .filter((l) => l.startsWith('          ') || l.trim() === '')
    .map((l) => l.slice(10))
    .join('\n');
}

/** Runs the step as GitHub does (bash -eo pipefail); true when it asked for auto-merge. */
function run(file: string, prLabels: string[], ticketLabels: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'auto-merge-info-'));
  try {
    const log = join(dir, 'calls.log');
    const lines = (ls: string[]) => ls.map((l) => `${l}\\n`).join('');
    const gh = `#!/usr/bin/env bash
echo "$*" >> "${log}"
case "$1 $2" in
  "pr list") echo 501 ;;
  "pr view") printf '${lines(prLabels)}' ;;
  "issue view") printf '${lines(ticketLabels)}' ;;
  "pr merge") echo "merge requested" ;;
  *) echo "unexpected gh $*" >&2; exit 2 ;;
esac
`;
    writeFileSync(join(dir, 'gh'), gh);
    chmodSync(join(dir, 'gh'), 0o755);
    writeFileSync(join(dir, 'step.sh'), script(file));
    const out = execFileSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', join(dir, 'step.sh')], {
      env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'owner/repo', TICKET: '672', GH_TOKEN: 'x' },
      encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n');
    return { out, merged: calls.some((c) => c.startsWith('pr merge')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('auto-merge needs-info: the three Report-job workflows have the step', () => {
  expect(merging.sort()).toEqual(['role-content-writer.yml', 'role-developer.yml', 'role-seo-specialist.yml']);
});

for (const file of merging) {
  test.describe(file, () => {
    test('needs-info is checked before gh pr merge', () => {
      const s = script(file);
      expect(s.indexOf('needs-info')).toBeGreaterThan(-1);
      expect(s.indexOf('needs-info')).toBeLessThan(s.indexOf('gh pr merge'));
    });

    test('a run that stopped with needs-info on its ticket never turns on auto-merge', () => {
      const r = run(file, ['agent-pr'], ['role:developer', 'needs-info']);
      expect(r.merged).toBe(false);
      expect(r.out).toContain('Auto-merge stays off for #501');
      expect(r.out).toContain('needs-info');
    });

    test('needs-info on its pull request never turns on auto-merge', () => {
      const r = run(file, ['agent-pr', 'needs-info'], ['role:developer']);
      expect(r.merged).toBe(false);
      expect(r.out).toContain('Auto-merge stays off for #501');
    });

    test('a label that only contains needs-info does not count', () => {
      const r = run(file, ['agent-pr', 'needs-info-later'], ['was-needs-info']);
      expect(r.merged).toBe(true);
    });

    test('needs-human still keeps it off, and a clean run still turns it on', () => {
      expect(run(file, ['agent-pr'], ['needs-human']).merged).toBe(false);
      expect(run(file, ['agent-pr'], ['role:developer', 'in-progress']).merged).toBe(true);
    });
  });
}
