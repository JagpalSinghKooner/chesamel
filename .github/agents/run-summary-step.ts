// The work job's "Run summary" step (#156), in every Role's workflow. Reads the
// execution file, writes the summary into the step summary, and passes it to
// the report job as the output `summary` (base64 JSON). It never fails the job.
//
//   EXECUTION_FILE=… node .github/agents/run-summary-step.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { encode, render, summarise } from './run-summary.ts';

try {
  const summary = summarise(readFileSync(process.env.EXECUTION_FILE ?? '', 'utf8'));
  const markdown = render(summary);
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Run summary\n\n${markdown}\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `summary=${encode(summary)}\n`);
} catch (e) {
  console.log(`::warning::No run summary: ${(e as Error).message}`);
}
