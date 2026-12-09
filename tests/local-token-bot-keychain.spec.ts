import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// #1169 (ADR-0019 decision 8): chesamel-bot's key lives in its own keychain,
// which asks once a session and locks itself when idle or asleep, so
// bot-token.mjs reads it from there and never locks it. The maintainer
// keychain still locks after every read; the reader stays in the login keychain.

test.describe("chesamel-bot's key comes from its own keychain (#1169)", () => {
  let dir: string;
  let server: Server;
  let api: string;
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
  const KEYS = {
    'chesamel-bot-app-id': '1',
    'chesamel-bot-private-key': pem,
    'chesamel-maintainer-app-id': '2',
    'chesamel-maintainer-private-key': pem,
    'chesamel-reader-app-id': '3',
    'chesamel-reader-private-key': pem,
  };

  test.beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'bot-keychain-'));
    // A stand-in for macOS's `security` that logs every call, one JSON array a line.
    const fake = join(dir, 'security');
    writeFileSync(
      fake,
      `#!/usr/bin/env node
const args = process.argv.slice(2);
require('fs').appendFileSync(process.env.SECURITY_LOG, JSON.stringify(args) + '\\n');
if (args[0] === 'lock-keychain') process.exit(0);
const value = JSON.parse(process.env.FAKE_KEYCHAIN)[args[2]];
if (value === undefined) process.exit(44);
process.stdout.write(value + '\\n');
`,
    );
    chmodSync(fake, 0o755);
    server = createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        res.writeHead(req.url?.endsWith('/installation') ? 200 : 201, { 'content-type': 'application/json' });
        res.end(JSON.stringify(req.url?.endsWith('/installation') ? { id: 42 } : { token: 'ghs_0123456789abcdefghijABCDEFGHIJ' }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    api = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  });

  test.afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });

  async function calls(args: string[]): Promise<string[][]> {
    const log = join(dir, `log-${args.join('') || 'bot'}`);
    writeFileSync(log, '');
    const code = await new Promise<number | null>((resolve) => {
      const child = spawn('node', ['scripts/bot-token.mjs', ...args], {
        env: { ...process.env, BOT_TOKEN_SECURITY: join(dir, 'security'), BOT_TOKEN_API: api, FAKE_KEYCHAIN: JSON.stringify(KEYS), SECURITY_LOG: log },
        stdio: 'ignore',
      });
      child.on('close', resolve);
    });
    expect(code).toBe(0);
    return readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  }

  test('the bot key is read from chesamel-bot.keychain-db, which is never locked by the script', async () => {
    const log = await calls([]);
    const keyRead = log.find((a) => a[0] === 'find-generic-password' && a[2] === 'chesamel-bot-private-key');
    expect(keyRead?.at(-1)).toMatch(/\/Library\/Keychains\/chesamel-bot\.keychain-db$/);
    expect(log.some((a) => a[0] === 'lock-keychain')).toBe(false);
  });

  test('the maintainer keychain is still locked straight after its read', async () => {
    const log = await calls(['--maintainer']);
    expect(log.some((a) => a[0] === 'lock-keychain' && /chesamel-maintainer\.keychain-db$/.test(a[1]))).toBe(true);
  });

  test('the reader key stays in the login keychain', async () => {
    const log = await calls(['--reader']);
    const keyRead = log.find((a) => a[0] === 'find-generic-password' && a[2] === 'chesamel-reader-private-key');
    expect(keyRead).toEqual(['find-generic-password', '-s', 'chesamel-reader-private-key', '-w']);
  });
});
