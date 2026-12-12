// Prints a Role's Claude Code settings for one ticket (#17 item 3, #80): the
// allowed and banned tools as permission rules. A ban wins over an allow, and
// in a non-interactive run anything not allowed is refused.
//
// #1289: a canary (MODE=canary) has no ticket and gets the same settings.
//
//   TICKET=123 ROLE=content-writer [MODE=canary] node .github/agents/tools.ts   (appends `settings=` to $GITHUB_OUTPUT when set)

import { appendFileSync } from 'node:fs';
import { roleTools } from './engine.ts';
import { CANARY_MODE } from './canary-request.ts';

const ticket = Number(process.env.TICKET) || 0;
const role = process.env.ROLE || 'developer';
if (!ticket && process.env.MODE !== CANARY_MODE) throw new Error('TICKET is required');
const { allowed, banned } = roleTools(role, ticket);
const settings = JSON.stringify({ permissions: { allow: allowed, deny: banned } });
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `settings=${settings}\n`);
console.log(settings);
