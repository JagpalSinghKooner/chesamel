// The Harness Developer's push (#630, ADR-0013 decision 2). The model never
// pushes (`git push` is banned in harnessDeveloperTools): it commits on its
// `<n>-<slug>` branch and writes the pull request's title and body to
// `.site-agent/`. role-harness-developer.yml then runs, from main's copy of
// this file:
//
//   bundle   work job: the branch's new commits into .site-agent/push.bundle
//            (outputs push=yes|no and branch). TICKET, MODE, BRANCH (fix and
//            rebase: the guard's branch).
//   gate     push job, before minting chesamel-maintainer's key: reads the
//            `agents` environment's deployment branches with JOB_TOKEN (the
//            job's github.token, actions: read) and outputs ok=true only when
//            `main` alone may use it; otherwise labels the ticket and comments
//            with GITHUB_TOKEN (chesamel-bot's). TICKET, RUN_URL.
//   workflows push job, after the gate, before the key (#651): outputs
//            ok=true unless a workflow file on the bundle that runs on the
//            branch's own code (push or pull_request) grants itself a write
//            main's copy doesn't; otherwise labels the ticket needs-human and
//            comments (harness-push-workflows.ts). TICKET, BRANCH, BUNDLE,
//            RUN_URL.
//   push     push job: verifies the bundle and pushes it as a fast-forward,
//            never with force, to PUSH_URL (the maintainer token's URL).
//            TICKET, BRANCH, BUNDLE.
//   open-pr  push job, build mode: opens the pull request with chesamel-bot's
//            token (GITHUB_TOKEN), labelled agent-pr. TICKET, BRANCH,
//            TITLE_FILE, BODY_FILE.
//
// The rules are in harness-push-rules.ts.

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { checkBranch, deploymentGate, gateComment, prProblem, type Read } from './harness-push-rules.ts';
import { AGENT_PR, NEEDS_HUMAN } from './engine.ts';
import { fetchWithLimit } from './rate-limit.ts';

const env = (k: string) => process.env[k] ?? '';
const ticket = Number(env('TICKET'));
const output = (k: string, v: string) => {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
  console.log(`${k}=${v}`);
};
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gitOk = (...args: string[]) => {
  try {
    git(...args);
    return true;
  } catch {
    return false;
  }
};
const fail = (why: string): never => {
  console.error(`::error::${why}`);
  process.exit(1);
};

function bundle() {
  const mode = env('MODE') || 'build';
  const branch = mode === 'build' ? git('rev-parse', '--abbrev-ref', 'HEAD') : env('BRANCH');
  if (mode === 'build' && branch === 'main') return output('push', 'no'), console.log('Still on main: nothing to push (a question or a stop).');
  const bad = checkBranch(branch, ticket);
  if (bad) return output('push', 'no'), console.log(`::warning::Nothing pushed: ${bad}.`);
  if (!gitOk('rev-parse', '--verify', '--quiet', `refs/heads/${branch}`)) return output('push', 'no'), console.log(`No local branch ${branch}: nothing to push.`);
  const remote = gitOk('rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`);
  const base = ['^refs/remotes/origin/main', ...(remote ? [`^refs/remotes/origin/${branch}`] : [])];
  const count = Number(git('rev-list', '--count', `refs/heads/${branch}`, ...base));
  if (!count) return output('push', 'no'), console.log(`${branch} has no new commits: nothing to push.`);
  mkdirSync('.site-agent', { recursive: true });
  git('bundle', 'create', '.site-agent/push.bundle', `refs/heads/${branch}`, ...base);
  console.log(`${count} new commit(s) on ${branch} bundled.`);
  output('branch', branch);
  output('push', 'yes');
}

// #651: after the gate, before the key. Imported here only, so `bundle` (run
// in the work job) never loads a package from the model's node_modules.
async function workflows() {
  const branch = env('BRANCH');
  const bad = checkBranch(branch, ticket);
  if (bad) fail(`Not checked: ${bad}.`);
  if (!existsSync(env('BUNDLE'))) fail(`Not checked: no bundle at ${env('BUNDLE')}.`);
  const { bundleWorkflowFiles, refusalWhy, workflowRefusals } = await import('./harness-push-workflows.ts');
  const files = bundleWorkflowFiles(branch, env('BUNDLE'));
  const refusals = workflowRefusals(files);
  if (!refusals.length) {
    console.log(`${files.length} workflow file(s) on ${branch}: none that runs on the branch's own code grants itself a write main's copy doesn't.`);
    return output('ok', 'true');
  }
  output('ok', 'false');
  const why = refusalWhy(refusals);
  console.log(`::warning::${why}`);
  const { post } = await import('./github.ts');
  await post(`/issues/${ticket}/labels`, { labels: [NEEDS_HUMAN] });
  await post(`/issues/${ticket}/comments`, { body: gateComment({ stop: NEEDS_HUMAN, why }, env('RUN_URL')) });
}

async function gate() {
  const repo = env('GITHUB_REPOSITORY');
  const read = async (path: string): Promise<Read> => {
    const res = await fetchWithLimit(`https://api.github.com/repos/${repo}${path}`, {
      headers: { authorization: `Bearer ${env('JOB_TOKEN')}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
    });
    return { status: res.status, body: res.ok ? await res.json() : await res.text() };
  };
  const result = deploymentGate(await read('/environments/agents'), await read('/environments/agents/deployment-branch-policies'));
  if ('ok' in result) {
    console.log('The `agents` environment allows main alone: chesamel-maintainer\'s key may be minted.');
    return output('ok', 'true');
  }
  output('ok', 'false');
  console.log(`::warning::${result.why}`);
  const { post } = await import('./github.ts');
  await post(`/issues/${ticket}/labels`, { labels: [result.stop] });
  await post(`/issues/${ticket}/comments`, { body: gateComment(result, env('RUN_URL')) });
}

function push() {
  const branch = env('BRANCH');
  const bad = checkBranch(branch, ticket);
  if (bad) fail(`Not pushed: ${bad}.`);
  const file = env('BUNDLE');
  const url = env('PUSH_URL');
  if (!existsSync(file)) fail(`Not pushed: no bundle at ${file}.`);
  if (!url) fail('Not pushed: PUSH_URL is not set.');
  // The branch's current head, when it exists (a fix or rebase), so the bundle's base is here.
  const remote = git('ls-remote', '--heads', 'origin', branch) !== '';
  if (remote) git('fetch', '-q', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
  git('bundle', 'verify', '-q', file);
  git('fetch', '-q', file, `+refs/heads/${branch}:refs/bundle/${branch}`);
  if (remote && !gitOk('merge-base', '--is-ancestor', `refs/remotes/origin/${branch}`, `refs/bundle/${branch}`))
    fail(`Not pushed: ${branch} moved on since the run started, so the push isn't a fast-forward, and it is never forced.`);
  git('push', '-q', url, `refs/bundle/${branch}:refs/heads/${branch}`);
  console.log(`Pushed ${branch} (${git('rev-parse', '--short', `refs/bundle/${branch}`)}).`);
  output('pushed', 'yes');
}

async function openPr() {
  const branch = env('BRANCH');
  const bad = checkBranch(branch, ticket);
  if (bad) fail(`No pull request: ${bad}.`);
  const { all, post, repo } = await import('./github.ts');
  const open = (await all<{ number: number; head: { ref: string } }>('/pulls?state=open', 500)).find((p) => p.head.ref === branch);
  if (open) return console.log(`#${open.number} is already open for ${branch}.`);
  const read = (k: string) => (existsSync(env(k)) ? readFileSync(env(k), 'utf8') : '');
  const title = read('TITLE_FILE').trim().split('\n')[0];
  const body = read('BODY_FILE');
  const problem = prProblem(title, body, ticket);
  if (problem) fail(`No pull request: ${problem}.`);
  const pr = await post<{ number: number; html_url: string }>('/pulls', { title, body, head: branch, base: 'main' });
  await post(`/issues/${pr.number}/labels`, { labels: [AGENT_PR] });
  console.log(`Opened ${pr.html_url} on ${repo}.`);
}

const command = process.argv[2];
if (!ticket) fail('TICKET is required');
if (command === 'bundle') bundle();
else if (command === 'gate') await gate();
else if (command === 'workflows') await workflows();
else if (command === 'push') push();
else if (command === 'open-pr') await openPr();
else fail(`Unknown command ${JSON.stringify(command)}: bundle, gate, workflows, push or open-pr`);
