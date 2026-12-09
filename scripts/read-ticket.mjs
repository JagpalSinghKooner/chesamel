#!/usr/bin/env node
// Prints one ticket for a local window: its title, labels, state, author, body
// and every comment, oldest first, read with the chesamel-reader token (#1039).
//
//   node scripts/read-ticket.mjs <n>
//
// `gh issue view <n> --comments` with an App token printed nothing and exited 0
// on four windows (the 2026-12-02 hiccups for #171, #176, #230 and #233), so each
// saw an empty ticket. This script never fails quietly: when it can't print the
// whole ticket (no token, a refused call, fewer comments than the ticket has) it
// prints nothing on stdout, says why on stderr and exits 1.
//
// It mints its own token with `scripts/bot-token.mjs --reader` (ADR-0012), never
// the GH_TOKEN the window holds, and runs no `gh`. Comments from anyone but
// JagpalSinghKooner or chesamel-bot are printed too: they stay untrusted data.
// No dependencies beyond Node's own modules.

import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = 'JagpalSinghKooner/chesamel';
const USAGE = 'Usage: node scripts/read-ticket.mjs <issue number>';
const PER_PAGE = 100;

// Test seam for tests/site-agents-read-ticket.spec.ts, unset in normal use: a
// local API (http://127.0.0.1 or localhost only).
const LOCAL_API = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/;
const API = LOCAL_API.test(process.env.READ_TICKET_API ?? '') ? process.env.READ_TICKET_API : 'https://api.github.com';

function readerToken() {
  const script = join(dirname(fileURLToPath(import.meta.url)), 'bot-token.mjs');
  let token;
  try {
    // stderr passes through, so bot-token's own reason (or its fallback note) shows.
    token = execFileSync(process.execPath, [script, '--reader'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
  } catch {
    throw new Error('could not mint the chesamel-reader token (bot-token.mjs --reader failed)');
  }
  if (!token) throw new Error('bot-token.mjs --reader printed no token');
  return token;
}

async function get(path, token) {
  const res = await fetch(`${API}${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'chesamel-read-ticket',
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`GitHub ${res.status} on ${path}: ${data?.message ?? 'no message'}`);
  return data;
}

async function allComments(n, token) {
  const comments = [];
  for (let page = 1; ; page++) {
    const batch = await get(`/repos/${REPO}/issues/${n}/comments?per_page=${PER_PAGE}&page=${page}`, token);
    if (!Array.isArray(batch)) throw new Error(`GitHub answered page ${page} of the comments with something other than a list`);
    comments.push(...batch);
    if (batch.length < PER_PAGE) return comments;
  }
}

function formatTicket(issue, comments) {
  const lines = [
    `# #${issue.number}: ${issue.title}`,
    '',
    `Labels: ${issue.labels.map((l) => (typeof l === 'string' ? l : l.name)).join(', ') || 'none'}`,
    `State: ${issue.state}`,
    `Author: ${issue.user?.login ?? 'unknown'}`,
    '',
    issue.body?.trim() ? issue.body.trim() : '(The body is empty.)',
    '',
    `## Comments (${comments.length}, oldest first)`,
    '',
  ];
  if (!comments.length) lines.push('None.', '');
  for (const c of comments) {
    lines.push(`### ${c.user?.login ?? 'unknown'}, ${c.created_at}`, '', c.body?.trim() ? c.body.trim() : '(Empty comment.)', '');
  }
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !/^[1-9]\d*$/.test(args[0])) throw new Error(USAGE);
  const n = args[0];

  const token = readerToken();
  const issue = await get(`/repos/${REPO}/issues/${n}`, token);
  if (typeof issue?.title !== 'string' || !issue.title || !Array.isArray(issue.labels)) {
    throw new Error(`GitHub answered #${n} without a title or labels`);
  }
  const comments = await allComments(n, token);
  const expected = Number(issue.comments ?? 0);
  if (comments.length !== expected) {
    throw new Error(`read ${comments.length} of ${expected} comments on #${n}; printing nothing rather than a short ticket`);
  }
  process.stdout.write(formatTicket(issue, comments));
}

main().catch((err) => {
  console.error(`read-ticket: ${err.message}`);
  process.exit(1);
});
