// Prints the Reviewer's Claude Code settings and arguments (#24 item 2): the
// allowed and banned tools as permission rules, and `--model`, `--max-turns`
// and `--json-schema` (Q1, Q4). In a non-interactive run anything not allowed
// is refused, and a ban wins over an allow.
//
//   MODEL=… PREVIEW=https://… node .github/agents/review-tools.ts   (appends settings= and args= to $GITHUB_OUTPUT when set)

import { appendFileSync, readFileSync } from 'node:fs';
import { REVIEW_MAX_TURNS, reviewerTools } from './review-rules.ts';
import { SESSION_TOOLS_ARG } from './session-tools.ts';
import { modelSettings } from './model-settings.ts';

const model = process.env.MODEL ?? '';
if (!/^[a-z0-9.-]+$/.test(model)) throw new Error('MODEL (the AGENT_MODEL variable) is required');

// #1162: with the sandbox, its network list and no Read outside the workspace.
const settings = JSON.stringify(modelSettings(reviewerTools(process.env.PREVIEW || null)));

// claude_args is split like a shell line, so the schema goes in single quotes
// and must hold none itself; `$comment` is only for people reading the file.
const { $comment: _, ...schema } = JSON.parse(readFileSync('.github/agents/review-verdict.schema.json', 'utf8'));
const json = JSON.stringify(schema);
if (json.includes("'")) throw new Error('The verdict schema must not contain a single quote');
const args = `--model ${model} --max-turns ${REVIEW_MAX_TURNS} ${SESSION_TOOLS_ARG} --json-schema '${json}'`;

if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `settings=${settings}\nargs=${args}\n`);
console.log(settings);
console.log(args);
