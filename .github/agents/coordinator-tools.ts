// Prints the Coordinator's Claude Code settings and arguments (#79, Q60, Q62):
// the allowed and banned tools as permission rules, and `--model`,
// `--max-turns` and `--json-schema`. Read only, like the Reviewer's.
//
//   MODEL=… MODE=split node .github/agents/coordinator-tools.ts   (appends settings= and args= to $GITHUB_OUTPUT when set)

import { appendFileSync, readFileSync } from 'node:fs';
import { COORDINATOR_MAX_TURNS, MODES, coordinatorTools, measures, type Mode } from './coordinator-rules.ts';
import { SESSION_TOOLS_ARG } from './session-tools.ts';
import { modelSettings } from './model-settings.ts';

const model = process.env.MODEL ?? '';
const mode = process.env.MODE as Mode | 'watch' | 'refresh';
if (!/^[a-z0-9.-]+$/.test(model)) throw new Error('MODEL (the AGENT_MODEL variable) is required');
if (![...MODES, 'watch', 'refresh'].includes(mode)) throw new Error(`MODE must be ${[...MODES, 'watch', 'refresh'].join(', ')}`);

// #632, #633, #920: watch, refresh and intake read only, as a split does; only check and (#950) pr-check measure a Preview.
// #1162: with the sandbox, its network list and no Read outside the workspace.
const settings = JSON.stringify(modelSettings(coordinatorTools(measures(mode) ? (mode as Mode) : 'split')));

// claude_args is split like a shell line, so the schema goes in single quotes
// and must hold none itself; `$comment` is only for people reading the file.
const { $comment: _, ...schema } = JSON.parse(readFileSync('.github/agents/coordinator-output.schema.json', 'utf8'));
const json = JSON.stringify(schema);
if (json.includes("'")) throw new Error('The output schema must not contain a single quote');
const args = `--model ${model} --max-turns ${COORDINATOR_MAX_TURNS} ${SESSION_TOOLS_ARG} --json-schema '${json}'`;

if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `settings=${settings}\nargs=${args}\n`);
console.log(settings);
console.log(args);
