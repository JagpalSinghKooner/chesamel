// Prints Consolidation's Claude Code settings and arguments (#26, Q99): the
// allowed and banned tools as permission rules, and `--model`, `--max-turns`
// and `--json-schema`. Read only, like the Coordinator's.
//
//   MODEL=… node .github/agents/consolidation-tools.ts   (appends settings= and args= to $GITHUB_OUTPUT when set)

import { appendFileSync, readFileSync } from 'node:fs';
import { MAX_TURNS, consolidationTools } from './consolidation-rules.ts';

const model = process.env.MODEL ?? '';
if (!/^[a-z0-9.-]+$/.test(model)) throw new Error('MODEL (the AGENT_MODEL variable) is required');

const { allowed, banned } = consolidationTools();
const settings = JSON.stringify({ permissions: { allow: allowed, deny: banned } });

// claude_args is split like a shell line, so the schema goes in single quotes
// and must hold none itself; `$comment` is only for people reading the file.
const { $comment: _, ...schema } = JSON.parse(readFileSync('.github/agents/consolidation-output.schema.json', 'utf8'));
const json = JSON.stringify(schema);
if (json.includes("'")) throw new Error('The output schema must not contain a single quote');
const args = `--model ${model} --max-turns ${MAX_TURNS} --json-schema '${json}'`;

if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `settings=${settings}\nargs=${args}\n`);
console.log(settings);
console.log(args);
