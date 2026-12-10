// Runs the `Policy check` for one pull request (#16). Called by
// .github/workflows/policy.yml from main's checkout: it never checks out or
// runs the pull request's code, and reads its files, commits, body and
// reviews through the API only.
//
// It posts `Policy check` as a check run on the pull request's head commit
// (a pull_request_target run's own check lands on main's commit instead), and
// on an unapproved risky path or Role scope change comments once,
// @mentioning the Project Manager.
//
// The check run alone is posted with CHECK_TOKEN, chesamel-bot's App token
// (#377): with GITHUB_TOKEN GitHub filed it into the commit's oldest Actions
// check suite, and a skipped or cancelled suite hid it from the merge box.
// Everything else, the comment included, uses GITHUB_TOKEN.
//
// Role scope (#95) reads site-agents/scopes.json from the base branch, never
// the pull request's copy, and the changed content files' text as data.
//
// #430: it reads the head commit's check runs with CHECK_TOKEN (the job's
// GITHUB_TOKEN holds no Checks read), so a green `Agent review` with every
// other check green clears the waits outside the Project Manager's list.
// review.yml's `policy` job starts this check again after a green verdict.
// It comments, @mentioning the Project Manager, only for their own list.
//
// #1175 (finding M6 on #1134): a pull request the Project Manager opened
// skips the waits only when it is wholly theirs (own.ts): every commit's
// GitHub author is them, and every push to its branch was theirs, read from
// one page of the branch's activity. Anything it can't read counts as not theirs.
//
//   GITHUB_TOKEN=… CHECK_TOKEN=… GITHUB_REPOSITORY=owner/repo PR_NUMBER=123 node .github/policy/run.ts
//   DRY_RUN=1 prints the result instead of posting it (no CHECK_TOKEN needed).

import {
  COMMENT_MARKER,
  PROJECT_MANAGER,
  couldNotRunSummary,
  evaluate,
  heldToRequester,
  pmOwns,
  report,
  reviewCleared,
  type ChangedFile,
  type CheckRunState,
  type PolicyInput,
  type Review,
} from './policy.ts';
import { readHold, type Hold } from './hold.ts';
import { readPause } from './pause.ts';
import { readOwnership } from './own.ts';
import { isContentFile, ticketOf, type ScopeInput, type Scopes } from './scope.ts';
import { withRetry, withRetryUnlessApplied } from './retry.ts';
import { lastPosted, onlyWaitsOnPmPress, samePosted, waitsOnReview, type PostedCheck } from './reuse.ts';
import { fetchWithLimit } from './rate-limit.ts';
import { approvedBy, changeOf, isSlackRequest, pmApprovedBy, pmWait, strictOf } from './slack-approved.ts';
import { CHAIN_MARK, chainComment, chainProblem, isSlackParent } from './slack-chain.ts';
import { trustedUndoOf } from './slack-undo.ts';
import { isLessonPull, isLessonsFile, lessonBatchOf, lessonsAnswered } from './lessons.ts';
// #466: fetchWithLimit() counts every attempt for the run's summary line, each retry included.
import { printCallCountAtExit } from './call-count.ts';

const token = process.env.GITHUB_TOKEN ?? '';
const repo = process.env.GITHUB_REPOSITORY ?? '';
const number = Number(process.env.PR_NUMBER);
const dryRun = !!process.env.DRY_RUN;
/** chesamel-bot's App token, used only to post the check run (#377). */
const checkToken = process.env.CHECK_TOKEN ?? '';
/** This Policy workflow run (#371): a could-not-run check names it, so the gate can re-run it. */
const runId = process.env.GITHUB_RUN_ID ?? '';
if (!token || !repo || !number) throw new Error('GITHUB_TOKEN, GITHUB_REPOSITORY and PR_NUMBER are required');
if (!dryRun && !checkToken) throw new Error("CHECK_TOKEN (chesamel-bot's App token) is required to post the Policy check (#377)");
// #466: the step's summary says how many GitHub calls this run made.
printCallCountAtExit();

const API = 'https://api.github.com';
const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };

/**
 * #371: a read's 5xx is tried again, up to 3 tries in all. #474: only a read
 * (a GET, or `read` for the GraphQL query): a write GitHub may have applied
 * before its 5xx is sent once. #435: every call, a write included, waits for
 * the reset once when GitHub refuses it for its API limit (the job token's
 * 1,000 an hour), since a refusal is never applied.
 */
async function api<T>(path: string, init: RequestInit = {}, read = (init.method ?? 'GET') === 'GET'): Promise<T> {
  const req = { ...init, headers: { ...headers, ...(init.headers ?? {}) } };
  const res = read ? await withRetry(() => fetchWithLimit(`${API}${path}`, req)) : await fetchWithLimit(`${API}${path}`, req);
  return parse<T>(res, init.method ?? 'GET', path);
}

async function parse<T>(res: Response, method: string, path: string): Promise<T> {
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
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
  // A query only reads, so it is retried as a GET is (#474).
  const res = await api<{ data?: T; errors?: unknown }>('/graphql', { method: 'POST', body: JSON.stringify({ query, variables }) }, true);
  return res.data ?? null;
}

/**
 * A file's text at a commit. Not through api(): GitHub answers a raw read as
 * `application/vnd.github.raw+json` whatever the file is, so api() would try
 * to parse it as JSON (#95 found #16's global.css compare reading '' that way).
 */
async function rawStrict(path: string, ref: string): Promise<string> {
  const url = `${API}/repos/${repo}/contents/${encodeURIComponent(path).replace(/%2F/g, '/')}?ref=${encodeURIComponent(ref)}`;
  const res = await withRetry(() => fetchWithLimit(url, { headers: { ...headers, accept: 'application/vnd.github.raw+json' } }));
  if (!res.ok) throw new Error(`GET ${path}@${ref}: ${res.status} ${await res.text()}`);
  return res.text();
}
/** A file's text at a commit, undefined if it doesn't exist there, null if it couldn't be fetched. */
const rawOrMissing = (path: string, ref: string) =>
  rawStrict(path, ref).catch((err: Error) => (/: 404 /.test(err.message) ? undefined : null));

interface Pull {
  head: { sha: string; ref: string; repo?: { full_name?: string } | null };
  base: { sha: string; ref: string };
  user: { login: string };
  body: string | null;
  labels?: { name: string }[];
  /** #1175: how many commits the pull request has, so a commits list cut short is seen. */
  commits?: number;
}

const [owner, name] = repo.split('/');
// #950: the parent's number and author too, for a Slack request (slackApproval below).
// #951: and its body (the request's `strict`), beside the ticket's own body (its change kind), read only by issueParent().
const PARENT = 'parent { number author { __typename login } labels(first: 50) { nodes { name } } }';
// #1248: and the ticket's own author, for an undo ticket (slackUndo below).
const PARENT_WITH_BODY = 'body author { __typename login } parent { number body author { __typename login } labels(first: 50) { nodes { name } } }';
type Author = { __typename?: string; login: string } | null | undefined;
type Parent = { number?: number; body?: string | null; author?: Author; labels: { nodes: { name: string }[] } };
type Labelled = { body?: string | null; author?: Author; parent: Parent | null } | null;
/** GraphQL names an App by its slug with `__typename` Bot; REST, and every login rule, by `<slug>[bot]`. */
const restLogin =(a: Author) => (a?.__typename === 'Bot' ? `${a.login}[bot]` : (a?.login ?? ''));
const isRequestParent = (i: Labelled) => !!i?.parent?.labels.nodes.some((l) => l.name === 'change-request');

/**
 * One issue's parent, read once per issue (#950): the Change Request rule
 * and the Slack approval share the read when the branch and the `Ticket:` line
 * name the same ticket, as an agent pull request's always do. A failed read
 * rejects; each caller decides what that means.
 */
const parents = new Map<number, Promise<Labelled>>();
function issueParent(n: number): Promise<Labelled> {
  if (!parents.has(n)) {
    parents.set(
      n,
      graphql<{ repository: { issue: Labelled } }>(
        `query($owner: String!, $name: String!, $n: Int!) { repository(owner: $owner, name: $name) { issue(number: $n) { ${PARENT_WITH_BODY} } } }`,
        { owner, name, n },
      ).then((d) => d?.repository?.issue ?? null),
    );
  }
  return parents.get(n)!;
}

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
  const named = await issueParent(ticket).catch(() => null);
  return isRequestParent(named);
}

/** #95: the pull request's ticket, its one `role:` label, and its changed content files' text. */
async function roleScope(pr: Pull, files: ChangedFile[], mergeBase: () => Promise<string>): Promise<ScopeInput> {
  // The base branch's rules, never the pull request's: a pull request can't widen its own scope.
  const scopes = JSON.parse(await rawStrict('site-agents/scopes.json', pr.base.ref)) as Scopes;
  const { ticket, problem } = ticketOf(pr.body ?? '', pr.head.ref);
  const input: ScopeInput = { scopes, ticket, role: null, problem, contents: {} };
  if (ticket === null) return input;
  const issue = await api<{ labels: { name: string }[]; pull_request?: unknown }>(`/repos/${repo}/issues/${ticket}`).catch(() => null);
  if (!issue || issue.pull_request) return { ...input, problem: `#${ticket} is not an issue in this repository` };
  const roles = issue.labels.map((l) => l.name).filter((l) => l.startsWith('role:'));
  input.role = roles.length === 1 ? roles[0].slice('role:'.length) : null;
  for (const f of files) {
    if (!isContentFile(f.filename, scopes) || f.status === 'removed' || f.status === 'renamed') continue;
    input.contents[f.filename] = {
      base: f.status === 'added' ? undefined : await rawOrMissing(f.filename, await mergeBase()),
      head: await rawOrMissing(f.filename, pr.head.sha),
    };
  }
  return input;
}

/**
 * #950 (ADR-0016 decision 15): when the pull request's ticket is a sub-issue
 * of a `slack-request` chesamel-bot wrote, the request's number and who
 * approved the head in Slack (chesamel-bot's record on the pull request,
 * slack-approved.ts), else null. The parent comes from the same GraphQL read
 * as the Change Request rule's (issueParent); a failed read fails the check,
 * which then says it couldn't run, rather than pass a Slack request's pull
 * request unapproved. GraphQL names an App by its slug with `__typename` Bot
 * (`chesamel-bot`), where REST says `chesamel-bot[bot]`; a user account
 * of that name is never the App.
 */
async function slackApproval(pr: Pull): Promise<PolicyInput['slack']> {
  const { ticket } = ticketOf(pr.body ?? '', pr.head.ref);
  if (ticket === null) return null;
  const issue = await issueParent(ticket);
  const parent = issue?.parent ?? null;
  const author = parent?.author?.__typename === 'Bot' ? `${parent.author.login}[bot]` : (parent?.author?.login ?? '');
  if (!parent?.number || !isSlackRequest({ labels: parent.labels.nodes.map((l) => l.name), author })) return null;
  const comments = await all<{ user: { login: string } | null; body: string | null }>(`/repos/${repo}/issues/${number}/comments`, 1000);
  // #951 (Q2 on #19): the ticket's change kind and the request's `strict` decide whether the Project Manager's Approve is needed too.
  const pm = pmWait({ change: changeOf(issue?.body), strict: strictOf(parent.body) });
  return {
    request: parent.number,
    approvedBy: approvedBy(comments, pr.head.sha),
    ...(pm.needed ? { pm: { approvedBy: pmApprovedBy(comments, pr.head.sha), kinds: pm.kinds } } : {}),
  };
}

/**
 * #962 (ADR-0016 decision 30): when the pull request's ticket is a sub-issue
 * of any issue labelled `slack-request`, the request's number and why it is
 * outside the chain (slack-chain.ts), else null. The same cached parent read
 * as slackApproval(); a failed read fails the check, which says it couldn't
 * run, rather than pass a pull request the chain never saw.
 */
async function slackChain(pr: Pull): Promise<PolicyInput['slackChain']> {
  const { ticket } = ticketOf(pr.body ?? '', pr.head.ref);
  if (ticket === null) return null;
  const parent = (await issueParent(ticket))?.parent ?? null;
  const labels = parent?.labels.nodes.map((l) => l.name) ?? [];
  if (!parent?.number || !isSlackParent(labels)) return null;
  const author = parent.author?.__typename === 'Bot' ? `${parent.author.login}[bot]` : (parent.author?.login ?? '');
  return { request: parent.number, problem: chainProblem({ labels, author, body: parent.body }) };
}

/**
 * #970 (ADR-0016 decision 34): when the pull request's ticket undoes a live
 * change (its first line's `slack-undo` marker), the merged pull request it
 * undoes and who pressed Approve as the Project Manager on the head, else
 * null. The ticket's body comes from the same cached read as issueParent(); a
 * failed read fails the check, rather than pass an undo unapproved. #1248: only
 * a ticket chesamel-records opened is an undo (trustedUndoOf()).
 */
async function slackUndo(pr: Pull): Promise<PolicyInput['slackUndo']> {
  const { ticket } = ticketOf(pr.body ?? '', pr.head.ref);
  if (ticket === null) return null;
  const issue = await issueParent(ticket);
  const undo = trustedUndoOf({ author: restLogin(issue?.author), body: issue?.body });
  if (!undo) return null;
  const comments = await all<{ user: { login: string } | null; body: string | null }>(`/repos/${repo}/issues/${number}/comments`, 1000);
  return { pr: undo.pr, approvedBy: pmApprovedBy(comments, pr.head.sha) };
}

/**
 * #1048 (ADR-0018 decision 5): on a Lesson pull request, whether every Lesson
 * has the Project Manager's answer in #web-pm with only Lessons and Diary
 * entries changed (lessons.ts), else null. Each lessons file is read at the
 * merge base and the head; a failed read throws, and the check says it
 * couldn't run, rather than pass a Lesson pull request it didn't read.
 */
async function lessonAnswers(pr: Pull, files: ChangedFile[], mergeBase: () => Promise<string>): Promise<PolicyInput['lessons']> {
  if (!isLessonPull({ author: pr.user.login, branch: pr.head.ref, labels: (pr.labels ?? []).map((l) => l.name) })) return null;
  const batch = lessonBatchOf(pr.body);
  if (!batch) return { answered: false, why: 'its body has no batch mark' };
  const texts: Record<string, { base: string | undefined; head: string }> = {};
  for (const f of files.filter((x) => isLessonsFile(x.filename) && x.status !== 'removed')) {
    const head = await rawOrMissing(f.filename, pr.head.sha);
    const base = f.status === 'added' ? undefined : await rawOrMissing(f.filename, await mergeBase());
    if (head == null || base === null) throw new Error(`couldn't read ${f.filename} to check the Lessons (#1048)`);
    texts[f.filename] = { base, head };
  }
  const comments = await all<{ user: { login: string } | null; body: string | null }>(`/repos/${repo}/issues/${number}/comments`, 1000);
  return lessonsAnswered({ batch, body: pr.body, files, texts, comments });
}

/** #676: the head's check runs as headChecks() read them, with their output; null when it didn't read them. */
let headRuns: PostedCheck[] | null = null;

/** #430: the head commit's check runs (every page, newest first per name is reviewCleared's job). */
async function headChecks(sha: string): Promise<CheckRunState[]> {
  const auth: Record<string, string> = checkToken ? { authorization: `Bearer ${checkToken}` } : {};
  const out: PostedCheck[] = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await api<{ check_runs: PostedCheck[] }>(`/repos/${repo}/commits/${sha}/check-runs?filter=all&per_page=100&page=${page}`, {
      headers: auth,
    });
    const runs = batch.check_runs ?? [];
    out.push(...runs.map((c) => ({ name: c.name, conclusion: c.conclusion, app: c.app ? { slug: c.app.slug } : null, id: c.id, output: c.output ?? null })));
    if (runs.length < 100) break;
  }
  headRuns = out;
  return out.map(({ name, conclusion, app, id }) => ({ name, conclusion, app, id }));
}

/** #175, #218: what holds production (hold.ts), the same rule the dispatcher and the status issue read. */
async function productionRed(): Promise<Hold | null> {
  return readHold((path) => api(`/repos/${repo}${path}`));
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
    const commits = await all<{ commit: { message: string }; author?: { login?: string | null } | null }>(`/repos/${repo}/pulls/${number}/commits`, 250);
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
    // #1175: only a pull request the Project Manager opened is read for whose hands are on it (one call).
    if (pr.user.login === PROJECT_MANAGER) input.ownership = await readOwnership(repo, pr, commits, (path) => api(path));
    const own = pmOwns(input);
    // Compare against the merge base, as the pull request's diff does, so
    // later changes on main don't look like removals.
    let base: string | undefined;
    const mergeBase = async () =>
      (base ??= (await api<{ merge_base_commit: { sha: string } }>(`/repos/${repo}/compare/${pr.base.sha}...${headSha}`)).merge_base_commit.sha);
    if (files.some((f) => f.filename === 'src/styles/global.css' && f.status === 'modified')) {
      const path = 'src/styles/global.css';
      // A failed read throws, and the check says it couldn't run, rather than compare '' with ''.
      input.globalCss = { base: await rawStrict(path, await mergeBase()), head: await rawStrict(path, headSha) };
    }
    input.scope = await roleScope(pr, files, mergeBase);
    const hold = await productionRed();
    input.productionRed = hold?.issue ?? null;
    input.productionWaitsFor = hold && !hold.open ? hold.sha : null;
    // #1165 (ADR-0019 decision 9): pause is a freeze; one call, skipped for the Project Manager's own.
    if (!own) input.paused = await readPause((path) => api(`/repos/${repo}${path}`));
    // #950: a Slack request's pull request waits for "Approved in Slack" on its head.
    input.slack = await slackApproval(pr);
    // #935: a Slack request's pull request carries the Requester line and quote too.
    input.isChangeRequest = heldToRequester(input.isChangeRequest, input.slack);
    // #962: and merges only from a request confirmed with That's everything, start.
    input.slackChain = await slackChain(pr);
    // #970: an undo of a live change waits for the Project Manager's Approve press in #web-pm.
    input.slackUndo = await slackUndo(pr);
    // #1048: a Lesson pull request merges once every Lesson has the Project Manager's answer in #web-pm.
    if (!own) input.lessons = await lessonAnswers(pr, files, mergeBase);
    // #430: only read when something would wait on it, to spare the App's API budget.
    // #676: and only when a green review could change the verdict (a wait it clears is there).
    const approvedAlready = own;
    if (!approvedAlready && waitsOnReview(evaluate(input))) input.agentReviewGreen = reviewCleared(await headChecks(headSha));
    // #865 (ADR-0016 decision 15): the Project Manager's own Approve in Slack on the head clears the same waits,
    // and since #1046 (ADR-0018 decision 3) their list too. Read only when it could turn the check green.
    if (!approvedAlready && onlyWaitsOnPmPress(evaluate(input)))
      input.slackPmApproved = pmApprovedBy(await all<{ user: { login: string } | null; body: string | null }>(`/repos/${repo}/issues/${number}/comments`, 1000), headSha);

    const result = evaluate(input);
    const output = report(result);
    console.log(`${result.conclusion}: ${output.title}\n\n${output.summary}`);
    if (dryRun) return;

    // #676: the head's checks, when read, may already carry this very result from chesamel-bot: not posted again.
    if (headRuns && samePosted(lastPosted(headRuns), result.conclusion, output)) {
      console.log(`::notice::The same Policy check is already on ${headSha}: not posted again (#676)`);
    } else await postCheck(headSha, result.conclusion, output, runId);
    // #430: only the Project Manager's list asks them for an approval.
    const forPm = result.failures.find((f) => f.rule === 'risky-path');
    if (forPm) await commentOnce(forPm.files ?? []);
    // #962: outside the Slack chain goes to the Project Manager, once per pull request.
    if (result.failures.some((f) => f.rule === 'slack-chain') && input.slackChain?.problem) await outsideChainOnce(input.slackChain.request, input.slackChain.problem);
  } catch (err) {
    // Never leave a stale green check behind: say the check itself broke.
    if (!dryRun) {
      // #371: marked, with this run's id, so the review gate re-runs it once instead of counting it red.
      await postCheck(headSha, 'failure', { title: 'The policy check could not run', summary: couldNotRunSummary(String(err)) }, runId).catch(() => {});
    }
    throw err;
  }
}

/**
 * #962 (ADR-0016 decision 30): a pull request outside the Slack chain gets one
 * comment @mentioning the Project Manager; the red check keeps it from
 * merging. No `needs-human` from here: this job's GITHUB_TOKEN would add it
 * without firing the event that turns auto-merge off (#286), and its App
 * token holds Checks write only. The ticket already carries it from the
 * dispatcher's fill.
 */
async function outsideChainOnce(request: number, problem: string) {
  const path = `/repos/${repo}/issues/${number}/comments`;
  const marked = async () => (await all<{ body: string }>(path, 1000)).some((c) => (c.body ?? '').includes(CHAIN_MARK));
  if (!(await marked())) {
    const body = chainComment({ request, problem, pm: PROJECT_MANAGER, where: 'merge' });
    const req = { method: 'POST', headers, body: JSON.stringify({ body }) };
    const res = await withRetryUnlessApplied(() => fetchWithLimit(`${API}${path}`, req), marked);
    if (res) await parse(res, 'POST', path);
  }
}

/** Posted as chesamel-bot, into its own check suite, which no workflow run can cancel or make stale (#377). */
function postCheck(sha: string, conclusion: string, output: { title: string; summary: string }, externalId?: string) {
  return api(`/repos/${repo}/check-runs`, {
    method: 'POST',
    headers: { authorization: `Bearer ${checkToken}` },
    body: JSON.stringify({ name: 'Policy check', head_sha: sha, status: 'completed', conclusion, output, ...(externalId ? { external_id: externalId } : {}) }),
  });
}

async function commentOnce(risky: string[]) {
  const path = `/repos/${repo}/issues/${number}/comments`;
  const marked = async () => (await all<{ body: string }>(path, 1000)).some((c) => c.body.includes(COMMENT_MARKER));
  if (await marked()) return;
  const list = risky.map((f) => `- \`${f}\``).join('\n');
  const body = `${COMMENT_MARKER}\n@${PROJECT_MANAGER}, this pull request touches a path on your list (#16, #430, #1160: a gate, code that runs with secrets, a dependency file, a deleted or renamed page, URLs and redirects, or forms and HubSpot), so it waits for your Approve on its item in #web-pm, or your approving review here, on its current head commit (ADR-0018). A green \`Agent review\` doesn't clear it. A later push needs a fresh Approve.\n\nPaths:\n${list}`;
  // #474: a 5xx may come after GitHub posted it, so each retry first looks for the marker again.
  const req = { method: 'POST', headers, body: JSON.stringify({ body }) };
  const res = await withRetryUnlessApplied(() => fetchWithLimit(`${API}${path}`, req), marked);
  if (res) await parse(res, 'POST', path);
  else console.log(`::notice::The approval comment on #${number} was already posted (GitHub answered 5xx after applying it, #474)`);
}

await main();
