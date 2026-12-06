import { test, expect } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { MAX_LIMIT_WAIT_MINUTES } from '../.github/agents/rate-limit.ts';

// #485: every job that runs a script able to wait out GitHub's API limit
// (#435) has timeout-minutes: 70, so it waits for the reset and carries on by
// itself. A script can wait when it imports rate-limit.ts (.github/agents or
// .github/policy), directly or through another file such as github.ts.

const MIN_TIMEOUT = 70;

// Left out until the Project Manager settles them (#485): each has a cap of
// its own that 70 minutes would change.
// Kept below 70 by the Project Manager (6 Dec 2026, #485): raising them would lift their settled caps.
const KEPT_BY_DECISION: Record<string, string> = {
  'ci.yml:shard': "Build and test's 15-minute cap; only its docs-only check can wait, and that fails closed",
  'ci.yml:preview-parity': "URL parity's 25-minute cap; its docs-only check fails closed, and its gh waits at most 10 minutes (#586)",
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

const memo = new Map<string, boolean>();
function canWait(file: string, seen = new Set<string>()): boolean {
  if (memo.has(file)) return memo.get(file)!;
  if (seen.has(file)) return false;
  seen.add(file);
  const result = file.endsWith('/rate-limit.ts') || importsOf(file).some((f) => canWait(f, seen));
  memo.set(file, result);
  return result;
}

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
