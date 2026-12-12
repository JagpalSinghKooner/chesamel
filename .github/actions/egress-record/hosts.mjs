// The hosts a model job called (#1287, part of #1162), read from Harden-Runner's
// own log on the runner, so the list can be read from GitHub (the run's summary
// and an artifact named by Role) without a login to StepSecurity.
//
// Harden-Runner, the first step of every model job in `egress-policy: audit`,
// runs StepSecurity's agent, which appends to /home/agent/agent.log (mode 0644,
// in a folder owned by the runner user) a line per name it resolves and per
// outbound connection it sees:
//
//   domain resolved: api.github.com., ip address: 140.82.112.6, TTL: 60
//   endpoint called ip address:port 140.82.112.6:443, domain: api.github.com., pid: 1234, process: node, status:
//
// (github.com/step-security/agent, log.go, dnsproxy.go and eventhandler.go.)
// Only host names, ports and process names leave the log: nothing else in it
// is copied anywhere.
//
// Plain JavaScript, not TypeScript: the action runs it with whatever Node the
// runner has, as api-budget's budget.mjs. It never fails the job: a watch that
// can't read its log says so and carries on.
//
//   ROLE=developer OUT_DIR=… node .github/actions/egress-record/hosts.mjs

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Where the agent writes on a GitHub-hosted Linux runner. */
export const AGENT_LOG = '/home/agent/agent.log';

/** @typedef {{ host: string, ports: string[], processes: string[] }} Host */

const RESOLVED = /domain resolved: ([^,\s]+),/;
const CALLED = /endpoint called ip address:port (\S+):(\d+), domain: ([^,]*), pid: [^,]*, process: ([^,]*),/;

/** `api.github.com.` → `api.github.com`; lower case, as DNS is. */
const clean = (name) => name.trim().replace(/\.$/, '').toLowerCase();

/**
 * Every host in the agent's log, sorted, each with the ports and processes
 * that called it. A connection with no name the agent could match keeps its
 * IP address as its host, so nothing it saw goes missing.
 * @param {string} log the agent.log text
 * @returns {Host[]}
 */
export function hostsFrom(log) {
  /** @type {Map<string, { ports: Set<string>, processes: Set<string> }>} */
  const hosts = new Map();
  const entry = (host) => {
    if (!hosts.has(host)) hosts.set(host, { ports: new Set(), processes: new Set() });
    return hosts.get(host);
  };
  for (const line of log.split('\n')) {
    const called = line.match(CALLED);
    if (called) {
      const [, ip, port, domain, process] = called;
      const e = entry(clean(domain) || ip);
      e.ports.add(port);
      if (process.trim()) e.processes.add(process.trim());
      continue;
    }
    const resolved = line.match(RESOLVED);
    if (resolved && clean(resolved[1])) entry(clean(resolved[1]));
  }
  return [...hosts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([host, e]) => ({
      host,
      ports: [...e.ports].sort((a, b) => Number(a) - Number(b)),
      processes: [...e.processes].sort(),
    }));
}

/** A table cell can't hold a `|` or a line break. */
const cell = (s) => s.replace(/[|\r\n]/g, ' ');

/**
 * The run summary's section: one row per host, or why there is none.
 * @param {string} role
 * @param {Host[] | null} hosts null when the log couldn't be read
 * @param {string} [why] why it couldn't
 * @param {string} [attempt] the run attempt, which names the artifact
 */
export function summaryText(role, hosts, why = '', attempt = '1') {
  const head = `### Hosts this ${role} job called (#1287, watch-only)\n\n`;
  if (!hosts) return `${head}Harden-Runner's log couldn't be read${why ? `: ${cell(why)}` : ''}. Nothing was recorded for this run.\n`;
  if (!hosts.length) return `${head}Harden-Runner's log holds no host for this run.\n`;
  const rows = hosts.map((h) => `| ${cell(h.host)} | ${h.ports.join(', ') || '(name looked up only)'} | ${cell(h.processes.join(', '))} |`);
  return `${head}${hosts.length} hosts, also in this run's \`egress-${role}-attempt-${attempt}\` artifact.\n\n| Host | Ports | Processes |\n| --- | --- | --- |\n${rows.join('\n')}\n`;
}

/** A Role's name as an artifact and file name: lower case letters, digits and hyphens. */
export function roleSlug(role) {
  return String(role).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'unknown';
}

// The action's entry point: hosts.json and hosts.md in OUT_DIR for the
// artifact, the table in the run summary, and never a failed job.
function main() {
  const role = roleSlug(process.env.ROLE ?? '');
  const log = process.env.AGENT_LOG || AGENT_LOG;
  let hosts = null;
  let why = '';
  try {
    if (!existsSync(log)) throw new Error(`${log} not found (Harden-Runner didn't start?)`);
    hosts = hostsFrom(readFileSync(log, 'utf8'));
  } catch (e) {
    why = e instanceof Error ? e.message : String(e);
    console.log(`::warning::Couldn't read the hosts this job called: ${why}`);
  }
  const text = summaryText(role, hosts, why, process.env.GITHUB_RUN_ATTEMPT || '1');
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${text}`);
  if (hosts && process.env.OUT_DIR) {
    mkdirSync(process.env.OUT_DIR, { recursive: true });
    const run = { role, repository: process.env.GITHUB_REPOSITORY ?? '', run_id: process.env.GITHUB_RUN_ID ?? '', run_attempt: process.env.GITHUB_RUN_ATTEMPT ?? '', job: process.env.GITHUB_JOB ?? '' };
    writeFileSync(join(process.env.OUT_DIR, 'hosts.json'), `${JSON.stringify({ ...run, hosts }, null, 2)}\n`);
    writeFileSync(join(process.env.OUT_DIR, 'hosts.md'), text);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (e) {
    console.log(`::warning::Recording the hosts failed: ${e instanceof Error ? e.message : e}`);
  }
}
