// Prints a Role's Claude Code settings for one ticket (#17 item 3, #80): the
// allowed and banned tools as permission rules. A ban wins over an allow, and
// in a non-interactive run anything not allowed is refused.
//
//   TICKET=123 ROLE=content-writer node .github/agents/tools.ts   (appends `settings=` to $GITHUB_OUTPUT when set)

import { appendFileSync } from 'node:fs';
import { roleTools } from './engine.ts';
import { modelSettings } from './model-settings.ts';

const ticket = Number(process.env.TICKET);
const role = process.env.ROLE || 'developer';
if (!ticket) throw new Error('TICKET is required');
// #1162: with the sandbox, its network list and no Read outside the workspace.
const settings = JSON.stringify(modelSettings(roleTools(role, ticket)));
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `settings=${settings}\n`);
console.log(settings);
