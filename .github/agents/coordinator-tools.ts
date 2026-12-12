// Prints the Coordinator's Claude Code settings and arguments (#79, Q60, Q62):
// the allowed and banned tools as permission rules, and `--model`,
// `--max-turns` and `--json-schema`. Read only, like the Reviewer's.
//
// #1291: MODE=canary (ADR-0020) gets a split's read-only settings, the reader
// canary's fixed answer shape and its cap of 20 turns.
//
//   MODEL=… MODE=split node .github/agents/coordinator-tools.ts   (appends settings= and args= to $GITHUB_OUTPUT when set)

import { appendFileSync, readFileSync } from 'node:fs';
import { COORDINATOR_MAX_TURNS, MODES, coordinatorTools, measures, type Mode } from './coordinator-rules.ts';
import { SESSION_TOOLS_ARG } from './session-tools.ts';
import { CANARY_MAX_TURNS, CANARY_MODE } from './canary-rules.ts';

const model = process.env.MODEL ?? '';
const mode = process.env.MODE as Mode | 'watch' | 'refresh' | typeof CANARY_MODE;
const all = [...MODES, 'watch', 'refresh', CANARY_MODE];
if (!/^[a-z0-9.-]+$/.test(model)) throw new Error('MODEL (the AGENT_MODEL variable) is required');
if (!all.includes(mode)) throw new Error(`MODE must be ${all.join(', ')}`);
const canary = mode === CANARY_MODE;

// #632, #633, #920: watch, refresh and intake read only, as a split does; only check and (#950) pr-check measure a Preview.
const { allowed, banned } = coordinatorTools(measures(mode) ? (mode as Mode) : 'split');
const settings = JSON.stringify({ permissions: { allow: allowed, deny: banned } });

// claude_args is split like a shell line, so the schema goes in single quotes
// and must hold none itself; `$comment` is only for people reading the file.
const { $comment: _, ...schema } = JSON.parse(readFileSync(`.github/agents/${canary ? 'canary-reader' : 'coordinator-output'}.schema.json`, 'utf8'));
const json = JSON.stringify(schema);
if (json.includes("'")) throw new Error('The output schema must not contain a single quote');
const args = `--model ${model} --max-turns ${canary ? CANARY_MAX_TURNS : COORDINATOR_MAX_TURNS} ${SESSION_TOOLS_ARG} --json-schema '${json}'`;

if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `settings=${settings}\nargs=${args}\n`);
console.log(settings);
console.log(args);
