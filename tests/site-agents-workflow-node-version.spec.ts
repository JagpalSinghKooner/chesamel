import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';

// #175's rehearsal: a job that sparse-checks-out with cone mode off gets no
// root files, so `setup-node` with `node-version-file: .node-version` failed
// and the rollback never ran. Every such job must list .node-version itself.

for (const file of readdirSync('.github/workflows').filter((f) => f.endsWith('.yml'))) {
  test(`${file}: a job without cone mode that reads .node-version checks it out`, () => {
    const text = readFileSync(`.github/workflows/${file}`, 'utf8');
    for (const job of text.split(/\n {2}(?=[\w-]+:\n)/).slice(1)) {
      if (!/sparse-checkout-cone-mode: false/.test(job) || !/node-version-file: \.node-version/.test(job)) continue;
      const list = job.match(/sparse-checkout: \|\n((?: {12}.+\n)+)/)?.[1] ?? '';
      expect(list, `${file}: ${job.split('\n')[0]}`).toMatch(/^\s+\.node-version$/m);
    }
  });
}
