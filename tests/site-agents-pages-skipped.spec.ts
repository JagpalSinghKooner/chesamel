import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';

// #1102 (follow-up from #1089): with Cloudflare's build watch paths set, an
// engine-only commit on main may get a `skipped` `Cloudflare Pages` from
// Cloudflare as well as chesamel-bot's green stand-in (main-pages.yml). The
// production check's wait and the Coordinator's `preview` job keep waiting
// past a skipped one, take a green one before any other, and still stop on any
// other non-success. These tests run each step's own shell, as GitHub does,
// with a stand-in `gh` that applies the step's own `--jq` to each poll's
// check runs, and a `sleep` that returns at once.

const SHA = 'a'.repeat(40);

type Run = { status: string; conclusion: string | null; app: string };
const cf = (conclusion: string | null, status = 'completed'): Run => ({ status, conclusion, app: 'cloudflare-workers-and-pages' });
const bot = (conclusion = 'success'): Run => ({ status: 'completed', conclusion, app: 'chesamel-bot' });

function stepRun(file: string, jobName: string, find: (s: { name?: string; id?: string }) => boolean) {
  const wf = parse(readFileSync(`.github/workflows/${file}`, 'utf8'));
  const step = wf.jobs[jobName].steps.find(find);
  expect(step, `${file} ${jobName} has the wait step`).toBeTruthy();
  return step.run as string;
}
const productionWait = () => stepRun('production-check.yml', 'check', (s) => s.name === "Wait for main's Cloudflare Pages deploy");
const coordinatorWait = () => stepRun('role-coordinator.yml', 'preview', (s) => s.id === 'wait');

/** Runs a wait step; `polls[i]` is the check runs the (i+1)th poll sees, the last one repeating. */
function run(script: string, polls: Run[][], head = SHA) {
  const dir = mkdtempSync(join(tmpdir(), 'pages-skipped-'));
  try {
    polls.forEach((runs, i) => {
      const body = { check_runs: runs.map((r) => ({ status: r.status, conclusion: r.conclusion, app: { slug: r.app } })) };
      writeFileSync(join(dir, `runs-${i + 1}.json`), JSON.stringify(body));
    });
    writeFileSync(join(dir, 'count'), '0');
    const gh = `#!/usr/bin/env bash
path="$2"; filter="$4"
case "$path" in
  */check-runs*)
    n=$(( $(cat "${dir}/count") + 1 )); echo "$n" > "${dir}/count"
    f="${dir}/runs-$n.json"; [ -f "$f" ] || f="${dir}/runs-${polls.length}.json"
    jq -r "$filter" "$f" ;;
  */commits/main) echo "${head}" ;;
  */compare/*) [ "${head}" = "${SHA}" ] && echo identical || echo ahead ;;
  *) echo "unexpected gh $*" >&2; exit 2 ;;
esac
`;
    writeFileSync(join(dir, 'gh'), gh);
    chmodSync(join(dir, 'gh'), 0o755);
    writeFileSync(join(dir, 'sleep'), '#!/usr/bin/env bash\nexit 0\n');
    chmodSync(join(dir, 'sleep'), 0o755);
    writeFileSync(join(dir, 'step.sh'), script);
    const output = join(dir, 'output');
    writeFileSync(output, '');
    const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', join(dir, 'step.sh')], {
      cwd: resolve('.'),
      env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'owner/repo', GITHUB_SHA: SHA, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: join(dir, 'summary'), GH_TOKEN: 'x' },
      encoding: 'utf8',
    });
    return { status: r.status, out: `${r.stdout}${r.stderr}`, output: readFileSync(output, 'utf8'), polls: Number(readFileSync(join(dir, 'count'), 'utf8')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('jq is on the runner', () => {
  expect(spawnSync('jq', ['--version'], { encoding: 'utf8' }).status).toBe(0);
});

test.describe("production-check.yml: the wait for main's Cloudflare Pages", () => {
  test("keeps waiting past Cloudflare's skipped check, and takes chesamel-bot's green stand-in as a stand-in", () => {
    const r = run(productionWait(), [[cf('skipped')], [cf('skipped')], [cf('skipped'), bot()]]);
    expect(r.status, r.out).toBe(0);
    expect(r.polls).toBe(3);
    expect(r.output).toContain('standin=true');
    expect(r.out).toContain("chesamel-bot's stand-in");
  });

  test('takes the green stand-in even when the skip is listed first', () => {
    const r = run(productionWait(), [[cf('skipped'), bot()]]);
    expect(r.status, r.out).toBe(0);
    expect(r.output).toContain('standin=true');
  });

  test("Cloudflare's own green deploy is no stand-in", () => {
    const r = run(productionWait(), [[cf(null, 'in_progress')], [cf('success')]]);
    expect(r.status, r.out).toBe(0);
    expect(r.output).not.toContain('standin=true');
    expect(r.out).toContain('Cloudflare Pages is green on');
  });

  test('a skipped check alone for 20 minutes ends red, naming the skip', () => {
    const r = run(productionWait(), [[cf('skipped')]]);
    expect(r.status).not.toBe(0);
    expect(r.polls).toBe(40);
    expect(r.output).toContain('superseded=false');
    expect(r.out).toContain(`Cloudflare Pages ended skipped on ${SHA} and no green check came within 20 minutes`);
  });

  test('any other non-success still stops the wait at once, past a skip', () => {
    const r = run(productionWait(), [[cf('skipped'), cf('failure')]]);
    expect(r.status).not.toBe(0);
    expect(r.polls).toBe(1);
    expect(r.out).toContain(`Cloudflare Pages ended failure on ${SHA}`);
  });

  test('no check at all still times out as before', () => {
    const r = run(productionWait(), [[]]);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain(`Cloudflare Pages wasn't green on ${SHA} within 20 minutes`);
  });

  test('a skip on a commit main has moved past is superseded, not red', () => {
    const r = run(productionWait(), [[cf('skipped')]], 'b'.repeat(40));
    expect(r.status, r.out).toBe(0);
    expect(r.output).toContain('superseded=true');
  });
});

test.describe("role-coordinator.yml: the `preview` job's wait for main's Cloudflare Pages", () => {
  test("keeps waiting past Cloudflare's skipped check until chesamel-bot's green stand-in", () => {
    const r = run(coordinatorWait(), [[cf('skipped')], [cf('skipped'), bot()]]);
    expect(r.status, r.out).toBe(0);
    expect(r.polls).toBe(2);
    expect(r.output).toContain(`sha=${SHA}`);
    expect(r.out).toContain(`Cloudflare Pages is green on ${SHA}`);
  });

  test('takes a green check before any other', () => {
    const r = run(coordinatorWait(), [[cf('skipped'), bot()]]);
    expect(r.status, r.out).toBe(0);
    expect(r.polls).toBe(1);
  });

  test('a skipped check alone for 20 minutes fails, naming the skip', () => {
    const r = run(coordinatorWait(), [[cf('skipped')]]);
    expect(r.status).not.toBe(0);
    expect(r.polls).toBe(40);
    expect(r.out).toContain(`::error::Cloudflare Pages ended skipped on ${SHA} and no green check came within 20 minutes`);
  });

  test('any other non-success still fails at once', () => {
    const r = run(coordinatorWait(), [[cf('failure')]]);
    expect(r.status).not.toBe(0);
    expect(r.polls).toBe(1);
    expect(r.out).toContain(`::error::Cloudflare Pages ended failure on ${SHA}`);
  });

  test('no check at all still times out as before', () => {
    const r = run(coordinatorWait(), [[]]);
    expect(r.status).not.toBe(0);
    expect(r.out).toContain(`::error::Cloudflare Pages wasn't green on ${SHA} within 20 minutes`);
  });
});
