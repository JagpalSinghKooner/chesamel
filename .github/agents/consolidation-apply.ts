// The apply job of .github/workflows/consolidation.yml (#26). It never runs
// the model's output: it reads it as data, validates it
// (consolidation-rules.ts), and then:
//
// - the model didn't start (START isn't true: no new Diary entries and no
//   new hiccups, #246): nothing is posted, no ticket either.
// - new hiccups alone (#246): the model ran with an empty batch, so it
//   proposes no Lesson, but its repeats can still open hiccup tickets. Its
//   summary says it started for hiccups alone (#285).
// - repeated hiccups (#177, Q4 to Q7): each group of two or more open
//   hiccups with one cause that holds a hiccup no earlier Consolidation
//   ticket's marker cites becomes one ticket labelled `needs-triage` only,
//   @mentioning the Project Manager. At most 5 a run; the rest are listed and
//   stay new for the next run. Tickets open even with no Lessons.
// - same cause, open ticket (#635, ADR-0013 decision 10, Q12): a repeat whose
//   `existing` names a ticket that is still open (read here, written by the
//   Project Manager or chesamel-bot) gets a comment there, as chesamel-bot,
//   naming the hiccups its marker didn't cite yet, and those join its marker.
//   No new ticket. A closed one still gets a new ticket.
// - `nothing` to learn: opens no pull request, and lists anything flagged
//   (and the tickets) in the run's summary. The entries stay on `diaries`
//   and are read again with the next batch.
// - Lessons: a `consolidation-<date>` branch from main, with `diaries`
//   merged in (decision 28) and each Lesson added to its Role's lessons.md
//   (or Company Knowledge), pushed as chesamel-bot, and one pull request
//   labelled `consolidation` that @mentions the Project Manager. It never
//   auto-merges: the Project Manager's approval does that (Q97).
//
// A cap, a failed run or a broken answer throws: a red run that posts
// nothing, so the next daily check tries again (Q99), and the alert job opens
// or comments on a `consolidation-failed` issue (#323). A repeat's hiccup id
// that isn't open in this run is dropped, never failing the run (#323's Q2):
// each drop is listed in the summary and the Lesson pull request.

import { appendFileSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { BOT, whichCap } from './engine.ts';
import {
  BRANCH_PREFIX,
  COMPANY,
  HICCUPS_ONLY_SUMMARY,
  LABEL,
  TIMEOUT_MINUTES,
  addLessons,
  dropsSection,
  hiccupTicket,
  lessonBlock,
  lessonFile,
  numbered,
  parseOutput,
  planRepeats,
  prBody,
  prTitle,
  sameCauseComment,
  ticketsSection,
  withHiccups,
  type Target,
} from './consolidation-rules.ts';
import { batchAndHistory, git, rolesOnMain, runHiccups, todayUtc } from './consolidation-git.ts';
import { closedCitedOf, consolidationTickets } from './consolidation-earlier.ts';
import { HttpError, all, api, post, repo } from './github.ts';

const env = (k: string) => process.env[k] ?? '';
const name = env('BATCH');
const run = env('RUN_URL');
const why = env('WHY');
// The `diaries` commit the daily check pinned: the model read this batch, so the pull request merges exactly it.
const diaries = env('DIARIES');
if (!name) throw new Error('BATCH is required');

const summary = (text: string) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n\n`);
};

const { batch, history } = batchAndHistory(diaries);
// START is the daily check's startsModel (#246): new Diary entries, or new hiccups alone.
if (env('START') !== 'true') {
  summary('No new Diary entries and no new hiccups since the last run: nothing to learn, so no pull request and no hiccup ticket.');
  process.exit(0);
}
const cap = whichCap(env('CAP'), env('RESULT'), Number(env('MINUTES') || 0), TIMEOUT_MINUTES);
if (cap) throw new Error(`Consolidation hit its ${cap === 'turns' ? 'turn' : 'time'} cap; nothing was posted (Q99). Run: ${run}`);
if (env('RESULT') !== 'success') throw new Error(`The Consolidate job ended ${env('RESULT') || 'without a result'}; nothing was posted (Q99). Run: ${run}`);

// main's checkout here: a hiccup closed since the model read it is dropped from its repeat (#323's Q2).
// #356: and only those that still count: no closed Consolidation ticket cites them, and none is over 30 days old.
// One listing of the earlier tickets serves both this and the new-hiccup check below.
const earlierTickets = await consolidationTickets();
const hiccups = runHiccups('HEAD', { closedCited: closedCitedOf(earlierTickets), today: todayUtc() });
const raw = existsSync(env('OUTPUT_FILE')) ? readFileSync(env('OUTPUT_FILE'), 'utf8') : '';
const parsed = parseOutput(raw, { roles: rolesOnMain(), batch, history, hiccups });
if (!parsed.ok) throw new Error(`Consolidation's answer doesn't validate; nothing was posted (Q99):\n- ${parsed.problems.join('\n- ')}`);
const { output, drops } = parsed;
// #323: listed even when the run later opens nothing.
if (drops.length) summary(dropsSection(drops));

// Q95 again, since a manual and a scheduled run can overlap (their Apply jobs queue one after the other).
// The run that opened it read the same hiccups, so this one opens no ticket either.
const open = (await all<{ number: number; user: { login: string } | null; labels: { name: string }[] }>('/pulls?state=open', 300)).find(
  (p) => p.user?.login === BOT && p.labels.some((l) => l.name === LABEL),
);
if (open) {
  summary(`Lesson pull request #${open.number} opened meanwhile, so this run opens no pull request and no ticket (Q95).`);
  process.exit(0);
}

// #177: the hiccup tickets, before the pull request so it can list them. Earlier
// Consolidation tickets are chesamel-bot's issues (open or closed) with a marker.
const earlier = earlierTickets.map((t) => t.cited);
// #635 (Q12): a repeat naming an open ticket with the same cause comments there
// instead. Each named ticket is read here first: only an open issue the Project
// Manager or chesamel-bot wrote takes the comment; a closed one gets a new ticket.
const targets = new Map<number, Target | null>();
for (const n of new Set((output.repeats ?? []).flatMap((r) => (r.existing === undefined ? [] : [r.existing])))) {
  try {
    targets.set(n, await api<Target>(`/issues/${n}`));
  } catch (e) {
    if ((e as HttpError).status !== 404 && (e as HttpError).status !== 410) throw e;
    targets.set(n, null);
  }
}
const pick = planRepeats(output.repeats ?? [], earlier, targets);
for (const note of pick.notes) summary(note);
const commented: { number: number; hiccups: string[] }[] = [];
for (const c of pick.comment) {
  // The comment first, then the marker, so a failure between them shows a comment rather than losing one.
  await post(`/issues/${c.number}/comments`, { body: sameCauseComment(c, { batch: name, run }) });
  const now = await api<Target>(`/issues/${c.number}`);
  await post(`/issues/${c.number}`, { body: withHiccups(now.body, c.hiccups) }, 'PATCH');
  commented.push({ number: c.number, hiccups: c.hiccups });
  summary(`Commented on #${c.number} (same cause, #635): ${c.hiccups.join(', ')}`);
}
const opened: { number: number; title: string }[] = [];
for (const r of pick.open) {
  const issue = await post<{ number: number; title: string }>('/issues', hiccupTicket(r, { batch: name, run }));
  opened.push({ number: issue.number, title: issue.title });
}
for (const s of pick.skipped) summary(`Repeat not ticketed, ${s.why}: **${s.repeat.title}** (${s.repeat.hiccups.join(', ')})`);
const tickets = { opened, unopened: pick.unopened, commented };

if (!output.lessons.length) {
  // #285: a run with no new Diary entries started for new hiccups alone; the daily check's summary names them.
  if (!batch.length) summary(HICCUPS_ONLY_SUMMARY);
  summary(`Nothing new to learn from ${batch.length} new Diary entries, so no pull request.\n\n${output.summary}`);
  for (const f of output.flagged) summary(`Flagged, not proposed: **${f.title}** (${f.role}): ${f.text}\nClashes with: ${f.clash}`);
  summary(ticketsSection(opened, pick.unopened, commented));
  process.exit(0);
}

// A branch of its own; a second run on the same day (after a closed pull request) gets a suffix.
async function freeBranch(): Promise<{ branch: string; batchName: string }> {
  for (let n = 1; n < 20; n++) {
    const batchName = n === 1 ? name : `${name}-${n}`;
    const branch = `${BRANCH_PREFIX}${batchName}`;
    try {
      await api(`/branches/${branch}`);
    } catch (e) {
      if ((e as HttpError).status === 404) return { branch, batchName };
      throw e;
    }
  }
  throw new Error('No free consolidation branch name');
}
const { branch, batchName } = await freeBranch();
const lessons = numbered(output.lessons);

git('checkout', '-B', branch, 'origin/main');
git('merge', '--no-ff', '--no-edit', '-m', `Consolidation ${batchName}: merge the Diaries`, diaries);
for (const role of [...new Set(lessons.map((l) => l.role))]) {
  const path = lessonFile(role);
  const blocks = lessons.filter((l) => l.role === role).map((l) => lessonBlock(l, batchName));
  const text = existsSync(path) ? readFileSync(path, 'utf8') : '';
  writeFileSync(path, addLessons(text, blocks, role === COMPANY));
  git('add', path);
}
git('commit', '-m', `Consolidation ${batchName}: ${lessons.length} proposed Lesson${lessons.length === 1 ? '' : 's'}`);
git('push', `https://x-access-token:${env('GITHUB_TOKEN')}@github.com/${repo}.git`, `HEAD:refs/heads/${branch}`);

await post('/labels', { name: LABEL, color: '5319e7', description: 'A Lesson pull request from Consolidation (#26)' }).catch((e: HttpError) => {
  if (e.status !== 422) throw e; // it exists
});
const pr = await post<{ number: number; html_url: string }>('/pulls', {
  title: prTitle(batchName, lessons.length),
  head: branch,
  base: 'main',
  body: prBody({ batch: batchName, lessons, flagged: output.flagged, batchEntries: batch, summary: output.summary, why, run, tickets, drops }),
});
await post(`/issues/${pr.number}/labels`, { labels: [LABEL] });
summary(`Opened ${pr.html_url} with ${lessons.length} Lesson${lessons.length === 1 ? '' : 's'} from ${batch.length} new Diary entries.`);
summary(ticketsSection(opened, pick.unopened, commented));
