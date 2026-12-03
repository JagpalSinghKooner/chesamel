// The work job's "Run summary" step (#156), in every Role's workflow and the
// Reviewer's (#171). Reads the execution file, writes the summary into the
// step summary, and passes it to the report, apply or verdict job as the
// output `summary` (base64 JSON). It never fails the job.
//
// #171 Q2: the summary also marks each Required step (the Role's
// `## Required steps` in its run rules, from this script's own checkout of
// main) whose command was refused and never ran successfully afterwards.
// The Role is ROLE, else read from the workflow file's name.
//
//   EXECUTION_FILE=… [ROLE=developer] node .github/agents/run-summary-step.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encode, render, summarise } from './run-summary.ts';
import { blockedSteps, isRequiredRole, requiredSteps, roleFromWorkflowRef } from './required-steps.ts';

try {
  const text = readFileSync(process.env.EXECUTION_FILE ?? '', 'utf8');
  const summary = summarise(text);
  try {
    const role = isRequiredRole(process.env.ROLE) ? process.env.ROLE : roleFromWorkflowRef(process.env.GITHUB_WORKFLOW_REF);
    if (role) {
      const blocked = blockedSteps(text, requiredSteps(role, dirname(fileURLToPath(import.meta.url))));
      if (blocked.length) summary.blocked = blocked;
    } else console.log('::notice::No Role for this run, so no Required steps were checked');
  } catch (e) {
    console.log(`::warning::Required steps not checked: ${(e as Error).message}`);
  }
  const markdown = render(summary);
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Run summary\n\n${markdown}\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `summary=${encode(summary)}\n`);
} catch (e) {
  console.log(`::warning::No run summary: ${(e as Error).message}`);
}
