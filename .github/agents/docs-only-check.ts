// ci.yml's "Docs only?" step (#132). Reads the pull request's changed files
// through the API and writes only=true or only=false to $GITHUB_OUTPUT.
// Any error means only=false: the full run (fails closed).
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo PR_NUMBER=1 CHANGED_FILES=3 node .github/agents/docs-only-check.ts

import { appendFileSync } from 'node:fs';
import type { ChangedFile } from './docs-only.ts';

let only = false;
try {
  // Both load inside the try, so a missing or broken rule file means the full run too.
  const { isDocsOnly } = await import('./docs-only.ts');
  const { all } = await import('./github.ts');
  const number = Number(process.env.PR_NUMBER);
  if (!number) throw new Error('PR_NUMBER is required');
  const files = await all<ChangedFile>(`/pulls/${number}/files`, 3000);
  only = isDocsOnly(files, Number(process.env.CHANGED_FILES));
  console.log(`#${number}: ${files.length} changed file(s); docs only: ${only}`);
  for (const f of files) console.log(`  ${f.previous_filename ? `${f.previous_filename} -> ` : ''}${f.filename}`);
} catch (e) {
  console.log(`::warning::Couldn't tell whether only docs changed, so everything runs: ${(e as Error).message}`);
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `only=${only}\n`);
