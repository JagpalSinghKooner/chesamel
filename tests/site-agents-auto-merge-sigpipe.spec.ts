import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// #937: the "Turn on auto-merge" step runs under `bash -eo pipefail`. It once
// tested the labels as `printf … | grep -Fxq -e needs-human -e needs-info`.
// `grep -q` exits at its first match; if `printf` was still writing, it died
// of SIGPIPE, pipefail made the pipeline fail, the `if` read false and the
// step turned auto-merge on for a blocked run. These tests make that race
// certain (a stop label first, then more labels than a pipe's buffer holds),
// and check the step never feeds grep from a pipe. The check also fails
// closed: only grep's "no match" (exit 1) turns auto-merge on, so a grep
// error (exit 2) keeps it off.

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

/**
 * Runs the step as GitHub does (bash -eo pipefail) with a stand-in `gh`. The
 * pull request's labels are `prLabels`; the ticket's are `filler` generated
 * labels and then `ticketLabels`. With `grepExit`, a stand-in `grep` exits
 * with that code. True when it asked for auto-merge.
 */
function run(file: string, prLabels: string[], filler: number, ticketLabels: string[] = [], grepExit?: number) {
  const dir = mkdtempSync(join(tmpdir(), 'auto-merge-sigpipe-'));
  try {
    const log = join(dir, 'calls.log');
    const lines = (ls: string[]) => ls.map((l) => `${l}\\n`).join('');
    const gh = `#!/usr/bin/env bash
echo "$*" >> "${log}"
case "$1 $2" in
  "pr list") echo 501 ;;
  "pr view") printf '${lines(prLabels)}' ;;
  "issue view") for i in $(seq 1 ${filler}); do echo "label-$i-padding-padding-padding"; done; printf '${lines(ticketLabels)}' ;;
  "pr merge") echo "merge requested" ;;
  *) echo "unexpected gh $*" >&2; exit 2 ;;
esac
`;
    writeFileSync(join(dir, 'gh'), gh);
    chmodSync(join(dir, 'gh'), 0o755);
    if (grepExit !== undefined) {
      writeFileSync(join(dir, 'grep'), `#!/usr/bin/env bash\ncat > /dev/null\necho "grep: stand-in error" >&2\nexit ${grepExit}\n`);
      chmodSync(join(dir, 'grep'), 0o755);
    }
    writeFileSync(join(dir, 'step.sh'), script(file));
    const out = execFileSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', join(dir, 'step.sh')], {
      env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'owner/repo', TICKET: '937', GH_TOKEN: 'x' },
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n');
    return { out, merged: calls.some((c) => c.startsWith('pr merge')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// About 300 KB of labels after the stop label: far more than a pipe buffer
// (64 KB on Linux, 16 to 64 KB on macOS), so a writer is always still busy.
const FILLER = 8000;

test('auto-merge sigpipe: the three Report-job workflows have the step', () => {
  expect(merging.sort()).toEqual(['role-content-writer.yml', 'role-developer.yml', 'role-seo-specialist.yml']);
});

for (const file of merging) {
  test.describe(file, () => {
    test('the label check feeds grep from no pipe', () => {
      const s = script(file);
      const check = s.split('\n').find((l) => /needs-human/.test(l) && /grep/.test(l));
      expect(check, 'a grep line naming needs-human').toBeTruthy();
      expect(check).not.toMatch(/\|\s*grep/);
    });

    test('needs-info on its pull request, before many ticket labels, keeps auto-merge off', () => {
      const r = run(file, ['agent-pr', 'needs-info'], FILLER);
      expect(r.merged).toBe(false);
      expect(r.out).toContain('Auto-merge stays off for #501');
    });

    test('needs-human on its pull request, before many ticket labels, keeps auto-merge off', () => {
      expect(run(file, ['needs-human'], FILLER).merged).toBe(false);
    });

    test('a stop label after many labels still keeps auto-merge off', () => {
      expect(run(file, ['agent-pr'], FILLER, ['needs-info']).merged).toBe(false);
    });

    test('many labels with no stop label still turn auto-merge on', () => {
      expect(run(file, ['agent-pr'], FILLER, ['needs-info-later']).merged).toBe(true);
    });

    test('a grep error (exit 2) keeps auto-merge off and says why', () => {
      const r = run(file, ['agent-pr'], 0, ['role:developer'], 2);
      expect(r.merged).toBe(false);
      expect(r.out).toContain('Auto-merge stays off for #501');
      expect(r.out).toContain('grep exited 2');
    });

    test('a stand-in grep that finds no match (exit 1) still turns auto-merge on', () => {
      expect(run(file, ['agent-pr'], 0, ['role:developer'], 1).merged).toBe(true);
    });
  });
}
