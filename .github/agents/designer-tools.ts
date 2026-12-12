// Prints the Designer's Claude Code settings and arguments (#81, Q75): the
// allowed and banned tools as permission rules, and `--model`, `--max-turns`
// and `--json-schema`. Read only, like the Coordinator's.
//
// #1291: with CANARY=true (role-designer.yml in mode `canary`, ADR-0020), the
// same settings, but the reader canary's fixed answer shape and its cap of 20
// turns.
//
//   MODEL=… [CANARY=true] node .github/agents/designer-tools.ts   (appends settings= and args= to $GITHUB_OUTPUT when set)

import { appendFileSync, readFileSync } from 'node:fs';
import { DESIGNER_MAX_TURNS, designerTools } from './designer-rules.ts';
import { SESSION_TOOLS_ARG } from './session-tools.ts';
import { CANARY_MAX_TURNS } from './canary-rules.ts';

const canary = process.env.CANARY === 'true';

const model = process.env.MODEL ?? '';
if (!/^[a-z0-9.-]+$/.test(model)) throw new Error('MODEL (the AGENT_MODEL variable) is required');

const { allowed, banned } = designerTools();
const settings = JSON.stringify({ permissions: { allow: allowed, deny: banned } });

// claude_args is split like a shell line, so the schema goes in single quotes
// and must hold none itself; `$comment` is only for people reading the file.
const { $comment: _, ...schema } = JSON.parse(readFileSync(`.github/agents/${canary ? 'canary-reader' : 'designer-output'}.schema.json`, 'utf8'));
const json = JSON.stringify(schema);
if (json.includes("'")) throw new Error('The output schema must not contain a single quote');
const args = `--model ${model} --max-turns ${canary ? CANARY_MAX_TURNS : DESIGNER_MAX_TURNS} ${SESSION_TOOLS_ARG} --json-schema '${json}'`;

if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `settings=${settings}\nargs=${args}\n`);
console.log(settings);
console.log(args);
