import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// #247: a blocked run never turns on auto-merge (build, and since #577 fix and
// rebase runs too). report.ts (and #171's
// backstop) mark a blocked run with `needs-human` on the ticket or its pull
// request, so the "Turn on auto-merge" step of every Role workflow that has one
// reads both sets of labels first and stops on `needs-human`, or on labels it
// can't read. These tests run the step's own shell with a stand-in `gh`.

const files = readdirSync('.github/workflows').filter((f) => /^role-.*\.yml$/.test(f));
const yml = (f: string) => readFileSync(`.github/workflows/${f}`, 'utf8');
const merging = files.filter((f) => /gh pr merge/.test(yml(f)));

/** The step's block, from its `- name:` line to the next step or job. */
function step(file: string) {
  const text = yml(file);
  const at = text.indexOf('      - name: Turn on auto-merge\n');
  expect(at, `${file} has a Turn on auto-merge step`).toBeGreaterThan(-1);
  const rest = text.slice(at + 1);
  const end = rest.search(/\n( {6}- | {2}[a-z-]+:\n|\n {2}#)/);
  return end < 0 ? rest : rest.slice(0, end);
}

/** The step's `run: |` script, dedented. */
function script(file: string) {
  const lines = step(file).split('\n');
  const from = lines.findIndex((l) => /^ {8}run: \|$/.test(l));
  expect(from).toBeGreaterThan(-1);
  return lines
    .slice(from + 1)
    .filter((l) => l.startsWith('          ') || l.trim() === '')
    .map((l) => l.slice(10))
    .join('\n');
}

interface World {
  prLabels?: string[];
  ticketLabels?: string[];
  prViewFails?: boolean;
  issueViewFails?: boolean;
  noPr?: boolean;
}

/** Runs the step as GitHub does (bash -eo pipefail) and returns its output and the gh calls. */
function run(file: string, world: World) {
  const dir = mkdtempSync(join(tmpdir(), 'auto-merge-'));
  try {
    const log = join(dir, 'calls.log');
    const gh = `#!/usr/bin/env bash
echo "$*" >> "${log}"
case "$1 $2" in
  "pr list") ${world.noPr ? 'exit 0' : 'echo 501'} ;;
  "pr view") ${world.prViewFails ? 'echo "HTTP 502" >&2; exit 1' : `printf '${(world.prLabels ?? []).map((l) => `${l}\\n`).join('')}'`} ;;
  "issue view") ${world.issueViewFails ? 'echo "HTTP 502" >&2; exit 1' : `printf '${(world.ticketLabels ?? []).map((l) => `${l}\\n`).join('')}'`} ;;
  "pr merge") echo "merge requested" ;;
  *) echo "unexpected gh $*" >&2; exit 2 ;;
esac
`;
    writeFileSync(join(dir, 'gh'), gh);
    chmodSync(join(dir, 'gh'), 0o755);
    writeFileSync(join(dir, 'step.sh'), script(file));
    const out = execFileSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', join(dir, 'step.sh')], {
      env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'owner/repo', TICKET: '247', GH_TOKEN: 'x' },
      encoding: 'utf8',
    });
    let calls: string[] = [];
    try {
      calls = readFileSync(log, 'utf8').trim().split('\n');
    } catch {
      calls = [];
    }
    return { out, calls, merged: calls.some((c) => c.startsWith('pr merge')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// #653: four Role workflows turn auto-merge on. Three with `gh pr merge` in
// their Report job (the step tested below); the Harness Developer in its push
// job, with chesamel-maintainer's token, through `harness-push.ts auto-merge`
// (same needs-human skip, plus the cron rule: tests/site-agents-harness-auto-merge.spec.ts).
test('auto-merge: the four Role workflows that open a pull request are the ones that turn it on', () => {
  expect(merging.sort()).toEqual(['role-content-writer.yml', 'role-developer.yml', 'role-seo-specialist.yml']);
  const turnsOn = files.filter((f) => /gh pr merge|harness-push\.ts auto-merge/.test(yml(f)));
  expect(turnsOn.sort()).toEqual(['role-content-writer.yml', 'role-developer.yml', 'role-harness-developer.yml', 'role-seo-specialist.yml']);
});

for (const file of merging) {
  test.describe(file, () => {
    // #577: a rebase or fix run turns auto-merge back on too, with the same
    // needs-human check, so a pull request whose auto-merge went off on a
    // conflict merges by itself once the run clears it and every check is green.
    test('the step runs after a successful build, fix or rebase run that was not skipped', () => {
      expect(step(file)).toContain(
        "if: contains(fromJSON('[\"build\",\"fix\",\"rebase\"]'), inputs.mode) && needs.work.result == 'success' && needs.work.outputs.skipped == ''",
      );
    });

    test('every mode the workflow offers turns auto-merge on', () => {
      const options = yml(file).match(/^ {8}options: \[(.*)\]$/m);
      expect(options, `${file} lists its modes`).not.toBeNull();
      const offered = options![1].split(',').map((m) => m.trim());
      // #1289: a canary opens no pull request (its Report job never runs), so it is the one mode with none to merge.
      expect(offered).toContain('canary');
      const modes = offered.filter((m) => m !== 'canary');
      expect(modes.sort()).toEqual(['build', 'fix', 'rebase']);
      const guard = step(file).match(/fromJSON\('\[(.*?)\]'\)/);
      expect(guard).not.toBeNull();
      expect(JSON.parse(`[${guard![1]}]`).sort()).toEqual(modes);
    });

    test('gh pr merge appears once, after the needs-human check', () => {
      const s = script(file);
      expect(s.match(/gh pr merge/g)).toHaveLength(1);
      expect(s.indexOf('needs-human')).toBeGreaterThan(-1);
      expect(s.indexOf('needs-human')).toBeLessThan(s.indexOf('gh pr merge'));
    });

    test('a clean run turns on auto-merge', () => {
      const r = run(file, { prLabels: ['agent-pr'], ticketLabels: ['role:developer', 'in-progress'] });
      expect(r.merged).toBe(true);
      expect(r.out).toContain('Auto-merge on for #501');
    });

    test('a blocked run (needs-human on its pull request) never turns on auto-merge', () => {
      const r = run(file, { prLabels: ['agent-pr', 'needs-human'], ticketLabels: ['role:developer'] });
      expect(r.merged).toBe(false);
      expect(r.out).toContain('Auto-merge stays off for #501');
    });

    test('a blocked run (needs-human on its ticket) never turns on auto-merge', () => {
      const r = run(file, { prLabels: ['agent-pr'], ticketLabels: ['role:developer', 'needs-human'] });
      expect(r.merged).toBe(false);
      expect(r.out).toContain('Auto-merge stays off for #501');
    });

    test('a label that only contains needs-human does not count', () => {
      const r = run(file, { prLabels: ['agent-pr', 'not-needs-human-yet'], ticketLabels: [] });
      expect(r.merged).toBe(true);
    });

    test("labels that can't be read keep auto-merge off", () => {
      for (const world of [{ prViewFails: true }, { issueViewFails: true }]) {
        const r = run(file, world);
        expect(r.merged).toBe(false);
        expect(r.out).toContain("couldn't be read");
      }
    });

    test('no agent-pr pull request: nothing is read or merged', () => {
      const r = run(file, { noPr: true });
      expect(r.merged).toBe(false);
      expect(r.calls.every((c) => c.startsWith('pr list'))).toBe(true);
    });
  });
}
