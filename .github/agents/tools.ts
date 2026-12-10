// Prints a Role's Claude Code settings for one ticket (#17 item 3, #80): the
// allowed and banned tools as permission rules. A ban wins over an allow, and
// in a non-interactive run anything not allowed is refused.
//
//   TICKET=123 ROLE=content-writer node .github/agents/tools.ts   (appends `settings=` to $GITHUB_OUTPUT when set)

import { appendFileSync } from 'node:fs';
import { roleTools } from './engine.ts';

const ticket = Number(process.env.TICKET);
const role = process.env.ROLE || 'developer';
if (!ticket) throw new Error('TICKET is required');
const { allowed, banned } = roleTools(role, ticket);
const settings = JSON.stringify({ permissions: { allow: allowed, deny: banned } });
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `settings=${settings}\n`);
console.log(settings);
