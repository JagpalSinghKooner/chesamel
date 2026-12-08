// The network half of #230 (follow-ups.ts holds the rules). It takes the
// GitHub client as an argument rather than importing github.ts, so
// tests/site-agents-follow-ups.spec.ts can run it against an in-memory GitHub.
//
//   after-merge.ts     opens a merged agent pull request's follow-ups, before the handoff and the parent-close check
//   designer-apply.ts  opens a Design Brief's follow-ups, before the Brief is posted
//   review-context.ts  gathers what the Reviewer matches against the list

import { appendFileSync } from 'node:fs';
import { CHANGE_REQUEST, NEEDS_HUMAN, PARKED, SLACK_REQUEST, roleOf } from './engine.ts';
import { parseRequest } from './slack-intake.ts';
import { isSlackRequest } from './slack-approved.ts';
import {
  HARNESS_ROLE,
  LAST_LABEL,
  followUpFrom,
  missingPriorities,
  MAX_NEW_TICKETS,
  addedLines,
  briefWorkKey,
  duplicateComment,
  duplicateMark,
  duplicateOf,
  followUpsSection,
  itemLine,
  newTicketCount,
  parseFollowUps,
  planFollowUps,
  registerRefs,
  reviewSection,
  stopComment,
  summaryComment,
  summaryMark,
  type FollowUp,
  type Origin,
  type ParentInfo,
  type ReviewFacts,
  type Sibling,
} from './follow-ups.ts';

export interface Client {
  api<T>(path: string): Promise<T>;
  post<T = unknown>(path: string, body: unknown, method?: string): Promise<T>;
  all<T>(path: string, cap?: number): Promise<T[]>;
}

interface Issue {
  id: number;
  number: number;
  title: string;
  state: 'open' | 'closed';
  user: { login: string } | null;
  labels: { name: string }[];
  body: string | null;
}

const status = (e: unknown) => (e as { status?: number }).status;

async function parentOf(gh: Client, n: number): Promise<Issue | null> {
  return gh.api<Issue>(`/issues/${n}/parent`).catch((e) => {
    if (status(e) === 404) return null;
    throw e;
  });
}

/**
 * #253: a ticket `POST /issues` opened whose sub-issue link then failed isn't
 * among the parent's sub-issues, so a re-run also looks through the open
 * issues carrying the ticket's Role label for its marker. When that listing
 * fails the run stops instead of opening a second copy (#272).
 */
async function findOrphan(gh: Client, label: string, mark: string): Promise<Issue | null> {
  // #272: when the listing itself fails the run stops rather than open blind (a second copy of an orphan); a re-run tries again.
  const open = await gh.all<Issue & { pull_request?: unknown }>(`/issues?state=open&labels=${encodeURIComponent(label)}`, 1000).catch((e: Error) => {
    throw new Error(`Couldn't list the open ${label} issues to look for ${mark}, so nothing was opened; re-run to try again: ${e.message.slice(0, 200)}`);
  });
  return open.find((i) => !i.pull_request && (i.body ?? '').includes(mark)) ?? null;
}

/**
 * #306: whether a failed `POST /issues/<n>/dependencies/blocked_by` means the
 * link is already there. GitHub answers a duplicate with HTTP 422 and
 * "Validation failed: Target issue has already been taken" (tested on #175,
 * 4 Dec 2026). Only that counts; any other error is a real failure.
 */
export function alreadyBlocks(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const { status: code, message } = e as { status?: unknown; message?: unknown };
  return code === 422 && typeof message === 'string' && message.includes('already been taken');
}

/**
 * #272: links each blocker `n` is missing. A ticket this run just opened has
 * none, so each is added; otherwise the ticket's blockers are listed first and
 * only the missing ones added. When that listing fails, each is added anyway,
 * so a ticket is never left unblocked. GitHub refuses a link already there
 * with a 422 "already been taken" (#306), which counts as linked; any other
 * refusal fails the run, and a re-run tries again.
 */
export async function addBlockers(gh: Client, n: number, blockers: { number: number; id: number }[], created: boolean) {
  if (!blockers.length) return;
  let have: number[] | null = created ? [] : null;
  if (!have) {
    have = await gh.all<Issue>(`/issues/${n}/dependencies/blocked_by`, 100).then(
      (list) => list.map((i) => i.number),
      (e: Error) => {
        console.warn(`Couldn't list #${n}'s blockers: ${e.message.slice(0, 200)}; adding each`);
        return [];
      },
    );
  }
  for (const b of blockers) {
    if (have.includes(b.number)) continue;
    const added = await gh.post(`/issues/${n}/dependencies/blocked_by`, { issue_id: b.id }).then(
      () => true,
      (e: unknown) => {
        if (!alreadyBlocks(e)) throw e;
        console.log(`::notice::#${b.number} already blocks #${n}`);
        return false;
      },
    );
    if (added && !created) console.log(`Added the missing blocker #${b.number} to #${n}`);
  }
}

async function commentOnce(gh: Client, n: number, body: string, mark: string) {
  const comments = await gh.all<{ body: string }>(`/issues/${n}/comments`, 1000);
  if (comments.some((c) => c.body.includes(mark))) return false;
  await gh.post(`/issues/${n}/comments`, { body: body.includes(mark) ? body : `${mark}\n${body}` });
  return true;
}

/**
 * Whether the list can be opened as it stands: it parses and opens at most 5
 * tickets. `harness` (#634): the pull request's ticket is the Harness
 * Developer's, so every item that opens a ticket must carry a priority.
 */
export function checkFollowUps(text: string | null | undefined, level: 2 | 3, harness = false): { ok: true; items: FollowUp[] } | { ok: false; why: 'cap' | 'invalid'; detail: string[] } {
  // A missing section counts as none (PM, 3 Dec 2026, on #230): pull requests opened before #230 have none.
  // The Reviewer still sends back a new pull request without one; only a list that's there and broken stops.
  if (followUpsSection(text, level) === null) return { ok: true, items: [] };
  const parsed = parseFollowUps(text, level);
  if (!parsed.ok) return { ok: false, why: 'invalid', detail: parsed.problems.map((p) => `- ${p}`) };
  const unprioritised = harness ? missingPriorities(parsed.items) : [];
  if (unprioritised.length) return { ok: false, why: 'invalid', detail: unprioritised.map((p) => `- ${p}`) };
  const count = newTicketCount(parsed.items);
  if (count > MAX_NEW_TICKETS) return { ok: false, why: 'cap', detail: [`${count} new tickets (a \`brief: yes\` item opens two):`, '', ...parsed.items.map(itemLine)] };
  return { ok: true, items: parsed.items };
}

/** Adds `needs-human` to the ticket and says why no follow-up was opened. */
export async function stopFollowUps(gh: Client, origin: Origin, why: 'cap' | 'invalid', detail: string[]) {
  await gh.post(`/issues/${origin.ticket}/labels`, { labels: [NEEDS_HUMAN] });
  await commentOnce(gh, origin.ticket, stopComment(origin, why, detail), summaryMark(origin));
  console.log(`#${origin.ticket}: follow-ups not opened (${why})`);
}

/**
 * A Brief whose `### Follow-ups` is broken or over the cap (PM, 3 Dec 2026, on
 * #230): the Brief is still posted, so the ticket it blocks isn't held up, and
 * the list goes on a `needs-human` sub-issue of the parent (or of the Designer
 * ticket), opened before the Brief closes the ticket, so the parent can't
 * close first. A re-run finds it by its marker, among the parent's sub-issues
 * or, when its sub-issue link failed, among the open `needs-human` issues (#272).
 */
export async function flagBriefFollowUps(gh: Client, origin: Origin, why: 'cap' | 'invalid', detail: string[]): Promise<number> {
  const mark = `${summaryMark(origin).replace('-->', 'flagged -->')}`;
  const parent = (await parentOf(gh, origin.ticket)) ?? (await gh.api<Issue>(`/issues/${origin.ticket}`));
  const children = await gh.all<Issue>(`/issues/${parent.number}/sub_issues`, 100);
  const found = children.find((c) => (c.body ?? '').includes(mark));
  if (found) return found.number;
  // #272: an earlier run may have opened it and failed to link it; link that one instead of opening a second.
  const orphan = await findOrphan(gh, NEEDS_HUMAN, mark);
  if (orphan) {
    await gh.post(`/issues/${parent.number}/sub_issues`, { sub_issue_id: orphan.id });
    console.log(`#${origin.ticket}: Brief follow-ups not opened (${why}); linked #${orphan.number}, opened by an earlier run, under #${parent.number}`);
    return orphan.number;
  }
  const issue = await gh.post<Issue>('/issues', {
    title: `Follow-ups from #${origin.ticket}'s Design Brief couldn't be opened`,
    body: `${mark}
${stopComment(origin, why, detail).replace(/#\d+ stays open with[^\n]*$/, `The Brief was posted and #${origin.ticket} closed, so the ticket it blocks isn't held up. Open the follow-ups you want by hand as sub-issues of #${parent.number}, then close this issue.`)}`,
    labels: [NEEDS_HUMAN],
  });
  await gh.post(`/issues/${parent.number}/sub_issues`, { sub_issue_id: issue.id });
  console.log(`#${origin.ticket}: Brief follow-ups not opened (${why}); flagged on #${issue.number}`);
  return issue.number;
}

/**
 * Opens every follow-up as a sub-issue of the ticket's parent (or of the
 * ticket when it has none), Designer tickets first and linked as blockers,
 * comments on each `existing` ticket, adds `ready-for-agent` to the new ones
 * last, and posts a summary on the ticket. A re-run finds what it opened by
 * each ticket's marker and opens nothing twice. Returns the new tickets'
 * numbers, or null when the list couldn't be opened (the ticket then has
 * `needs-human` and a comment saying why).
 */
export async function openFollowUps(gh: Client, origin: Origin, text: string | null | undefined, level: 2 | 3): Promise<number[] | null> {
  // #634: a Harness Developer pull request's items must each carry a priority. Read only when there is a list to check.
  const harness = followUpsSection(text, level) !== null && isHarness(await gh.api<Issue>(`/issues/${origin.ticket}`));
  const checked = checkFollowUps(text, level, harness);
  if (!checked.ok) {
    await stopFollowUps(gh, origin, checked.why, checked.detail);
    return null;
  }
  return openItems(gh, origin, checked.items);
}

/** #634: the ticket is the Harness Developer's (its one `role:` label), so its follow-ups open `parked`. */
const isHarness = (i: Issue) => roleOf(i.labels.map((l) => l.name)) === HARNESS_ROLE;

/** How many links the `<!-- follow-up: #n … -->` chain is followed at most, so a loop in it can't run forever. */
const MAX_CHAIN = 20;

/**
 * #634 (ADR-0013 decision 8): how many follow-ups deep a follow-up of `ticket`
 * is: 1 when `ticket` is no follow-up itself, 2 when it is a follow-up of one
 * that isn't, and so on, through each body's `<!-- follow-up: #n … -->` marker.
 * A ticket in the chain that can't be read (deleted, 404) ends it there.
 */
export async function followUpDepth(gh: Client, ticket: Issue): Promise<number> {
  let depth = 1;
  const seen = new Set([ticket.number]);
  let from = followUpFrom(ticket.body);
  while (from !== null && !seen.has(from) && depth < MAX_CHAIN) {
    depth++;
    seen.add(from);
    const next = await gh.api<Issue>(`/issues/${from}`).catch((e) => {
      if (status(e) === 404 || status(e) === 410) return null;
      throw e;
    });
    if (!next) break;
    from = followUpFrom(next.body);
  }
  return depth;
}

/** #354: tells the ticket that already holds a follow-up's work about the second source, once. */
async function noteDuplicate(gh: Client, n: number, f: FollowUp, origin: Origin, index: number, designer: boolean, briefSkipped: boolean) {
  const mark = duplicateMark(origin, index, designer);
  await commentOnce(gh, n, duplicateComment(f, origin, mark, briefSkipped), mark);
}

/**
 * #935: a Slack request's Requester (first name) and first message, from the
 * record chesamel-bot wrote on it; null for any other issue or a broken record.
 */
function slackRequesterOf(issue: Issue): { name: string; words: string } | null {
  if (!isSlackRequest({ labels: issue.labels.map((l) => l.name), author: issue.user?.login ?? '' })) return null;
  const record = parseRequest(issue.body);
  return record ? { name: record.name, words: record.words } : null;
}

/** Opens a list already checked with checkFollowUps. */
export async function openItems(gh: Client, origin: Origin, items: FollowUp[]): Promise<number[]> {
  if (!items.length) {
    console.log(`#${origin.ticket}: no follow-ups`);
    return [];
  }
  const ticket = await gh.api<Issue>(`/issues/${origin.ticket}`);
  const parentIssue = (await parentOf(gh, origin.ticket)) ?? ticket;
  const parent: ParentInfo = {
    number: parentIssue.number,
    body: parentIssue.body ?? '',
    author: parentIssue.user?.login ?? '',
    changeRequest: parentIssue.labels.some((l) => l.name === CHANGE_REQUEST),
    isTicket: parentIssue.number === ticket.number,
    requester: slackRequesterOf(parentIssue),
    // #962 (Q38): a Slack request's follow-ups open needs-human, for the Project Manager.
    slack: parentIssue.labels.some((l) => l.name === SLACK_REQUEST),
  };
  // #634: a Harness Developer's follow-ups, and any three or more deep, open `parked`.
  const parking = { harness: isHarness(ticket), depth: await followUpDepth(gh, ticket) };
  const plan = planFollowUps(items, origin, parent, parking);
  const children = await gh.all<Issue & Sibling>(`/issues/${parent.number}/sub_issues`, 100);

  const opened: Record<string, number> = {};
  const ids: Record<string, number> = {};
  const fresh: number[] = [];
  const skipped = new Set<string>();
  const lines: string[] = [];
  for (const t of plan.tickets) {
    let issue = children.find((c) => (c.body ?? '').includes(t.mark)) ?? null;
    // #354: another source already opened this work under the same parent (open, or closed as completed):
    // say so on that ticket instead of opening a second one.
    const workKey = briefWorkKey(t.key);
    if (!issue && workKey) {
      // #475: a Designer ticket blocks only its work ticket. When that work already has a twin from another source,
      // the work ticket isn't opened, so a new Designer ticket would block nothing: open none. The work ticket's
      // duplicate comment on the twin (below) says a Design Brief was suggested.
      const work = plan.tickets.find((w) => w.key === workKey)!;
      const workTwin = children.some((c) => (c.body ?? '').includes(work.mark)) ? null : duplicateOf(work.title, children);
      if (workTwin) {
        skipped.add(t.key);
        lines.push(`- Design Brief for #${workTwin.number}'s work not opened: #${workTwin.number} already holds the work, so the Brief request was added there (#475)`);
        console.log(`::notice::#${origin.ticket}: "${t.title}" not opened: its work is already #${workTwin.number} under #${parent.number} (#475)`);
        if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- Follow-up "${t.title}" not opened: its work is already #${workTwin.number} under #${parent.number}, the Brief request added there (#475)\n`);
        continue;
      }
    }
    const twin = issue ? null : duplicateOf(t.title, children);
    if (twin) {
      await noteDuplicate(gh, twin.number, items[t.item], origin, t.item, Boolean(workKey), skipped.has(`${t.key}-brief`));
      opened[t.key] = twin.number;
      ids[t.key] = twin.id;
      skipped.add(t.key);
      lines.push(`- #${twin.number} already holds this work (${twin.state === 'open' ? 'open' : 'done'}): not opened again, the source added there (#354)`);
      console.log(`::notice::#${origin.ticket}: "${t.title}" not opened: #${twin.number} under #${parent.number} has the same title (#354)`);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- Follow-up "${t.title}" not opened: #${twin.number} under #${parent.number} already holds it (#354)\n`);
      continue;
    }
    // #272: only a ticket this run opened is known to carry no blocker yet; one an earlier run opened may be missing one.
    let created = false;
    if (!issue) {
      // #253: an earlier run may have opened it and failed to link it; finish that one instead of opening a second.
      const orphan = await findOrphan(gh, t.labels[0], t.mark);
      created = !orphan;
      issue = orphan ?? (await gh.post<Issue>('/issues', { title: t.title, body: t.body(opened), labels: t.labels }));
      await gh.post(`/issues/${parent.number}/sub_issues`, { sub_issue_id: issue.id });
      fresh.push(issue.number);
      console.log(orphan ? `Linked #${issue.number}, opened by an earlier run, under #${parent.number}` : `Opened #${issue.number} (${t.labels.join(', ')}) under #${parent.number}`);
    } else console.log(`#${issue.number} was already opened for ${t.key}`);
    // #272: an earlier run may have linked the ticket and then failed on its blocker or its question, so both are checked
    // on every run, before `ready-for-agent` below: a work ticket never starts before its Designer ticket blocks it.
    await addBlockers(gh, issue.number, t.blockedBy.map((b) => ({ number: opened[b], id: ids[b] })), created);
    const qMark = t.mark.replace('-->', 'question -->');
    if (t.question) await commentOnce(gh, issue.number, `${t.question}\n\n${qMark}`, qMark);
    opened[t.key] = issue.number;
    ids[t.key] = issue.id;
    const by = t.blockedBy.map((b) => `#${opened[b]}`);
    const priority = t.labels.find((l) => l.startsWith('priority:'));
    const parkedAs = t.parked ? `, \`${PARKED}\`${priority ? ` \`${priority}\`` : ''} (#634)` : '';
    lines.push(`- #${issue.number} \`${t.labels[0]}\`${parkedAs}${t.question ? ', waiting for your answer (`needs-info`)' : ''}${by.length ? `, blocked by ${by.join(', ')}` : ''}`);
  }
  for (const e of plan.existing) {
    if (await commentOnce(gh, e.issue, e.body, e.mark)) console.log(`Commented the follow-up on #${e.issue}`);
    lines.push(`- commented on #${e.issue} (existing)`);
  }
  // Last, so the dispatcher never sees a follow-up before its Designer ticket blocks it. A parked one never gets it (#634).
  for (const t of plan.tickets) if (!skipped.has(t.key) && !t.parked) await gh.post(`/issues/${opened[t.key]}/labels`, { labels: [LAST_LABEL] });
  await commentOnce(gh, origin.ticket, summaryComment(origin, lines), summaryMark(origin));
  console.log(`#${origin.ticket}: ${fresh.length} follow-up tickets opened, ${plan.tickets.length - fresh.length - skipped.size} already there, ${skipped.size} skipped as duplicates (#354), ${plan.existing.length} existing commented`);
  // #475: a Designer ticket skipped for its work's twin has no number.
  return plan.tickets.filter((t) => opened[t.key] !== undefined).map((t) => opened[t.key]);
}

/** #789: each line of a register, trimmed, as `registerRefs` gives a row. */
const rowSet = (markdown: string) => new Set(markdown.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()));

/**
 * What the Reviewer matches against the list (#230 item 2): register rows at
 * the head naming a ticket that is closed or closes with this merge (#789: a
 * row naming a closed ticket that is already on `main` word for word is listed
 * apart, as a problem on main the pull request didn't make), the
 * "Status unclear" rows the pull request adds, and `existing` tickets that
 * can't take a comment. Never throws: a failure is named in the section.
 */
export async function reviewFollowUps(gh: Client, o: { body: string | null; sha: string; ticket: number | null; diff: string }): Promise<string> {
  const facts: ReviewFacts = { body: o.body, staleRows: [], unclearRows: [], badExisting: [] };
  facts.unclearRows = addedLines(o.diff, 'docs/changes-from-live.md').filter((l) => /Status unclear/i.test(l));
  try {
    const state = new Map<number, string | null>();
    const stateOf = async (n: number) => {
      if (!state.has(n)) state.set(n, await gh.api<Issue>(`/issues/${n}`).then((i) => i.state, (e) => (status(e) === 404 || status(e) === 410 ? null : Promise.reject(e))));
      return state.get(n)!;
    };
    if (o.ticket) {
      const t = await gh.api<Issue>(`/issues/${o.ticket}`).catch((e) => (status(e) === 404 || status(e) === 410 ? null : Promise.reject(e)));
      if (t) {
        state.set(o.ticket, t.state);
        facts.harness = isHarness(t);
      }
    }
    const parsed = parseFollowUps(o.body, 2);
    if (parsed.ok) {
      for (const f of parsed.items.filter((i) => i.existing)) {
        const s = await stateOf(f.existing!);
        if (s !== 'open') facts.badExisting.push({ ticket: f.existing!, why: s ? 'closed' : 'not found' });
      }
    }
    // A merge closes the ticket, and its parent too when every other sub-issue is closed (after-merge.ts).
    const closing = new Map<number, string>();
    if (o.ticket) {
      closing.set(o.ticket, "this pull request's ticket, which closes when it merges");
      const parent = await parentOf(gh, o.ticket);
      if (parent && parent.state === 'open') {
        const kids = await gh.all<Issue>(`/issues/${parent.number}/sub_issues`, 100);
        if (kids.every((k) => k.number === o.ticket || k.state !== 'open')) closing.set(parent.number, "the ticket's parent, which closes with this merge");
      }
    }
    const registerAt = async (ref: string) => {
      try {
        const file = await gh.api<{ content?: string; encoding?: string }>(`/contents/docs/changes-from-live.md?ref=${ref}`);
        return file.encoding === 'base64' && file.content ? Buffer.from(file.content, 'base64').toString('utf8') : '';
      } catch (e) {
        if (status(e) !== 404) throw e;
        return '';
      }
    };
    const register = await registerAt(o.sha);
    const refs = registerRefs(register);
    // #789: a row already on main word for word, left as it is, isn't the pull request's work. Read only when a row
    // names a closed ticket this merge doesn't close; a failed read keeps every row the pull request's, as before.
    let onMain: Set<string> | null = null;
    const mainRows = async () => {
      if (onMain) return onMain;
      try {
        onMain = rowSet(await registerAt('main'));
      } catch (e) {
        facts.mainUnread = (e as Error).message.slice(0, 200);
        onMain = new Set();
      }
      return onMain;
    };
    for (const ref of refs) {
      const closes = closing.get(ref.ticket);
      if (closes) {
        facts.staleRows.push({ ref, why: closes });
        continue;
      }
      if ((await stateOf(ref.ticket)) !== 'closed') continue;
      if ((await mainRows()).has(ref.row)) (facts.onMainRows ??= []).push({ ref, why: 'closed' });
      else facts.staleRows.push({ ref, why: 'closed' });
    }
  } catch (e) {
    facts.registerUnread = (e as Error).message.slice(0, 200);
  }
  return reviewSection(facts);
}
