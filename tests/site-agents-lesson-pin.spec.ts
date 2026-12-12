// #1132 (follow-up from #1048, ADR-0018 decision 5): an Approve in #web-pm
// pins the Lesson's text it was posted with. The button carries the pin of
// the title and text #web-pm showed, the record keeps it, and the `Policy
// check` counts the answers only while every approved Lesson's block in the
// files still gives that pin. An edit after the Approve, or an Approve with
// no pin (pressed before #1132), waits for the Project Manager on GitHub.

import { test, expect } from '@playwright/test';
import { COMPANY, addLessons, bodyAfterDrops, lessonBlock, numbered, prBody, removeLesson } from '../.github/agents/consolidation-rules.ts';
import { LESSON_REPLY, lessonAnswerComment, lessonAnswerMark, lessonStep, lessonValue, lessonsOf, parseLessonValue, pmItemMessage } from '../.github/agents/slack-pm.ts';
import { lessonPin, lessonPinsIn, lessonsAnswered, recordedAnswers, recordedPins } from '../.github/policy/lessons.ts';
import { readFileSync } from 'node:fs';

const BATCH = '2026-12-14';
const DEV = 'site-agents/developer/lessons.md';
const CK = 'site-agents/company-knowledge.md';
const DIARY = 'site-agents/developer/diary/2026-12-10-review-send-back-1-pr2-r3.md';
const RECORDS = 'chesamel-records[bot]';

const lessons = numbered([
  { role: 'developer', title: 'Read the ticket first', text: 'Read it all.\n\n# Not a heading\nSecond paragraph, with `code`.', entries: [DIARY] },
  { role: 'developer', title: 'Run the touched tests', text: 'Run them.', entries: [DIARY] },
  { role: COMPANY, title: 'Cite what you checked', text: 'Cite it.', entries: [DIARY] },
]);
const DEV_BASE = '# Developer Lessons\n\nNo Lessons yet. A Developer acts on what is here.\n';
const CK_BASE = readFileSync(CK, 'utf8');
const devHead = addLessons(DEV_BASE, lessons.filter((l) => l.role === 'developer').map((l) => lessonBlock(l, BATCH)));
const ckHead = addLessons(CK_BASE, lessons.filter((l) => l.role === COMPANY).map((l) => lessonBlock(l, BATCH)), true);
const BODY = prBody({ batch: BATCH, lessons, flagged: [], batchEntries: [DIARY], summary: 'S', why: 'w', run: 'r' });
const FILES = [
  { filename: DEV, status: 'modified' },
  { filename: CK, status: 'modified' },
  { filename: DIARY, status: 'added' },
];
const TEXTS = { [DEV]: { base: DEV_BASE, head: devHead }, [CK]: { base: CK_BASE, head: ckHead } };
const posted = lessonsOf(BODY);
const pinOf = (id: string) => posted.find((l) => l.id === id)!.pin;
const rec = (body: string) => ({ user: { login: RECORDS }, body });
/** An Approve's record; `null` for one pressed before #1132, with no pin. */
const approve = (id: string, pin: string | null = pinOf(id)) => rec(lessonAnswerComment({ batch: BATCH, id, answer: 'approve', name: 'Jagpal', pin: pin ?? undefined }));
const ALL = () => [approve('L1'), approve('L2'), approve('L3')];
const check = (o: { comments: ReturnType<typeof rec>[]; texts?: typeof TEXTS }) => lessonsAnswered({ batch: BATCH, body: BODY, files: FILES, texts: o.texts ?? TEXTS, comments: o.comments });

test.describe('a Lesson’s pin (#1132)', () => {
  test('the body’s Lesson (what #web-pm posts) and its block in the files give the same pin, every paragraph included', () => {
    expect(posted[0].text).toBe('Read it all.\n\n\\# Not a heading\nSecond paragraph, with `code`.');
    const inFiles = new Map([...lessonPinsIn(devHead, BATCH), ...lessonPinsIn(ckHead, BATCH)]);
    expect([...inFiles.keys()]).toEqual(['L1', 'L2', 'L3']);
    for (const l of posted) expect(inFiles.get(l.id), l.id).toBe(l.pin);
    expect(new Set(posted.map((l) => l.pin)).size).toBe(3);
    expect(lessonPin('A', 'b')).toMatch(/^[0-9a-f]{64}$/);
    expect(lessonPin('A', 'b')).not.toBe(lessonPin('A', 'c'));
    expect(lessonPin('A', 'b')).not.toBe(lessonPin('B', 'b'));
  });

  test('the Lesson’s buttons carry the pin, and parse back; a bad pin is refused', () => {
    const item = pmItemMessage({ kind: 'lesson', number: 90, pr: true, title: 'T', repo: 'o/r', lesson: { id: 'L1', batch: BATCH, role: 'Developer', pin: pinOf('L1') } });
    const values = (item.blocks[1] as { elements: { value: string }[] }).elements.map((b) => b.value);
    expect(values).toEqual([lessonValue(90, BATCH, 'L1', pinOf('L1')), lessonValue(90, BATCH, 'L1', pinOf('L1'))]);
    expect(parseLessonValue(values[0])).toEqual({ pr: 90, batch: BATCH, id: 'L1', pin: pinOf('L1') });
    expect(parseLessonValue(`90:${BATCH}:L1:xyz`)).toBeNull();
    expect(() => pmItemMessage({ kind: 'lesson', number: 90, pr: true, title: 'T', repo: 'o/r', lesson: { id: 'L1', batch: BATCH, role: 'D', pin: 'nope' } })).toThrow(/pin/);
  });

  test('an Approve’s record ends with the pin; a Reject’s doesn’t, so consolidation.yml still sees ` reject -->`', () => {
    const pin = pinOf('L1');
    expect(lessonAnswerComment({ batch: BATCH, id: 'L1', answer: 'approve', name: 'J', pin }).split('\n')[0]).toBe(`<!-- slack-lesson: ${BATCH} L1 approve ${pin} -->`);
    expect(lessonAnswerMark(BATCH, 'L1', 'reject', pin)).toBe(`<!-- slack-lesson: ${BATCH} L1 reject -->`);
    const comments = [approve('L1'), rec(lessonAnswerComment({ batch: BATCH, id: 'L2', answer: 'reject', name: 'J', pin }))];
    expect([...recordedAnswers(comments, BATCH)]).toEqual([['L1', 'approve'], ['L2', 'reject']]);
    expect([...recordedPins(comments, BATCH)]).toEqual([['L1', pin], ['L2', null]]);
  });
});

test.describe('the Policy check compares each Approve’s pin with the files (#1132)', () => {
  test('every Lesson approved with the text in the files: answered', () => {
    expect(check({ comments: ALL() })).toEqual({ answered: true, approved: ['L1', 'L2', 'L3'] });
  });

  test('a Lesson’s text or title edited after its Approve waits, naming it', () => {
    const text = check({ comments: ALL(), texts: { ...TEXTS, [DEV]: { base: DEV_BASE, head: devHead.replace('Run them.', 'Skip them.') } } });
    expect(text).toEqual({ answered: false, why: "L2 was edited after its Approve: the text in the files isn't the one posted in #web-pm" });
    const title = check({ comments: ALL(), texts: { ...TEXTS, [CK]: { base: CK_BASE, head: ckHead.replace('### Cite what you checked', '### Cite nothing') } } });
    expect(title.answered).toBe(false);
    expect(title.answered ? '' : title.why).toContain('L3 was edited after its Approve');
    // A paragraph past the first counts too.
    const later = check({ comments: ALL(), texts: { ...TEXTS, [DEV]: { base: DEV_BASE, head: devHead.replace('Second paragraph', 'Other paragraph') } } });
    expect(later.answered).toBe(false);
  });

  test('an Approve pinned to other text, or with no pin (pressed before #1132), waits', () => {
    expect(check({ comments: [approve('L1', pinOf('L2')), approve('L2'), approve('L3')] })).toEqual({ answered: false, why: "L1 was edited after its Approve: the text in the files isn't the one posted in #web-pm" });
    expect(check({ comments: [approve('L1', null), approve('L2'), approve('L3')] })).toEqual({ answered: false, why: "L1 has an Approve in #web-pm that doesn't pin the Lesson's text (pressed before #1132)" });
    // The newest record counts: a pinned Approve after an unpinned one passes.
    expect(check({ comments: [approve('L1', null), approve('L1'), approve('L2'), approve('L3')] }).answered).toBe(true);
  });

  test('a dropped Lesson needs no pin', () => {
    const body = bodyAfterDrops(BODY, ['L2']);
    const head = removeLesson(devHead, BATCH, 'L2').text;
    const r = lessonsAnswered({ batch: BATCH, body, files: FILES, texts: { ...TEXTS, [DEV]: { base: DEV_BASE, head } }, comments: [approve('L1'), approve('L3')] });
    expect(r).toEqual({ answered: true, approved: ['L1', 'L3'] });
  });
});

test.describe('the press itself (#1132)', () => {
  const pr = { open: true, lesson: true, batch: BATCH, lessons: posted };

  test('an Approve whose button pin is the body’s now records; another pin, or none, records nothing and says so', () => {
    expect(lessonStep({ answer: 'approve', id: 'L1', pin: pinOf('L1'), batch: BATCH, answers: new Map(), pr }).do).toBe('record');
    expect(lessonStep({ answer: 'approve', id: 'L1', pin: pinOf('L2'), batch: BATCH, answers: new Map(), pr })).toEqual({ do: 'reply', text: LESSON_REPLY.changed('L1') });
    expect(lessonStep({ answer: 'approve', id: 'L1', batch: BATCH, answers: new Map(), pr })).toEqual({ do: 'reply', text: LESSON_REPLY.changed('L1') });
    expect(LESSON_REPLY.changed('L1')).toContain('nothing was recorded');
  });

  test('a Reject records whatever its button carried', () => {
    expect(lessonStep({ answer: 'reject', id: 'L1', batch: BATCH, answers: new Map(), pr }).do).toBe('record');
    expect(lessonStep({ answer: 'reject', id: 'L1', pin: pinOf('L2'), batch: BATCH, answers: new Map(), pr }).do).toBe('record');
  });

  test('slack-pm-post.ts posts each Lesson with its pin, and slack-pm-receive.ts records the pressed one', () => {
    expect(readFileSync('.github/agents/slack-pm-post.ts', 'utf8')).toContain('lesson: { id: l.id, batch, role: l.role, pin: l.pin } }');
    const receive = readFileSync('.github/agents/slack-pm-receive.ts', 'utf8');
    expect(receive).toContain('pin: v.pin,');
    expect(receive).toContain('lessonAnswerComment({ batch: v.batch, id: v.id, answer, name: ctx.person.name, pin: v.pin })');
  });
});
