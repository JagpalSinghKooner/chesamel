import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { ciGreen, redReasons, type CheckRun } from '../.github/agents/review-rules';
import { listedTests, roundRobin, shardList, testListLine, type ListedTest } from '../scripts/test-shard';

// Sharded tests (#164): ci.yml splits the Playwright run across 3 shard jobs,
// and one final job, `Build and test`, reports the result the ruleset requires.

const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
/** One job's block, from its key to the next job's. */
const job = (text: string, name: string) => {
  const at = text.indexOf(`\n  ${name}:\n`);
  expect(at, `a ${name} job`).toBeGreaterThan(-1);
  const rest = text.slice(at + 1);
  const next = rest.search(/\n {2}[a-z-]+:\n/);
  return next < 0 ? rest : rest.slice(0, next);
};
const steps = (block: string) => block.split(/\n {6}- /).slice(1);

test.describe('the shard jobs', () => {
  const shard = job(ci, 'shard');

  test('3 shards, each run to the end so every failing one uploads its report (Q1, Q3)', () => {
    expect(shard).toContain('name: Test shard ${{ matrix.shard }} of 3');
    expect(shard).toMatch(/matrix:\n\s+shard: \[1, 2, 3\]/);
    expect(shard).toContain('fail-fast: false');
    const upload = steps(shard).find((s) => s.startsWith('uses: actions/upload-artifact'));
    expect(upload).toContain('if: failure()');
    // Artifact names must differ, or the second shard's upload fails.
    expect(upload).toContain('name: playwright-report-shard-${{ matrix.shard }}-of-3');
  });

  test("each shard builds the site itself and runs every third test, never against a Preview (Q4)", () => {
    const run = steps(shard).find((s) => s.startsWith("name: Run this shard's tests"));
    expect(run).toContain('SHARD: ${{ matrix.shard }}');
    expect(run).toContain('if node scripts/test-shard.ts "$SHARD" 3 "$list"; then');
    expect(run).toContain('npm test -- --test-list="$list"');
    // No list, still a third of the tests.
    expect(run).toContain('npm test -- --shard="$SHARD/3"');
    // No BASE_URL, so playwright.config.ts's webServer builds and serves dist/.
    expect(shard).not.toContain('BASE_URL');
  });

  test('2 workers on CI (#145 measured 4 as no faster) and a fresh build per run', () => {
    const config = readFileSync('playwright.config.ts', 'utf8');
    expect(config).toContain('workers: process.env.CI ? 2 : undefined');
    // Not fullyParallel (Q4): measure-live's afterAll deletes a temp site its other tests share.
    expect(config).not.toContain('fullyParallel');
    expect(config).toContain('command: `npm run build && npm run serve -- ${PORT}`');
  });

  test('the browser and its apt packages come from a cache, and a miss installs as before and saves it (Q5)', () => {
    const names = steps(shard).map((s) => s.split('\n')[0]);
    const at = (name: string) => names.findIndex((n) => n.startsWith(`name: ${name}`));
    const order = ['Playwright version and runner image', 'Restore the browser cache', 'Hand apt the cached packages', 'Install Chromium', 'Keep the downloaded packages', 'Save the browser cache'].map(at);
    expect(order.every((i) => i > -1), names.join('\n')).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const step = (name: string) => steps(shard)[at(name)];
    expect(step('Restore the browser cache')).toContain('uses: actions/cache/restore@');
    expect(step('Restore the browser cache')).toContain('key: playwright-${{ runner.os }}-${{ runner.arch }}-${{ steps.pw.outputs.image }}-${{ steps.pw.outputs.version }}');
    for (const name of ['Restore the browser cache', 'Save the browser cache']) {
      expect(step(name)).toContain('~/.cache/ms-playwright');
      expect(step(name)).toContain('~/.cache/playwright-debs');
    }
    for (const name of ['Keep the downloaded packages', 'Save the browser cache']) {
      expect(step(name)).toContain("steps.browser-cache.outputs.cache-hit != 'true'");
    }
    // Every cache step is skipped on docs only, like the install itself.
    for (const i of order) expect(steps(shard)[i]).toContain("if: steps.docs.outputs.only != 'true'");
  });

  test('the whole-repo checks run once, in shard 1', () => {
    for (const cmd of ['npm run check', 'npm run check:toolkit']) {
      const step = steps(shard).find((s) => s.startsWith(`run: ${cmd}\n`));
      expect(step, cmd).toContain('matrix.shard == 1');
    }
  });
});

test.describe('the Build and test job', () => {
  const final = job(ci, 'test');

  test('`Build and test` is the name of exactly one job, the final one', () => {
    expect(ci.match(/name: Build and test\n/g)).toHaveLength(1);
    expect(final).toContain('name: Build and test\n');
    // A shard named "Build and test (1)" would be a second check the gate could misread.
    expect(job(ci, 'shard')).not.toContain('Build and test');
  });

  test('it waits for every shard and runs even when one failed, so it is never skipped', () => {
    expect(final).toContain('needs: shard');
    // Without always() a failed shard leaves it skipped, which the ruleset counts as passed.
    expect(final).toContain('if: always()');
  });

  test('it is green only when every shard passed', () => {
    const script = final.slice(final.indexOf('run: |') + 'run: |'.length).replace(/^ {10}/gm, '');
    const run = (shards: string) => {
      try {
        execFileSync('bash', ['-c', script], { env: { ...process.env, SHARDS: shards }, stdio: 'pipe' });
        return 'green';
      } catch {
        return 'red';
      }
    };
    expect(final).toContain('SHARDS: ${{ needs.shard.result }}');
    expect(run('success')).toBe('green');
    for (const result of ['failure', 'cancelled', 'skipped', '']) expect(run(result), result || 'empty').toBe('red');
  });

  test("the review gate still starts on CI finishing", () => {
    expect(ci).toMatch(/^name: CI\n/);
    expect(readFileSync('.github/workflows/review.yml', 'utf8')).toContain('workflows: [CI]');
  });
});

test.describe("the Reviewer's reading of the checks with shards beside them", () => {
  const run = (name: string, conclusion: string | null, status = 'completed'): CheckRun => ({ name, status, conclusion });
  const others = [run('URL parity on Preview', 'success'), run('Cloudflare Pages', 'success'), run('Policy check', 'success')];
  const shards = (...c: string[]) => c.map((conclusion, i) => run(`Test shard ${i + 1} of 3`, conclusion));

  test('all green is green', () => {
    const checks = [...shards('success', 'success', 'success'), run('Build and test', 'success'), ...others];
    expect(ciGreen(checks)).toBe(true);
    expect(redReasons(checks)).toEqual([]);
  });

  test('a red shard makes the pull request red, never green', () => {
    const checks = [...shards('success', 'failure', 'success'), run('Build and test', 'failure'), ...others];
    expect(ciGreen(checks)).toBe(false);
    expect(redReasons(checks)).toEqual(['`Build and test` is failure']);
  });

  test('green shards without `Build and test` finished are not green yet', () => {
    expect(ciGreen([...shards('success', 'success', 'success'), ...others])).toBe(false);
    expect(ciGreen([...shards('success', 'success', 'success'), run('Build and test', null, 'in_progress'), ...others])).toBe(false);
  });

  test('a skipped `Build and test` is not green', () => {
    expect(ciGreen([...shards('failure', 'success', 'success'), run('Build and test', 'skipped'), ...others])).toBe(false);
  });
});

test.describe('the round-robin split (Q4)', () => {
  const t = (file: string, ...titles: string[]): ListedTest => ({ project: 'chromium', file, titles });

  test('every test lands in exactly one shard, each file spread over all of them', () => {
    const tests = Array.from({ length: 10 }, (_, k) => k);
    const shards = [1, 2, 3].map((i) => roundRobin(tests, i, 3));
    expect(shards).toEqual([[0, 3, 6, 9], [1, 4, 7], [2, 5, 8]]);
    expect(shards.flat().sort((a, b) => a - b)).toEqual(tests);
    expect(() => roundRobin(tests, 4, 3)).toThrow();
    expect(() => roundRobin(tests, 0, 3)).toThrow();
  });

  test("reads Playwright's JSON listing in order, describes included and file titles left out", () => {
    const report = {
      suites: [
        {
          title: 'a.spec.ts',
          file: 'a.spec.ts',
          specs: [{ title: 'top', file: 'a.spec.ts', tests: [{ projectName: 'chromium' }] }],
          suites: [{ title: 'group', file: 'a.spec.ts', specs: [{ title: 'inner', file: 'a.spec.ts', tests: [{ projectName: 'chromium' }] }] }],
        },
        { title: 'b.spec.ts', file: 'b.spec.ts', specs: [{ title: 'only', file: 'b.spec.ts', tests: [{ projectName: 'chromium' }] }] },
      ],
    };
    expect(listedTests(report)).toEqual([t('a.spec.ts', 'top'), t('a.spec.ts', 'group', 'inner'), t('b.spec.ts', 'only')]);
  });

  test('writes test-list lines, and refuses a title the format would misread', () => {
    expect(testListLine(t('a.spec.ts', 'group', 'x > y'))).toBe('[chromium] › a.spec.ts › group › x > y');
    expect(testListLine(t('a.spec.ts', 'a › b'))).toBeNull();
    expect(testListLine(t('a.spec.ts', ' padded'))).toBeNull();
    expect(testListLine(t('a.spec.ts', ''))).toBeNull();
    // One unwritable title means no list at all, so ci.yml falls back to --shard.
    expect(() => shardList([t('a.spec.ts', 'ok'), t('a.spec.ts', 'a › b')], 1, 3)).toThrow();
    expect(() => shardList([], 1, 3)).toThrow();
    expect(shardList([t('a.spec.ts', 'one'), t('a.spec.ts', 'two'), t('b.spec.ts', 'three')], 2, 3)).toBe('[chromium] › a.spec.ts › two\n');
  });
});
