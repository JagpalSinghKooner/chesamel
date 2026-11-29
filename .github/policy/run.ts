// Runs the `Policy check` for one pull request (#16). Called by
// .github/workflows/policy.yml from main's checkout: it never checks out or
// runs the pull request's code, and reads its files, commits, body and
// reviews through the API only.
//
// It posts `Policy check` as a check run on the pull request's head commit
// (a pull_request_target run's own check lands on main's commit instead), and
// on an unapproved risky path comments once, @mentioning the Project Manager.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo PR_NUMBER=123 node .github/policy/run.ts
//   DRY_RUN=1 prints the result instead of posting it.

import { COMMENT_MARKER, PROJECT_MANAGER, evaluate, report, type ChangedFile, type PolicyInput, type Review } from './policy.ts';

const token = process.env.GITHUB_TOKEN ?? '';
const repo = process.env.GITHUB_REPOSITORY ?? '';
const number = Number(process.env.PR_NUMBER);
const dryRun = !!process.env.DRY_RUN;
if (!token || !repo || !number) throw new Error('GITHUB_TOKEN, GITHUB_REPOSITORY and PR_NUMBER are required');

const API = 'https://api.github.com';
const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status} ${await res.text()}`);
  return (res.headers.get('content-type') ?? '').includes('json') ? ((await res.json()) as T) : ((await res.text()) as T);
}

async function all<T>(path: string, cap: number): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; out.length < cap; page++) {
    const batch = await api<T[]>(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

async function graphql<T>(query: string, variables: Record<string, unknown>): Promise<T | null> {
  const res = await api<{ data?: T; errors?: unknown }>('/graphql', { method: 'POST', body: JSON.stringify({ query, variables }) });
  return res.data ?? null;
}

const raw = (path: string, ref: string) =>
  api<string>(`/repos/${repo}/contents/${path}?ref=${ref}`, { headers: { accept: 'application/vnd.github.raw+json' } }).catch(() => '');

interface Pull {
  head: { sha: string; ref: string };
  base: { sha: string };
  user: { login: string };
  body: string | null;
}

const [owner, name] = repo.split('/');
const PARENT = 'parent { labels(first: 50) { nodes { name } } }';
type Labelled = { parent: { labels: { nodes: { name: string }[] } } | null } | null;
const isRequestParent = (i: Labelled) => !!i?.parent?.labels.nodes.some((l) => l.name === 'change-request');

/** Q3: the pull request's ticket (linked, or named by the branch) has a `change-request` parent. */
async function changeRequest(branch: string): Promise<boolean> {
  const linked = await graphql<{ repository: { pullRequest: { closingIssuesReferences: { nodes: Labelled[] } } } }>(
    `query($owner: String!, $name: String!, $n: Int!) { repository(owner: $owner, name: $name) {
       pullRequest(number: $n) { closingIssuesReferences(first: 10) { nodes { ${PARENT} } } } } }`,
    { owner, name, n: number },
  );
  if (linked?.repository.pullRequest.closingIssuesReferences.nodes.some(isRequestParent)) return true;
  const ticket = Number(branch.match(/^(\d+)-/)?.[1]);
  if (!ticket) return false;
  const named = await graphql<{ repository: { issue: Labelled } }>(
    `query($owner: String!, $name: String!, $n: Int!) { repository(owner: $owner, name: $name) { issue(number: $n) { ${PARENT} } } }`,
    { owner, name, n: ticket },
  ).catch(() => null);
  return isRequestParent(named?.repository.issue ?? null);
}

async function main() {
  const pr = await api<Pull>(`/repos/${repo}/pulls/${number}`);
  const headSha = pr.head.sha;
  try {
    const files = (await all<ChangedFile>(`/repos/${repo}/pulls/${number}/files`, 3000)).map((f) => ({
      filename: f.filename,
      status: f.status,
      previous_filename: f.previous_filename,
    }));
    const commits = await all<{ commit: { message: string } }>(`/repos/${repo}/pulls/${number}/commits`, 250);
    const reviews = (await all<{ user: { login: string } | null; state: string; commit_id: string; submitted_at: string }>(
      `/repos/${repo}/pulls/${number}/reviews`,
      1000,
    )).map((r): Review => ({ user: r.user?.login ?? '', state: r.state, commit_id: r.commit_id, submitted_at: r.submitted_at ?? '' }));

    const input: PolicyInput = {
      author: pr.user.login,
      headSha,
      body: pr.body ?? '',
      commitMessages: commits.map((c) => c.commit.message),
      files,
      reviews,
      isChangeRequest: await changeRequest(pr.head.ref),
    };
    if (files.some((f) => f.filename === 'src/styles/global.css' && f.status === 'modified')) {
      // Compare against the merge base, as the pull request's diff does, so
      // later changes on main don't look like removals.
      const cmp = await api<{ merge_base_commit: { sha: string } }>(`/repos/${repo}/compare/${pr.base.sha}...${headSha}`);
      const path = 'src/styles/global.css';
      input.globalCss = { base: await raw(path, cmp.merge_base_commit.sha), head: await raw(path, headSha) };
    }

    const result = evaluate(input);
    const output = report(result);
    console.log(`${result.conclusion}: ${output.title}\n\n${output.summary}`);
    if (dryRun) return;

    await postCheck(headSha, result.conclusion, output);
    if (result.riskyFiles.length && !result.approved) await commentOnce(result.riskyFiles);
  } catch (err) {
    // Never leave a stale green check behind: say the check itself broke.
    if (!dryRun) {
      await postCheck(headSha, 'failure', { title: 'The policy check could not run', summary: String(err) }).catch(() => {});
    }
    throw err;
  }
}

function postCheck(sha: string, conclusion: string, output: { title: string; summary: string }) {
  return api(`/repos/${repo}/check-runs`, {
    method: 'POST',
    body: JSON.stringify({ name: 'Policy check', head_sha: sha, status: 'completed', conclusion, output }),
  });
}

async function commentOnce(files: string[]) {
  const comments = await all<{ body: string }>(`/repos/${repo}/issues/${number}/comments`, 1000);
  if (comments.some((c) => c.body.includes(COMMENT_MARKER))) return;
  const list = files.map((f) => `- \`${f}\``).join('\n');
  const body = `${COMMENT_MARKER}\n@${PROJECT_MANAGER}, this pull request touches a risky path, so it waits for your approving review on its current head commit (#16). A later push needs a fresh approval.\n\n${list}`;
  await api(`/repos/${repo}/issues/${number}/comments`, { method: 'POST', body: JSON.stringify({ body }) });
}

await main();
