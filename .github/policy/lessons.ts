// #1048 (ADR-0018 decision 5, ADR-0016 decision 15's exception): a Lesson pull
// request merges by itself once every Lesson in it has the Project Manager's
// answer in #web-pm. Plain logic, no network: run.ts reads the pull request's
// files, their text at the merge base and the head, and its comments, and asks
// lessonsAnswered() whether the `Policy check` may treat it as approved by the
// Project Manager. Kept in this folder, which policy.yml checks out alone, so
// it copies the few Consolidation names it needs (consolidation-rules.ts and
// slack-pm.ts keep theirs; tests/site-agents-lesson-auto-merge.spec.ts keeps
// the copies equal).
//
// It counts only when:
// - the pull request is a Lesson pull request (chesamel-bot's, from a
//   `consolidation-` branch, labelled `consolidation`, with a batch mark);
// - every changed file is a Diary entry, a Role's `lessons.md` or Company
//   Knowledge, and each lessons file differs from the merge base by this
//   batch's Lesson blocks alone (and the "No Lessons yet." sentence they
//   replace): any other change waits for the Project Manager, as today;
// - every Lesson the body lists has an answer: an Approve or Reject recorded
//   from #web-pm (`<!-- slack-lesson: <batch> L2 approve <pin> -->`, chesamel-records'
//   comment, #1131: chesamel-bot's never counts), or a drop (its heading struck
//   through, as `Drop L2` typed on GitHub does);
// - every Lesson still in the files has an Approve. A Reject whose drop isn't
//   pushed yet waits for that push;
// - every one of those Approves pins its Lesson's text, unchanged in the
//   files since (#1132, below).
// Answers count across heads (the records name no commit), so a Reject's drop
// commit needs no fresh press for the other Lessons.
// #1132: an Approve pins the Lesson it approved. Its button carries
// lessonPin() of the Lesson's title and text as posted in #web-pm, the record
// keeps it, and every approved Lesson's block at the head must still give the
// same pin. A Lesson edited after its Approve, or an Approve with no pin,
// waits for the Project Manager on GitHub.

import { createHash } from 'node:crypto';
import { RECORDS_LOGIN } from './slack-approved.ts';

/** Who opens a Lesson pull request (engine.ts BOT). */
export const BOT_LOGIN = 'chesamel-bot[bot]';
/** consolidation-rules.ts LABEL and BRANCH_PREFIX. */
export const LESSON_LABEL = 'consolidation';
export const LESSON_BRANCH_PREFIX = 'consolidation-';
/** consolidation-rules.ts COMPANY_FILE, COMPANY_HEADING and PLACEHOLDER, and addLessons()'s sentence under a new heading. */
export const COMPANY_FILE = 'site-agents/company-knowledge.md';
export const COMPANY_HEADING = '## Lessons for every Role';
export const COMPANY_INTRO = 'Lessons that apply to every Role, approved by the Project Manager through Consolidation (#26, ADR-0003).';
export const PLACEHOLDER = 'No Lessons yet. ';

const BATCH = /<!-- consolidation-batch: (\d{4}-\d{2}-\d{2}(?:-\d+)?) -->/;
/** consolidation-rules.ts batchOf(). */
export const lessonBatchOf = (body: string | null | undefined) => BATCH.exec(body ?? '')?.[1] ?? null;

/** consolidation-rules.ts isLessonPr(): chesamel-bot's, from a consolidation branch, labelled. */
export const isLessonPull = (p: { author: string; branch: string; labels: string[] }) =>
  p.author === BOT_LOGIN && p.branch.startsWith(LESSON_BRANCH_PREFIX) && p.labels.includes(LESSON_LABEL);

const DIARY = /^site-agents\/[a-z][a-z-]{0,30}\/diary\/[A-Za-z0-9._-]+\.md$/;
const ROLE_LESSONS = /^site-agents\/[a-z][a-z-]{0,30}\/lessons\.md$/;
/** A file whose text is Lessons: a Role's lessons.md, or Company Knowledge. */
export const isLessonsFile = (path: string) => ROLE_LESSONS.test(path) || path === COMPANY_FILE;
export const isDiaryEntry = (path: string) => DIARY.test(path);

export type LessonAnswer = 'approve' | 'reject';
/** slack-pm.ts lessonAnswerMark()'s record, read back: an Approve may end with its Lesson's pin (#1132). */
const ANSWER_MARK = /^<!-- slack-lesson: (\d{4}-\d{2}-\d{2}(?:-\d+)?) (L\d+) (approve|reject)(?: ([0-9a-f]{64}))? -->$/;

/** A pin: lessonPin()'s sha256, in hex. */
export const PIN = /^[0-9a-f]{64}$/;

/** The one form a Lesson's title or text is pinned in: the body's `\#` escape undone, whitespace collapsed. */
const pinForm = (s: string) => s.replace(/\r\n/g, '\n').replace(/^\\#/gm, '#').replace(/\s+/g, ' ').trim();

/**
 * #1132: a Lesson's pin, the sha256 of its title and text. The same for the
 * Lesson as the pull request body shows it (slack-pm.ts lessonsOf(), what
 * #web-pm posts) and as its block in a lessons file shows it (lessonPinsIn()).
 */
export const lessonPin = (title: string, text: string) => createHash('sha256').update(`${pinForm(title)}\n${pinForm(text)}`).digest('hex');

type Comment = { user: { login: string } | null; body: string | null };

/** chesamel-records' records for `batch`, oldest first. */
function records(comments: Comment[], batch: string): { id: string; answer: LessonAnswer; pin: string | null }[] {
  const out: { id: string; answer: LessonAnswer; pin: string | null }[] = [];
  for (const c of comments) {
    if (c.user?.login !== RECORDS_LOGIN) continue;
    const m = (c.body ?? '').replace(/\r\n/g, '\n').split('\n')[0].match(ANSWER_MARK);
    if (m && m[1] === batch) out.push({ id: m[2], answer: m[3] as LessonAnswer, pin: m[4] ?? null });
  }
  return out;
}

/** The newest answer to each Lesson of `batch`, from chesamel-records' records (slack-pm.ts lessonAnswers()); #1131: chesamel-bot's never count. */
export function recordedAnswers(comments: Comment[], batch: string): Map<string, LessonAnswer> {
  return new Map(records(comments, batch).map((r) => [r.id, r.answer]));
}

/** #1132: the pin of each Lesson's newest record (null when that record carries none: a Reject, or an Approve pressed before #1132). */
export function recordedPins(comments: Comment[], batch: string): Map<string, string | null> {
  return new Map(records(comments, batch).map((r) => [r.id, r.pin]));
}

/** The Lessons the body lists (`#### L2: …`), and whether each is struck through by a drop (consolidation-rules.ts bodyAfterDrops()). */
export function listedLessons(body: string | null | undefined): { id: string; dropped: boolean }[] {
  const out: { id: string; dropped: boolean }[] = [];
  for (const m of (body ?? '').replace(/\r\n/g, '\n').matchAll(/^#### (~~)?(L\d+): /gm)) out.push({ id: m[2], dropped: !!m[1] });
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const blocks = (batch: string) => new RegExp(`<!-- lesson ${escape(batch)} (L\\d+) -->[\\s\\S]*?<!-- /lesson -->`, 'g');

/** The ids of `batch`'s Lesson blocks in a lessons file (consolidation-rules.ts lessonBlock()). */
export const lessonIdsIn = (text: string, batch: string) => [...text.matchAll(blocks(batch))].map((m) => m[1]);

/**
 * #1132: the pin of each of `batch`'s Lesson blocks in a lessons file, from
 * its `### <title>` line and the text below it, up to its last `From: ` line
 * (consolidation-rules.ts lessonBlock()). Null when the block has no title line.
 */
export function lessonPinsIn(text: string, batch: string): Map<string, string | null> {
  const out = new Map<string, string | null>();
  const re = new RegExp(`<!-- lesson ${escape(batch)} (L\\d+) -->\\n([\\s\\S]*?)\\n?<!-- /lesson -->`, 'g');
  for (const m of text.replace(/\r\n/g, '\n').matchAll(re)) {
    const lines = m[2].split('\n');
    const title = lines[0].match(/^### (.*)$/);
    if (!title) {
      out.set(m[1], null);
      continue;
    }
    let from = lines.length;
    for (let k = lines.length - 1; k > 0; k--) if (lines[k].startsWith('From: ')) { from = k; break; }
    out.set(m[1], lessonPin(title[1], lines.slice(1, from).join('\n')));
  }
  return out;
}

const flat = (s: string) => s.replace(/\r\n/g, '\n').replace(PLACEHOLDER, '').replace(/\s+/g, ' ').trim();

/**
 * Whether a lessons file at the head differs from the merge base only by
 * `batch`'s Lesson blocks: with them taken out, the "No Lessons yet." sentence
 * they replace set aside (and Company Knowledge's heading, when the batch
 * added it), the two read the same, whitespace aside.
 */
export function onlyLessonsAdded(path: string, base: string | undefined, head: string, batch: string): boolean {
  let rest = head.replace(blocks(batch), '');
  const before = base ?? '';
  if (path === COMPANY_FILE && !before.includes(COMPANY_HEADING)) rest = rest.replace(`${COMPANY_HEADING}\n\n${COMPANY_INTRO}`, '');
  return flat(rest) === flat(before);
}

export type LessonsAnswered = { answered: true; approved: string[] } | { answered: false; why: string };

/**
 * #1048: whether every Lesson of a Lesson pull request has the Project
 * Manager's answer, with only Lessons and Diary entries changed, so the
 * `Policy check` treats it as approved by them. `why` says, in plain words,
 * what it still waits for.
 */
export function lessonsAnswered(o: {
  batch: string;
  body: string | null | undefined;
  files: { filename: string; status: string; previous_filename?: string }[];
  /** Each lessons file's text: `base` at the merge base (undefined when it is new), `head` at the head. */
  texts: Record<string, { base: string | undefined; head: string }>;
  comments: { user: { login: string } | null; body: string | null }[];
}): LessonsAnswered {
  const other = o.files.find((f) => f.status === 'removed' || f.status === 'renamed' || !!f.previous_filename || !(isDiaryEntry(f.filename) || isLessonsFile(f.filename)));
  if (other) return { answered: false, why: `it changes \`${other.filename}\`, which isn't a Lesson or a Diary entry` };
  const inFiles: string[] = [];
  const filePins = new Map<string, string | null>();
  for (const f of o.files.filter((x) => isLessonsFile(x.filename))) {
    const text = o.texts[f.filename];
    if (!text) return { answered: false, why: `\`${f.filename}\` couldn't be read` };
    if (!onlyLessonsAdded(f.filename, text.base, text.head, o.batch)) return { answered: false, why: `\`${f.filename}\` changes more than this batch's Lessons` };
    inFiles.push(...lessonIdsIn(text.head, o.batch));
    for (const [id, pin] of lessonPinsIn(text.head, o.batch)) filePins.set(id, pin);
  }
  const listed = listedLessons(o.body);
  if (!listed.length) return { answered: false, why: 'its body lists no Lessons' };
  const answers = recordedAnswers(o.comments, o.batch);
  const unanswered = listed.filter((l) => !l.dropped && !answers.has(l.id)).map((l) => l.id);
  if (unanswered.length) return { answered: false, why: `${unanswered.join(', ')} ${unanswered.length === 1 ? 'has' : 'have'} no answer in #web-pm yet` };
  const notListed = inFiles.filter((id) => !listed.some((l) => l.id === id));
  if (notListed.length) return { answered: false, why: `${notListed.join(', ')} ${notListed.length === 1 ? 'is' : 'are'} in the files but not in the body` };
  const waiting = inFiles.filter((id) => answers.get(id) !== 'approve');
  if (waiting.length) return { answered: false, why: `${waiting.join(', ')} ${waiting.length === 1 ? 'is' : 'are'} rejected or dropped but still in the files, until the drop is pushed` };
  // #1132: each approved Lesson's text in the files is still the one approved in #web-pm.
  const pins = recordedPins(o.comments, o.batch);
  const unpinned = [...new Set(inFiles.filter((id) => !pins.get(id)))];
  if (unpinned.length) return { answered: false, why: `${unpinned.join(', ')} ${unpinned.length === 1 ? 'has an Approve' : 'have Approves'} in #web-pm that ${unpinned.length === 1 ? "doesn't" : "don't"} pin the Lesson's text (pressed before #1132)` };
  const changed = [...new Set(inFiles.filter((id) => filePins.get(id) !== pins.get(id)))];
  if (changed.length) return { answered: false, why: `${changed.join(', ')} ${changed.length === 1 ? 'was' : 'were'} edited after ${changed.length === 1 ? 'its' : 'their'} Approve: the text in the files isn't the one posted in #web-pm` };
  return { answered: true, approved: [...new Set(inFiles)] };
}
