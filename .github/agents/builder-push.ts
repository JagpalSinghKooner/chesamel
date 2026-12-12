// Every builder Role's push (#1161, ADR-0019 decision 4; the Harness
// Developer's since #630). The model runs with a read-only token: it never
// pushes, opens or edits a pull request, labels or comments. It commits on its
// `<n>-<slug>` branch and leaves its writes as files in `.site-agent/`
// (OUTBOX in builder-push-rules.ts). Each Role's workflow then runs, from
// main's copy of this file:
//
//   bundle   work job: the branch's new commits into .site-agent/push.bundle
//            (outputs push=yes|no and branch), and outbox=yes when the model
//            left any other file for the push job. TICKET, MODE, BRANCH (fix
//            and rebase: the guard's branch).
//   push     push job: verifies the bundle and pushes it as a fast-forward,
//            never with force, to PUSH_URL (chesamel-bot's token's URL;
//            chesamel-maintainer's for the Harness Developer, whose
//            harness-push.ts gates it first). Outputs pushed=yes. TICKET,
//            BRANCH, BUNDLE.
//   outbox   push job, after the push: opens the build's pull request
//            (labelled agent-pr) or replaces the fix's or rebase's body,
//            pushes the screenshots to the `screenshots` branch and links
//            them, then adds the stop label and posts the comment, on the
//            run's own pull request and ticket only, with chesamel-bot's token
//            (GITHUB_TOKEN). TICKET, MODE, BRANCH, PR_NUMBER, PUSHED, DIR.
//
// The rules are in builder-push-rules.ts (and checkBranch() in
// harness-push-rules.ts).

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { checkBranch } from './harness-push-rules.ts';
import { isPng, linkShots, MAX_SHOT_BYTES, OUTBOX, outboxPlan, shotPath, SHOTS_BRANCH } from './builder-push-rules.ts';
import { AGENT_PR } from './engine.ts';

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

/** Whether the model left any file for the push job besides the bundle. */
function outboxLeft(dir: string): boolean {
  return [OUTBOX.title, OUTBOX.body, OUTBOX.stop, OUTBOX.comment].some((f) => existsSync(join(dir, f))) || shotNames(dir).length > 0;
}

function shotNames(dir: string): string[] {
  const folder = join(dir, OUTBOX.screenshots);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) return [];
  return readdirSync(folder).sort();
}

/** #1293: the Harness Developer's no-model `undo` is bundled and opened as a build is (its revert's branch is HEAD). */
const pushMode = () => (env('MODE') === 'undo' ? 'build' : env('MODE') || 'build');

function bundle() {
  const mode = pushMode();
  output('outbox', outboxLeft('.site-agent') ? 'yes' : 'no');
  const branch = mode === 'build' ? git('rev-parse', '--abbrev-ref', 'HEAD') : env('BRANCH');
  if (mode === 'build' && branch === 'main') return output('push', 'no'), console.log('Still on main: nothing to push (a question or a stop).');
  const bad = checkBranch(branch, ticket);
  if (bad) return output('push', 'no'), console.log(`::warning::Nothing pushed: ${bad}.`);
  if (!gitOk('rev-parse', '--verify', '--quiet', `refs/heads/${branch}`)) return output('push', 'no'), console.log(`No local branch ${branch}: nothing to push.`);
  const remote = gitOk('rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`);
  const base = ['^refs/remotes/origin/main', ...(remote ? [`^refs/remotes/origin/${branch}`] : [])];
  const count = Number(git('rev-list', '--count', `refs/heads/${branch}`, ...base));
  // The branch is still named for the outbox step: a fix that only edits its body pushes nothing.
  output('branch', branch);
  if (!count) return output('push', 'no'), console.log(`${branch} has no new commits: nothing to push.`);
  mkdirSync('.site-agent', { recursive: true });
  git('bundle', 'create', `.site-agent/${OUTBOX.bundle}`, `refs/heads/${branch}`, ...base);
  console.log(`${count} new commit(s) on ${branch} bundled.`);
  output('push', 'yes');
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

async function outbox() {
  const mode = pushMode();
  const dir = env('DIR');
  const branch = env('BRANCH');
  const read = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : null);
  const names = shotNames(dir);
  const { all, api, HttpError, post, repo } = await import('./github.ts');

  // The run's own pull request only: a fix's or rebase's from the guard, checked against the ticket's branch.
  let pr: number | null = null;
  if (mode !== 'build' && Number(env('PR_NUMBER')) > 0) {
    const p = await api<{ number: number; state: string; head: { ref: string } }>(`/pulls/${Number(env('PR_NUMBER'))}`);
    if (p.state !== 'open' || checkBranch(p.head.ref, ticket)) fail(`#${p.number} isn't an open pull request on a \`${ticket}-<slug>\` branch, so it isn't this run's.`);
    pr = p.number;
  }
  const plan = outboxPlan({ mode, ticket, pr, pushed: env('PUSHED') === 'yes', title: read(OUTBOX.title), body: read(OUTBOX.body), stop: read(OUTBOX.stop), comment: read(OUTBOX.comment), shots: names });
  const shots = plan.shots.map((name) => ({ name, bytes: readFileSync(join(dir, OUTBOX.screenshots, name)) }));
  for (const s of shots) {
    if (!isPng(s.bytes)) plan.problems.push(`the screenshot \`${s.name}\` isn't a PNG`);
    if (s.bytes.length > MAX_SHOT_BYTES) plan.problems.push(`the screenshot \`${s.name}\` is over ${MAX_SHOT_BYTES} bytes`);
  }
  if (plan.problems.length) fail(`Nothing written, as the run's files ask for something the push job doesn't do: ${plan.problems.join('; ')}.`);

  let body = plan.body;
  if (plan.open) {
    if (checkBranch(branch, ticket)) fail(`No pull request: ${checkBranch(branch, ticket)}.`);
    const open = (await all<{ number: number; head: { ref: string } }>('/pulls?state=open', 500)).find((p) => p.head.ref === branch);
    if (open) console.log(`#${open.number} is already open for ${branch}.`);
    else {
      const made = await post<{ number: number; html_url: string }>('/pulls', { title: plan.open.title, body: plan.open.body, head: branch, base: 'main' });
      await post(`/issues/${made.number}/labels`, { labels: [AGENT_PR] });
      console.log(`Opened ${made.html_url}.`);
      pr = made.number;
    }
    pr ??= open?.number ?? null;
    // The new body is written again only when its screenshot links change.
    if (shots.length) body = plan.open.body;
  }

  if (shots.length && pr) {
    await pushShots(pr, shots, { api, post, HttpError });
    body = linkShots(body ?? (await api<{ body: string | null }>(`/pulls/${pr}`)).body ?? '', repo, pr, shots.map((s) => s.name));
  }
  if (body !== undefined && pr) {
    await post(`/pulls/${pr}`, { body }, 'PATCH');
    console.log(`#${pr}'s body updated.`);
  }

  if (plan.label) {
    await post(`/issues/${ticket}/labels`, { labels: [plan.label] });
    console.log(`#${ticket} labelled ${plan.label}.`);
  }
  if (plan.comment) {
    await post(`/issues/${ticket}/comments`, { body: plan.comment });
    console.log(`Commented on #${ticket}.`);
  }
}

type Gh = Pick<typeof import('./github.ts'), 'api' | 'post' | 'HttpError'>;

/** The `screenshots` branch's head, created the first time as an orphan with a README, as the Designer's apply job does. */
async function shotsHead(gh: Gh): Promise<string> {
  const { SKIP_PAGES } = await import('./designer-rules.ts');
  const ref = () => gh.api<{ object: { sha: string } }>(`/git/ref/heads/${SHOTS_BRANCH}`).then((r) => r.object.sha);
  try {
    return await ref();
  } catch (e) {
    if (!(e instanceof gh.HttpError) || e.status !== 404) throw e;
  }
  const readme = '# Screenshots\n\nScreenshots for the Designer\'s Design Briefs and the builder Roles\' pull requests, one folder per ticket or pull request. Written only by workflow jobs with no model in them.\n';
  const tree = await gh.post<{ sha: string }>('/git/trees', { tree: [{ path: 'README.md', mode: '100644', type: 'blob', content: readme }] });
  const commit = await gh.post<{ sha: string }>('/git/commits', { message: `Start the screenshots branch ${SKIP_PAGES}`, tree: tree.sha, parents: [] });
  await gh.post('/git/refs', { ref: `refs/heads/${SHOTS_BRANCH}`, sha: commit.sha }).catch((err: InstanceType<Gh['HttpError']>) => {
    if (err.status !== 422) throw err; // another run created it first
  });
  return ref();
}

/** One commit on the `screenshots` branch; tried again when another run moved it at the same moment. */
async function pushShots(pr: number, shots: { name: string; bytes: Buffer }[], gh: Gh) {
  const { SKIP_PAGES } = await import('./designer-rules.ts');
  const blobs = [];
  for (const s of shots) {
    const blob = await gh.post<{ sha: string }>('/git/blobs', { content: s.bytes.toString('base64'), encoding: 'base64' });
    blobs.push({ path: shotPath(pr, s.name), mode: '100644', type: 'blob', sha: blob.sha });
  }
  for (let attempt = 1; ; attempt++) {
    const head = await shotsHead(gh);
    const base = await gh.api<{ tree: { sha: string } }>(`/git/commits/${head}`);
    const tree = await gh.post<{ sha: string }>('/git/trees', { base_tree: base.tree.sha, tree: blobs });
    const commit = await gh.post<{ sha: string }>('/git/commits', { message: `Screenshots for #${pr} (#${ticket}) ${SKIP_PAGES}`, tree: tree.sha, parents: [head] });
    try {
      await gh.post(`/git/refs/heads/${SHOTS_BRANCH}`, { sha: commit.sha }, 'PATCH');
      return console.log(`Pushed ${shots.length} screenshot(s) to ${SHOTS_BRANCH} under pr-${pr}/.`);
    } catch (err) {
      if (attempt >= 5 || !(err instanceof gh.HttpError) || err.status !== 422) throw err;
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }
}

const command = process.argv[2];
if (!ticket) fail('TICKET is required');
if (command === 'bundle') bundle();
else if (command === 'push') push();
else if (command === 'outbox') await outbox();
else fail(`Unknown command ${JSON.stringify(command)}: bundle, push or outbox`);
