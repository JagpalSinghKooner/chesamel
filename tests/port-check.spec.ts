import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { createServer, type Server } from 'node:net';
import { parseLsof, parseSs, portHolder, portProblem, portTakenMessage, probePort } from '../scripts/port-check';

// The port check playwright.config.ts runs before starting its server (#180):
// a taken port stops the run at once, naming the holder and a free port.

function listen(port = 0): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(port, () => resolve(server));
  });
}
const portOf = (server: Server) => (server.address() as { port: number }).port;
const close = (server: Server) => new Promise((resolve) => server.close(resolve));

test('a free port passes quietly', async () => {
  const server = await listen();
  const port = portOf(server);
  await close(server);
  expect(probePort(port).free).toBe(true);
  expect(portProblem(port)).toBeNull();
});

test('a taken port stops with the holder and a free port to run with', async () => {
  const server = await listen();
  const port = portOf(server);
  try {
    const started = Date.now();
    const { free, suggestion } = probePort(port);
    expect(free).toBe(false);
    expect(suggestion).toBeGreaterThan(port);
    expect(probePort(suggestion!).free).toBe(true);
    expect(portProblem(port)).toMatch(new RegExp(`Port ${port} is taken by .*run with \`PORT=\\d+\``, 's'));
    expect(Date.now() - started).toBeLessThan(10_000);
    // This test's own process holds it; lsof or ss names it where either is installed.
    const holder = portHolder(port);
    if (holder) {
      expect(holder.pid).toBe(process.pid);
      expect(portProblem(port)).toContain(`process ${process.pid} (`);
    }
  } finally {
    await close(server);
  }
});

test('a port held only on 127.0.0.1 counts as taken', async () => {
  const server = await new Promise<Server>((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    expect(probePort(portOf(server)).free).toBe(false);
  } finally {
    await close(server);
  }
});

test('the message names the PID and command, and says how to rerun', () => {
  expect(portTakenMessage(4321, { pid: 1234, command: 'node scripts/serve-dist.ts 4321' }, 4322)).toBe(
    'Port 4321 is taken by process 1234 (node scripts/serve-dist.ts 4321), so the tests can\'t start their own server on it.\n' +
      'It is never reused or stopped: run with `PORT=4322`, which is free.',
  );
  expect(portTakenMessage(4321, null, null)).toContain('another process (its PID could not be read)');
  expect(portTakenMessage(4321, null, null)).toContain('run with `PORT=<a free port>`.');
});

test('lsof and ss output are read for the PID and command', () => {
  expect(parseLsof('p5678\ncnode\nf21\n')).toEqual({ pid: 5678, command: 'node' });
  expect(parseLsof('')).toBeNull();
  expect(parseSs('LISTEN 0 511 *:4399 *:* users:(("astro",pid=91,fd=24))\n')).toEqual({ pid: 91, command: 'astro' });
  expect(parseSs('')).toBeNull();
});

test('a bad PORT is refused', () => {
  expect(() => probePort(70000)).toThrow('PORT must be a whole number');
  expect(() => probePort(Number('abc'))).toThrow('PORT must be a whole number');
});

test('a run whose port is taken stops within seconds with the message', async () => {
  const server = await listen();
  const port = portOf(server);
  try {
    // Not this worker's own variables: the run must look like one started by hand.
    const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port) };
    for (const name of Object.keys(env)) if (name === 'BASE_URL' || name.startsWith('TEST_')) delete env[name];
    const started = Date.now();
    // --list loads the config the way a run does, without building the site.
    const run = spawnSync('npx', ['playwright', 'test', '--list', 'tests/port-check.spec.ts'], {
      encoding: 'utf8',
      env,
      timeout: 60_000,
    });
    expect(run.status).not.toBe(0);
    expect(run.stdout + run.stderr).toContain(`Port ${port} is taken by`);
    expect(Date.now() - started).toBeLessThan(30_000);
  } finally {
    await close(server);
  }
});
