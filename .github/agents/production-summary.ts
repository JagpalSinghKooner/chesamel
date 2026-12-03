// Writes a manual production check's run summary (#256). Run by
// .github/workflows/production-check.yml's check job on a workflow_dispatch
// run only, which only reports: no rollback, no production-red issue.
//
//   CHECK_URL=… PAGES_OUTCOME=… RED=… FAILURES_FILE=failures.json
//   GITHUB_STEP_SUMMARY=… node .github/agents/production-summary.ts

import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { failedPages, manualSummary, type JsonReport } from './production-rules.ts';

const file = process.env.FAILURES_FILE;
const red = process.env.RED ?? '';
const failures = red === 'true' && file && existsSync(file) ? failedPages(JSON.parse(readFileSync(file, 'utf8')) as JsonReport) : [];
const summary = manualSummary({ url: process.env.CHECK_URL ?? '', outcome: process.env.PAGES_OUTCOME ?? '', red, failures });
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
