import { test, expect } from '@playwright/test';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { MAX_LIMIT_WAIT_MINUTES } from '../.github/agents/rate-limit.ts';

// #485: every job that runs a script able to wait out GitHub's API limit
// (#435) has timeout-minutes: 70, so it waits for the reset and carries on by
// itself. A script can wait when it imports rate-limit.ts (.github/agents or
// .github/policy), directly or through another file such as github.ts.

const MIN_TIMEOUT = 70;

// Kept below 70 by the Project Manager (6 Dec 2026, #485): raising them would lift their settled caps.
const KEPT_BY_DECISION: Record<string, string> = {
  'ci.yml:shard': "Build and test's 15-minute cap; only its docs-only check can wait, and that fails closed",
  'ci.yml:preview-parity': "URL parity's 50-minute cap (#1063: a 30-minute Preview wait); its docs-only check fails closed, and its Preview wait's github.ts waits at most 5 minutes on the job token (#790)",
  'review.yml:review': "the Reviewer's 30-minute model cap (Q4)",
  'role-coordinator.yml:work': "the Coordinator's 30-minute model cap (Q62)",
  'role-designer.yml:work': "the Designer's 30-minute model cap (Q75)",
};

const DIRS = ['.github/agents', '.github/policy'];

function importsOf(file: string): string[] {
  const src = readFileSync(file, 'utf8');
  const out: string[] = [];
  const pattern = /(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)|import\s+['"](\.[^'"]+)['"]/g;
  for (const m of src.matchAll(pattern)) {
    const path = resolve(dirname(file), m[1] ?? m[2] ?? m[3]);
    if (existsSync(path)) out.push(path);
  }
  return out;
}

// #592: a walk cut short by an import cycle (a file already in `seen`) says
// nothing about that file, so only a whole walk's answer is cached. A walk
// from `file` that finds no rate-limit.ts has visited everything reachable
// from it, so every file it visited can't wait either; one that finds it
// caches only `file`. The answer is the same whatever order files are asked in.
function makeCanWait(): (file: string) => boolean {
  const memo = new Map<string, boolean>();
  function reaches(file: string, seen: Set<string>): boolean {
    if (memo.has(file)) return memo.get(file)!;
    if (seen.has(file)) return false;
    seen.add(file);
    return file.endsWith('/rate-limit.ts') || importsOf(file).some((f) => reaches(f, seen));
  }
  return (file) => {
    if (memo.has(file)) return memo.get(file)!;
    const seen = new Set<string>();
    const result = reaches(file, seen);
    if (result) memo.set(file, true);
    else for (const f of seen) memo.set(f, false);
    return result;
  };
}

const canWait = makeCanWait();

const waiting = DIRS.flatMap((dir) =>
  readdirSync(dir)
    .filter((f) => /\.(ts|mjs|js)$/.test(f))
    .map((f) => relative(process.cwd(), resolve(dir, f)))
    .filter((f) => canWait(resolve(f))),
);

// A composite action under .github/actions counts when it runs a waiting script.
const waitingActions = readdirSync('.github/actions').filter((name) => {
  const dir = join('.github/actions', name);
  return readdirSync(dir).some((f) => {
    const path = join(dir, f);
    return (/\.(ts|mjs|js)$/.test(f) && canWait(resolve(path))) || waiting.some((w) => readFileSync(path, 'utf8').includes(w));
  });
});

function jobs(text: string): { name: string; body: string }[] {
  const body = text.slice(text.indexOf('\njobs:\n'));
  return body
    .split(/\n(?=  [A-Za-z0-9_-]+:\s*\n)/)
    .slice(1)
    .map((job) => ({ name: job.match(/^ {2}([A-Za-z0-9_-]+):/)![1], body: job }));
}

const found = readdirSync('.github/workflows')
  .filter((f) => f.endsWith('.yml'))
  .flatMap((file) =>
    jobs(readFileSync(`.github/workflows/${file}`, 'utf8')).map((job) => ({
      id: `${file}:${job.name}`,
      body: job.body,
      scripts: [
        ...waiting.filter((w) => job.body.includes(w)),
        ...waitingActions.filter((a) => job.body.includes(`.github/actions/${a}`)).map((a) => `.github/actions/${a}`),
      ],
    })),
  )
  .filter((job) => job.scripts.length > 0);

test('the wait itself fits inside 70 minutes', () => {
  expect(MAX_LIMIT_WAIT_MINUTES).toBeLessThan(MIN_TIMEOUT);
});

test('canWait() gives the same answer whatever order files are walked in (#592)', () => {
  const files = DIRS.flatMap((dir) =>
    readdirSync(dir)
      .filter((f) => /\.(ts|mjs|js)$/.test(f))
      .map((f) => resolve(dir, f)),
  );
  const forward = makeCanWait();
  const backward = makeCanWait();
  const fromForward = new Map(files.map((f) => [f, forward(f)]));
  const fromBackward = new Map([...files].reverse().map((f) => [f, backward(f)]));
  for (const f of files) {
    expect(fromForward.get(f), f).toBe(makeCanWait()(f));
    expect(fromBackward.get(f), f).toBe(fromForward.get(f));
  }
});

test('a file whose only path to rate-limit.ts runs back through a cycle can wait (#592)', () => {
  // a.ts imports b.ts then rate-limit.ts; b.ts imports only a.ts. Walking a.ts
  // first reaches b.ts while a.ts is still being walked.
  const dir = mkdtempSync(join(tmpdir(), 'can-wait-'));
  try {
    writeFileSync(join(dir, 'a.ts'), "import './b.ts';\nimport './rate-limit.ts';\n");
    writeFileSync(join(dir, 'b.ts'), "import './a.ts';\n");
    writeFileSync(join(dir, 'c.ts'), "import './b.ts';\n");
    writeFileSync(join(dir, 'lone.ts'), "import './lone2.ts';\n");
    writeFileSync(join(dir, 'lone2.ts'), "import './lone.ts';\n");
    writeFileSync(join(dir, 'rate-limit.ts'), 'export {};\n');
    const canWaitHere = makeCanWait();
    expect(canWaitHere(join(dir, 'a.ts'))).toBe(true);
    expect(canWaitHere(join(dir, 'b.ts'))).toBe(true);
    expect(canWaitHere(join(dir, 'c.ts'))).toBe(true);
    expect(canWaitHere(join(dir, 'lone.ts'))).toBe(false);
    expect(canWaitHere(join(dir, 'lone2.ts'))).toBe(false);
    const other = makeCanWait();
    expect(other(join(dir, 'b.ts'))).toBe(true);
    expect(other(join(dir, 'a.ts'))).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the waiting scripts include the clients #435 named', () => {
  for (const f of ['.github/agents/github.ts', '.github/agents/rate-limit.ts', '.github/policy/rate-limit.ts', '.github/policy/run.ts', '.github/policy/hold-run.ts', '.github/agents/forward.ts', '.github/agents/report.ts']) {
    expect(waiting).toContain(f);
  }
});

test('the jobs found include the ones #485 named', () => {
  const ids = found.map((j) => j.id);
  for (const id of ['forwarder.yml:forward', 'policy.yml:policy', 'role-developer.yml:report', 'role-content-writer.yml:report', 'role-seo-specialist.yml:report', 'role-harness-developer.yml:report', 'role-harness-developer.yml:push', 'production-hold.yml:decide', 'status.yml:status', 'status.yml:auto-merge-off', 'dispatcher.yml:event', 'diary.yml:record']) {
    expect(ids).toContain(id);
  }
});

for (const job of found) {
  test(`${job.id} has timeout-minutes of at least 70 (#485)`, () => {
    test.skip(job.id in KEPT_BY_DECISION, KEPT_BY_DECISION[job.id]);
    const minutes = job.body.match(/^ {4}timeout-minutes: (\d+)/m);
    expect(minutes, `${job.id} runs ${job.scripts.join(', ')} with no timeout-minutes`).not.toBeNull();
    expect(Number(minutes![1]), `${job.id} runs ${job.scripts.join(', ')}`).toBeGreaterThanOrEqual(MIN_TIMEOUT);
    // A step that runs one of them may not cut the wait short either.
    for (const step of job.body.split(/\n(?= {6}- )/).slice(1)) {
      if (!job.scripts.some((s) => step.includes(s))) continue;
      const own = step.match(/^ {8}timeout-minutes: (\d+)/m);
      if (own) expect(Number(own[1]), `${job.id}: a step running a waiting script`).toBeGreaterThanOrEqual(MIN_TIMEOUT);
    }
  });
}

test('every job left out still runs a waiting script', () => {
  for (const id of Object.keys(KEPT_BY_DECISION)) expect(found.map((j) => j.id)).toContain(id);
});
