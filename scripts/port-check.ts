// Local test runs fail loudly when their port is taken (#180). playwright.config.ts
// calls assertPortFree before Playwright starts its web server: a leftover server
// on the port otherwise made the run wait 2 minutes and time out. It never reuses
// or stops the other process, it only names it and suggests a free port.

import { spawnSync } from 'node:child_process';

export interface PortHolder {
  pid: number;
  command: string;
}

// Runs in a child process, since config loading is synchronous and Node has no
// synchronous listen. Tries each address the way scripts/serve-dist.ts listens
// (all addresses) and the two that `localhost` can mean; an address the machine
// lacks (no IPv6) doesn't count as taken. Prints whether `port` is free and the
// first free port above it.
const PROBE = `
const { createServer } = require('node:net');
const tryListen = (port, host) => new Promise((resolve) => {
  const server = createServer();
  server.once('error', (error) => resolve(error.code === 'EADDRNOTAVAIL' || error.code === 'EAFNOSUPPORT'));
  server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
});
const isFree = async (port) => {
  for (const host of [undefined, '127.0.0.1', '::1']) if (!(await tryListen(port, host))) return false;
  return true;
};
(async () => {
  const port = Number(process.argv[1]);
  const free = await isFree(port);
  let suggestion = null;
  for (let p = port + 1; p <= Math.min(port + 200, 65535) && suggestion === null; p++) if (await isFree(p)) suggestion = p;
  process.stdout.write(JSON.stringify({ free, suggestion }));
})();
`;

export function probePort(port: number): { free: boolean; suggestion: number | null } {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`PORT must be a whole number from 1 to 65535, not ${port}`);
  const run = spawnSync(process.execPath, ['-e', PROBE, String(port)], { encoding: 'utf8', timeout: 15_000 });
  if (run.status !== 0) throw new Error(`Could not check port ${port}: ${run.stderr || run.error?.message || 'no answer'}`);
  return JSON.parse(run.stdout);
}

// The process listening on `port`, from lsof (macOS and Linux) or ss (Linux).
// Null when neither tool can say, for example a process of another user.
export function portHolder(port: number): PortHolder | null {
  const lsof = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpc'], { encoding: 'utf8', timeout: 5_000 });
  const fromLsof = parseLsof(lsof.stdout ?? '');
  if (fromLsof) return withCommandLine(fromLsof);
  const ss = spawnSync('ss', ['-ltnpH', `sport = :${port}`], { encoding: 'utf8', timeout: 5_000 });
  const fromSs = parseSs(ss.stdout ?? '');
  return fromSs ? withCommandLine(fromSs) : null;
}

// lsof -F output: one field per line, `p<pid>` then `c<command name>`.
export function parseLsof(output: string): PortHolder | null {
  const lines = output.split('\n');
  const pidLine = lines.find((line) => /^p\d+$/.test(line));
  if (!pidLine) return null;
  const commandLine = lines.slice(lines.indexOf(pidLine) + 1).find((line) => line.startsWith('c'));
  return { pid: Number(pidLine.slice(1)), command: commandLine ? commandLine.slice(1) : 'unknown' };
}

// ss -p output: `users:(("node",pid=1234,fd=21))`.
export function parseSs(output: string): PortHolder | null {
  const match = output.match(/\("([^"]*)",pid=(\d+)/);
  return match ? { pid: Number(match[2]), command: match[1] } : null;
}

// The full command line (`node scripts/serve-dist.ts 4321`), which says more
// than lsof's short name; kept short when ps can't give it.
function withCommandLine(holder: PortHolder): PortHolder {
  const ps = spawnSync('ps', ['-o', 'command=', '-p', String(holder.pid)], { encoding: 'utf8', timeout: 5_000 });
  const command = ps.status === 0 ? ps.stdout.trim() : '';
  return command ? { ...holder, command } : holder;
}

export function portTakenMessage(port: number, holder: PortHolder | null, suggestion: number | null): string {
  const who = holder ? `process ${holder.pid} (${holder.command})` : 'another process (its PID could not be read)';
  const rerun = suggestion ? `run with \`PORT=${suggestion}\`` : 'run with `PORT=<a free port>`';
  return [
    `Port ${port} is taken by ${who}, so the tests can't start their own server on it.`,
    `It is never reused or stopped: ${rerun}${suggestion ? `, which is free` : ''}.`,
  ].join('\n');
}

// portTakenMessage when `port` is taken, null when it is free.
export function portProblem(port: number): string | null {
  const { free, suggestion } = probePort(port);
  return free ? null : portTakenMessage(port, portHolder(port), suggestion);
}
