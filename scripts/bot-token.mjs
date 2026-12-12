#!/usr/bin/env node
// Mints a one-hour installation token for this repo from a GitHub App key kept
// in the Mac's Keychain, and prints it (#23, ADR-0009 decisions 15 and 26).
//
//   T=$(node scripts/bot-token.mjs) && [ -n "$T" ] && export GH_TOKEN=$T               # chesamel-bot
//   T=$(node scripts/bot-token.mjs --maintainer) && [ -n "$T" ] && export GH_TOKEN=$T  # chesamel-maintainer
//   T=$(node scripts/bot-token.mjs --reader) && [ -n "$T" ] && export GH_TOKEN=$T      # chesamel-reader, reads only
//   T=$(node scripts/bot-token.mjs --pm-review) && [ -n "$T" ] && PM_ACCOUNT=yes GH_TOKEN=$T gh api --method POST \
//     repos/JagpalSinghKooner/chesamel/pulls/<n>/reviews -f event=APPROVE -f commit_id=<sha>   # the Project Manager's approval
//
// --pm-review (#1167, ADR-0019 decision 8) prints the Project Manager's review-only
// token (fine-grained, Pull requests write on this repository only, made in #1169),
// read from its own keychain, which asks for its password on every read and is
// locked straight after. It is used only for an approval the Project Manager named
// in the chat, at the head shown to them; require-bot-token.sh refuses it anywhere else.
//
// A failed mint prints nothing on stdout and exits 1 (#446). Never
// `export GH_TOKEN=$(node scripts/bot-token.mjs)`: export hides the failure,
// GH_TOKEN ends up empty, and gh falls back to the Project Manager's own login.
// .claude/hooks/require-bot-token.sh refuses a GitHub write that could run so.
//
// Local windows read GitHub with --reader, which has its own 5,000 calls an
// hour, and use chesamel-bot only to write (ADR-0012). Until the reader App's
// Keychain entries exist, --reader falls back to a read-only chesamel-bot token
// and says so on stderr.
//
// The token is always downscoped: it asks for fewer rights than the App holds,
// and never Checks write (only #24's verdict job may have that).
// No dependencies beyond Node's own modules.

import { execFileSync } from 'node:child_process';
import { createSign } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';

const REPO = 'JagpalSinghKooner/chesamel';

// Test seams for tests/local-token-guard.spec.ts, unset in normal use: a stand-in
// for macOS's `security`, and a local API (http://127.0.0.1 or localhost only).
const SECURITY = process.env.BOT_TOKEN_SECURITY || 'security';
const LOCAL_API = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/;
const API = LOCAL_API.test(process.env.BOT_TOKEN_API ?? '') ? process.env.BOT_TOKEN_API : 'https://api.github.com';
const MAINTAINER_KEYCHAIN = join(homedir(), 'Library/Keychains/chesamel-maintainer.keychain-db');
// The Project Manager's review-only token (#1167, made in #1169).
const PM_REVIEW = {
  service: 'chesamel-pm-review-token',
  account: 'chesamel',
  keychain: join(homedir(), 'Library/Keychains/chesamel-pm-review.keychain-db'),
};
// chesamel-bot's Mac-only key (#1169, ADR-0019 decision 8): its own keychain, which
// asks for its password once a session and locks itself after 30 minutes idle
// and when the Mac sleeps, so nothing reads it silently while the Project Manager is away.
const BOT_KEYCHAIN = join(homedir(), 'Library/Keychains/chesamel-bot.keychain-db');

const APPS = {
  bot: {
    appIdService: 'chesamel-bot-app-id',
    keyService: 'chesamel-bot-private-key',
    keyKeychain: BOT_KEYCHAIN,
    lockAfterRead: false, // the keychain locks itself when idle or asleep
    permissions: { contents: 'write', issues: 'write', pull_requests: 'write' },
  },
  maintainer: {
    appIdService: 'chesamel-maintainer-app-id',
    keyService: 'chesamel-maintainer-private-key',
    // Its own keychain, so macOS asks for that keychain's password on every read (#74).
    keyKeychain: MAINTAINER_KEYCHAIN,
    lockAfterRead: true,
    permissions: { contents: 'write', pull_requests: 'write', workflows: 'write' },
  },
  reader: {
    appIdService: 'chesamel-reader-app-id',
    keyService: 'chesamel-reader-private-key',
    keyKeychain: null, // login keychain, so minting asks for no password
    permissions: { contents: 'read', issues: 'read', pull_requests: 'read', checks: 'read', actions: 'read' },
  },
};

// chesamel-bot downscoped to reads, for --reader before the reader App exists.
const BOT_READ_ONLY = { ...APPS.bot, permissions: { contents: 'read', issues: 'read', pull_requests: 'read' } };

function readKeychain(service, keychain, lockAfterRead = false, account = null) {
  const args = ['find-generic-password', '-s', service];
  if (account) args.push('-a', account);
  args.push('-w');
  if (keychain) args.push(keychain);
  try {
    return execFileSync(SECURITY, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } finally {
    // Lock the maintainer keychain straight after the read, whether it worked or not.
    if (keychain && lockAfterRead) {
      try {
        execFileSync(SECURITY, ['lock-keychain', keychain], { stdio: 'ignore' });
      } catch {}
    }
  }
}

// `security -w` prints a multi-line value hex-encoded, so a PEM comes back as hex (#74).
function decodeKey(value) {
  if (value.startsWith('-----BEGIN')) return value;
  if (/^[0-9a-fA-F]+$/.test(value)) return Buffer.from(value, 'hex').toString('utf8');
  throw new Error('Keychain value is neither a PEM key nor hex');
}

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

function appJwt(appId, privateKey) {
  const now = Math.floor(Date.now() / 1000);
  // iat 60s in the past allows for clock drift; GitHub caps exp at 10 minutes.
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  return `${header}.${payload}.${signer.sign(privateKey, 'base64url')}`;
}

async function github(path, jwt, body) {
  const res = await fetch(`${API}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${jwt}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'chesamel-bot-token',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`GitHub ${res.status} on ${path}: ${data.message}`);
  return data;
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== '--maintainer' && a !== '--reader' && a !== '--pm-review');
  if (unknown.length) throw new Error(`Unknown argument: ${unknown.join(' ')}`);
  if (args.length > 1) throw new Error('Pass at most one of --maintainer, --reader and --pm-review');
  if (args[0] === '--pm-review') {
    // No App and no GitHub call: the stored token itself, locked again straight after (#1167).
    const token = readKeychain(PM_REVIEW.service, PM_REVIEW.keychain, true, PM_REVIEW.account);
    if (!/^(?:github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(token)) throw new Error('The review token in the Keychain is not a GitHub token');
    process.stdout.write(token + '\n');
    return;
  }
  let app = APPS[args.includes('--maintainer') ? 'maintainer' : args.includes('--reader') ? 'reader' : 'bot'];

  let appId;
  try {
    appId = readKeychain(app.appIdService, null);
  } catch (err) {
    if (app !== APPS.reader) throw err;
    console.error('bot-token: chesamel-reader is not in the Keychain yet; using a read-only chesamel-bot token (ADR-0012)');
    app = BOT_READ_ONLY;
    appId = readKeychain(app.appIdService, null);
  }
  const privateKey = decodeKey(readKeychain(app.keyService, app.keyKeychain, app.lockAfterRead));
  const jwt = appJwt(appId, privateKey);

  const installation = await github(`/repos/${REPO}/installation`, jwt);
  const repoName = REPO.split('/')[1];
  const token = await github(`/app/installations/${installation.id}/access_tokens`, jwt, {
    repositories: [repoName],
    permissions: app.permissions,
  });
  // Print only a real token: anything else is a failed mint (#446). GitHub's
  // installation tokens now carry `.` and `-` (about 390 characters, 6 Dec 2026).
  if (typeof token.token !== 'string' || !/^[A-Za-z0-9_.-]{20,}$/.test(token.token)) {
    throw new Error('GitHub answered without a token');
  }
  process.stdout.write(token.token + '\n');
}

main().catch((err) => {
  console.error(`bot-token: ${err.message}`);
  process.exit(1);
});
