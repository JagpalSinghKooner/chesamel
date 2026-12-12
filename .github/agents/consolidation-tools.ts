// Prints Consolidation's Claude Code settings and arguments (#26, Q99): the
// allowed and banned tools as permission rules, and `--model`, `--max-turns`
// and `--json-schema`. Read only, like the Coordinator's.
//
// The schema carries this run's ids as enums (#323): the open hiccups on
// main's checkout, the batch on the pinned `diaries` commit plus the older
// entries on main, and the Roles on main plus Company Knowledge, so Claude
// Code sends a miscopied id back to the model before it ends.
//
// #1291: with CANARY=true (consolidation.yml's canary, ADR-0020), the same
// settings, but the reader canary's fixed answer shape and its cap of 20
// turns, and no batch to read.
//
//   MODEL=… DIARIES=<sha or empty> [CANARY=true] node .github/agents/consolidation-tools.ts   (appends settings= and args= to $GITHUB_OUTPUT when set)

import { appendFileSync, readFileSync } from 'node:fs';
import { claudeArgs, consolidationTools, openTicketsFromEnv, runSchema } from './consolidation-rules.ts';
import { batchAndHistory, countingFromEnv, rolesOnMain, runHiccups } from './consolidation-git.ts';
import { CANARY_MAX_TURNS } from './canary-rules.ts';

const model = process.env.MODEL ?? '';
const canary = process.env.CANARY === 'true';

const { allowed, banned } = consolidationTools();
const settings = JSON.stringify({ permissions: { allow: allowed, deny: banned } });

function realSchema() {
  const { batch, history } = batchAndHistory(process.env.DIARIES ?? '');
  const base = JSON.parse(readFileSync('.github/agents/consolidation-output.schema.json', 'utf8'));
  // #635: `existing` names only an open ticket the context file shows (OPEN_TICKETS, from the daily check).
  const tickets = openTicketsFromEnv(process.env.OPEN_TICKETS).map((t) => t.number);
  return runSchema(base, { roles: rolesOnMain(), entries: [...batch, ...history], hiccups: runHiccups('HEAD', countingFromEnv()).map((h) => h.id), tickets });
}

function canarySchema() {
  const { $comment: _, ...schema } = JSON.parse(readFileSync('.github/agents/canary-reader.schema.json', 'utf8'));
  return schema as Record<string, unknown>;
}

const args = canary ? claudeArgs(model, canarySchema(), CANARY_MAX_TURNS) : claudeArgs(model, realSchema());

if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `settings=${settings}\nargs=${args}\n`);
console.log(settings);
console.log(args);
