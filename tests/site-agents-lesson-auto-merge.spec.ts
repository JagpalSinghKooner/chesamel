// #1048 (ADR-0018 decision 5, ADR-0016 decision 15's exception): a Lesson pull
// request merges by itself once every Lesson in it has the Project Manager's
// answer in #web-pm. The `Policy check` counts the answers as their approval
// when only Lessons and Diary entries change (.github/policy/lessons.ts), and
// the job that records the last answer turns on auto-merge
// (.github/agents/lesson-auto-merge.ts). A Reject's drop commit needs no fresh
// presses; `Drop L2` typed on GitHub keeps working; anything else in the pull
// request waits for the Project Manager, as before.

import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BRANCH_PREFIX,
  COMPANY,
  COMPANY_FILE as RULES_COMPANY_FILE,
  COMPANY_HEADING as RULES_COMPANY_HEADING,
  LABEL,
  PLACEHOLDER as RULES_PLACEHOLDER,
  addLessons,
  batchOf,
  bodyAfterDrops,
  isLessonPr,
  lessonBlock,
  numbered,
  prBody,
  removeLesson,
} from '../.github/agents/consolidation-rules.ts';
import { BOT, PROJECT_MANAGER } from '../.github/agents/engine.ts';
import { LESSON_REPLY, everyLessonAnswered, lessonAnswerComment, lessonAnswers, lessonStep, lessonsAnsweredComment, lessonsOf, pmItemMessage } from '../.github/agents/slack-pm.ts';
import { lessonAutoMerge, lessonMergeComment } from '../.github/agents/lesson-auto-merge-rules.ts';
import {
  BOT_LOGIN,
  COMPANY_FILE,
  COMPANY_HEADING,
  LESSON_BRANCH_PREFIX,
  LESSON_LABEL,
  PLACEHOLDER,
  isLessonPull,
  lessonBatchOf,
  lessonPin,
  lessonsAnswered,
  listedLessons,
  onlyLessonsAdded,
  recordedAnswers,
} from '../.github/policy/lessons.ts';
import { evaluate, report, type ChangedFile, type PolicyInput } from '../.github/policy/policy.ts';

const BATCH = '2026-12-14';
const SHA = 'a'.repeat(40);
const DEV = 'site-agents/developer/lessons.md';
const DIARY = 'site-agents/developer/diary/2026-12-10-review-send-back-1-pr2-r3.md';
// #1131: an answer's record is chesamel-records'; chesamel-bot's never counts.
const RECORDS = 'chesamel-records[bot]';
const rec = (body: string) => ({ user: { login: RECORDS }, body });

// A Lesson pull request as consolidation-apply.ts writes it: L1 and L2 for the Developer, L3 for every Role.
const lessons = numbered([
  { role: 'developer', title: 'Read the ticket first', text: 'Read it all.', entries: [DIARY] },
  { role: 'developer', title: 'Run the touched tests', text: 'Run them.', entries: [DIARY] },
  { role: COMPANY, title: 'Cite what you checked', text: 'Cite it.', entries: [DIARY] },
]);
// #1132: an Approve's record pins the Lesson's text as posted (tests/site-agents-lesson-pin.spec.ts).
const pinOf = (id: string) => lessons.map((l) => ({ id: l.id, pin: lessonPin(l.title, l.text) })).find((l) => l.id === id)?.pin;
const answer = (id: string, a: 'approve' | 'reject') => rec(lessonAnswerComment({ batch: BATCH, id, answer: a, name: 'Jagpal', pin: pinOf(id) }));
const DEV_BASE = '# Developer Lessons\n\nLessons arrive here through Consolidation (#26). No Lessons yet. A Developer acts on what is here.\n';
const CK_BASE = readFileSync('site-agents/company-knowledge.md', 'utf8');
const devHead = addLessons(DEV_BASE, lessons.filter((l) => l.role === 'developer').map((l) => lessonBlock(l, BATCH)));
const ckHead = addLessons(CK_BASE, lessons.filter((l) => l.role === COMPANY).map((l) => lessonBlock(l, BATCH)), true);
const BODY = prBody({ batch: BATCH, lessons, flagged: [], batchEntries: [DIARY], summary: 'Three Lessons.', why: '7 days', run: 'https://example.test/run' });
const FILES: ChangedFile[] = [
  { filename: DEV, status: 'modified' },
  { filename: COMPANY_FILE, status: 'modified' },
  { filename: DIARY, status: 'added' },
];
const TEXTS = { [DEV]: { base: DEV_BASE, head: devHead }, [COMPANY_FILE]: { base: CK_BASE, head: ckHead } };

/** The Lesson pull request after a drop: the Lesson out of its file, its heading struck through (consolidation-pr.ts applyDrops). */
const dropped = (id: string) => ({ texts: { ...TEXTS, [DEV]: { base: DEV_BASE, head: removeLesson(devHead, BATCH, id).text } }, body: bodyAfterDrops(BODY, [id]) });

const check = (o: { comments: { user: { login: string } | null; body: string | null }[]; files?: ChangedFile[]; texts?: typeof TEXTS; body?: string }) => {
  const lessonState = lessonsAnswered({ batch: BATCH, body: o.body ?? BODY, files: o.files ?? FILES, texts: o.texts ?? TEXTS, comments: o.comments });
  const input: PolicyInput = { author: BOT, headSha: SHA, body: o.body ?? BODY, commitMessages: [`Consolidation ${BATCH}`], files: o.files ?? FILES, reviews: [], isChangeRequest: false, lessons: lessonState };
  return { lessonState, result: evaluate(input) };
};

test.describe('the Policy check on a Lesson pull request (#1048)', () => {
  test('all Lessons approved in #web-pm: green, counted as the Project Manager’s approval', () => {
    const { lessonState, result } = check({ comments: [answer('L1', 'approve'), answer('L2', 'approve'), answer('L3', 'approve')] });
    expect(lessonState).toEqual({ answered: true, approved: ['L1', 'L2', 'L3'] });
    expect(result.conclusion).toBe('success');
    expect(result.lessonsCleared).toBe(true);
    expect(report(result).title).toBe("Passed: every Lesson has the Project Manager's answer in #web-pm (#1048)");
  });

  test('one rejected and the rest approved: waits for the drop, then passes on the drop’s head with no fresh press', () => {
    const comments = [answer('L1', 'approve'), answer('L2', 'reject'), answer('L3', 'approve')];
    const before = check({ comments });
    expect(before.result.conclusion).toBe('failure');
    expect(before.result.failures.find((f) => f.rule === 'risky-path')?.message).toContain('L2 is rejected or dropped but still in the files');
    expect(before.result.approvalOnly).toBe(true);
    // The drop commit is a new head; the answers name no commit, so they still count.
    const after = check({ comments, ...dropped('L2') });
    expect(after.lessonState).toEqual({ answered: true, approved: ['L1', 'L3'] });
    expect(after.result.conclusion).toBe('success');
  });

  test('`Drop L2` typed on GitHub counts as its answer', () => {
    const r = check({ comments: [answer('L1', 'approve'), answer('L3', 'approve')], ...dropped('L2') });
    expect(r.result.conclusion).toBe('success');
  });

  test('one Lesson unanswered: it waits, and says which', () => {
    const r = check({ comments: [answer('L1', 'approve'), answer('L3', 'approve')] });
    expect(r.lessonState).toEqual({ answered: false, why: 'L2 has no answer in #web-pm yet' });
    expect(r.result.conclusion).toBe('failure');
    expect(r.result.failures.map((f) => f.rule)).toContain('risky-path');
    expect(r.result.failures.find((f) => f.rule === 'risky-path')!.message).toContain('this one waits because L2 has no answer in #web-pm yet');
    // A record from anyone but chesamel-records (chesamel-bot included, #1131), or for another batch, is no answer.
    const forged = check({ comments: [answer('L1', 'approve'), { user: { login: 'someone' }, body: lessonAnswerComment({ batch: BATCH, id: 'L2', answer: 'approve', name: 'X' }) }, rec(lessonAnswerComment({ batch: '2026-12-07', id: 'L2', answer: 'approve', name: 'J' })), answer('L3', 'approve')] });
    expect(forged.result.conclusion).toBe('failure');
    const asBot = check({ comments: [answer('L1', 'approve'), { user: { login: BOT }, body: lessonAnswerComment({ batch: BATCH, id: 'L2', answer: 'approve', name: 'J' }) }, answer('L3', 'approve')] });
    expect(asBot.lessonState).toEqual({ answered: false, why: 'L2 has no answer in #web-pm yet' });
  });

  test('a Lesson pull request carrying another file still waits for the Project Manager', () => {
    const all = [answer('L1', 'approve'), answer('L2', 'approve'), answer('L3', 'approve')];
    for (const extra of [{ filename: 'site-agents/developer/role.md', status: 'modified' as const }, { filename: '.github/agents/engine.ts', status: 'modified' as const }, { filename: 'src/pages/index.astro', status: 'modified' as const }]) {
      const r = check({ comments: all, files: [...FILES, extra] });
      expect(r.lessonState.answered, extra.filename).toBe(false);
      expect(r.result.conclusion, extra.filename).toBe('failure');
      expect(r.result.lessonsCleared, extra.filename).toBeUndefined();
    }
    // A lessons file changed beyond this batch's Lessons, or Company Knowledge's text above them, waits too.
    const edited = check({ comments: all, texts: { ...TEXTS, [DEV]: { base: DEV_BASE, head: devHead.replace('A Developer acts', 'A Developer may ignore') } } });
    expect(edited.lessonState).toEqual({ answered: false, why: `\`${DEV}\` changes more than this batch's Lessons` });
    const ck = check({ comments: all, texts: { ...TEXTS, [COMPANY_FILE]: { base: CK_BASE, head: ckHead.replace('1. `AGENTS.md`', '1. Nothing') } } });
    expect(ck.result.conclusion).toBe('failure');
    // A deleted Diary entry or lessons file is no Lesson either.
    expect(check({ comments: all, files: [...FILES, { filename: 'site-agents/designer/diary/x.md', status: 'removed' }] }).result.conclusion).toBe('failure');
  });

  test('never cleared by the answers: production-red and AI attribution', () => {
    const lessonState = lessonsAnswered({ batch: BATCH, body: BODY, files: FILES, texts: TEXTS, comments: [answer('L1', 'approve'), answer('L2', 'approve'), answer('L3', 'approve')] });
    const base: PolicyInput = { author: BOT, headSha: SHA, body: BODY, commitMessages: ['x'], files: FILES, reviews: [], isChangeRequest: false, lessons: lessonState };
    expect(evaluate({ ...base, productionRed: 9 }).failures.map((f) => f.rule)).toEqual(['production-red']);
    expect(evaluate({ ...base, commitMessages: ['x\n\nCo-Authored-By: Claude <x@y>'] }).failures.map((f) => f.rule)).toEqual(['ai-attribution']);
  });

  test('a body listing no Lessons never merges on answers alone', () => {
    expect(lessonsAnswered({ batch: BATCH, body: 'nothing', files: [FILES[2]], texts: {}, comments: [] })).toEqual({ answered: false, why: 'its body lists no Lessons' });
  });

  test('Company Knowledge gaining its heading in this batch still counts as Lessons only', () => {
    const base = CK_BASE.slice(0, CK_BASE.indexOf(COMPANY_HEADING)).trimEnd() + '\n';
    const head = addLessons(base, [lessonBlock(lessons[2], BATCH)], true);
    expect(onlyLessonsAdded(COMPANY_FILE, base, head, BATCH)).toBe(true);
    expect(onlyLessonsAdded(COMPANY_FILE, base, head + '\nMore.\n', BATCH)).toBe(false);
  });
});

test.describe('the Policy check’s copies stay equal to Consolidation’s and #web-pm’s (#1048)', () => {
  test('names, the batch mark and what a Lesson pull request is', () => {
    expect([LESSON_LABEL, LESSON_BRANCH_PREFIX, COMPANY_FILE, COMPANY_HEADING, PLACEHOLDER, BOT_LOGIN]).toEqual([LABEL, BRANCH_PREFIX, RULES_COMPANY_FILE, RULES_COMPANY_HEADING, RULES_PLACEHOLDER, BOT]);
    expect(lessonBatchOf(BODY)).toBe(batchOf(BODY));
    for (const p of [
      { user: { login: BOT }, head: { ref: `consolidation-${BATCH}` }, labels: ['consolidation'] },
      { user: { login: 'someone' }, head: { ref: `consolidation-${BATCH}` }, labels: ['consolidation'] },
      { user: { login: BOT }, head: { ref: '12-x' }, labels: ['consolidation'] },
      { user: { login: BOT }, head: { ref: `consolidation-${BATCH}` }, labels: [] },
    ]) {
      const pull = { number: 1, state: 'open', user: p.user, head: { ref: p.head.ref, sha: SHA }, labels: p.labels.map((name) => ({ name })), body: BODY };
      expect(isLessonPull({ author: p.user.login, branch: p.head.ref, labels: p.labels })).toBe(isLessonPr(pull));
    }
  });

  test('the answer records and the Lessons the body lists read the same both sides', () => {
    const comments = [answer('L1', 'approve'), answer('L2', 'reject'), answer('L2', 'approve')];
    expect([...recordedAnswers(comments, BATCH)]).toEqual([...lessonAnswers(comments, BATCH)]);
    expect([...recordedAnswers(comments, BATCH)]).toEqual([['L1', 'approve'], ['L2', 'approve']]);
    const struck = bodyAfterDrops(BODY, ['L2']);
    expect(listedLessons(struck)).toEqual(lessonsOf(struck).map((l) => ({ id: l.id, dropped: l.dropped })));
  });
});

test.describe('turning on auto-merge once every Lesson has an answer (#1048)', () => {
  const pull = { state: 'open', head: { sha: SHA }, auto_merge: null };

  test('every Lesson answered: a record or a drop for each, and at least one Lesson', () => {
    const body = lessonsOf(bodyAfterDrops(BODY, ['L2']));
    expect(everyLessonAnswered(body, new Map([['L1', 'approve'], ['L3', 'approve']]))).toBe(true);
    expect(everyLessonAnswered(body, new Map([['L1', 'approve']]))).toBe(false);
    expect(everyLessonAnswered([], new Map())).toBe(false);
    const pr = { open: true, lesson: true, batch: BATCH, lessons: lessonsOf(BODY) };
    expect(lessonStep({ answer: 'approve', id: 'L3', pin: pinOf('L3'), batch: BATCH, answers: new Map([['L1', 'approve'], ['L2', 'reject']]), pr })).toMatchObject({ do: 'record', done: true });
  });

  test('auto-merge on; already on; closed; already clean merges pinned to the head; any other refusal is said', async () => {
    const calls: string[] = [];
    const deps = (errors: { message: string }[]) => ({ enableAutoMerge: async () => (calls.push('enable'), errors), squash: async (h: string) => void calls.push(`squash ${h}`) });
    expect(await lessonAutoMerge({ pull, ...deps([]) })).toEqual({ outcome: 'auto-merge' });
    expect(await lessonAutoMerge({ pull: { ...pull, auto_merge: {} }, ...deps([]) })).toEqual({ outcome: 'already' });
    expect(await lessonAutoMerge({ pull: { ...pull, state: 'closed' }, ...deps([]) })).toEqual({ outcome: 'not-open' });
    expect(calls).toEqual(['enable']);
    expect(await lessonAutoMerge({ pull, ...deps([{ message: 'Pull request is in clean status' }]) })).toEqual({ outcome: 'merged', head: SHA });
    expect(calls.at(-1)).toBe(`squash ${SHA}`);
    const refused = await lessonAutoMerge({ pull, ...deps([{ message: 'Auto merge is not allowed for this repository' }]) });
    expect(refused).toEqual({ outcome: 'refused', why: 'Auto merge is not allowed for this repository' });
    expect(lessonMergeComment(refused)).toContain(`@${PROJECT_MANAGER}`);
    expect(lessonMergeComment({ outcome: 'auto-merge' })).toContain('auto-merge (squash) is on');
    expect(lessonMergeComment({ outcome: 'already' })).toBeNull();
  });

  test('#web-pm says it merges once every Lesson has an answer, never that the local window approves', () => {
    const item = pmItemMessage({ kind: 'lesson', number: 90, pr: true, title: 'Read the ticket first', repo: 'o/r', lesson: { id: 'L1', batch: BATCH, role: 'Developer' } });
    expect(item.text).toContain('Once every Lesson has an answer, the pull request merges by itself');
    for (const text of [item.text, LESSON_REPLY.done, lessonsAnsweredComment({ pm: PROJECT_MANAGER, approved: ['L1'], rejected: ['L2'] }), lessonAnswerComment({ batch: BATCH, id: 'L1', answer: 'approve', name: 'J' })]) {
      expect(text).not.toContain('local window');
      expect(text).not.toMatch(/nothing merges|never merges/i);
    }
  });

  test('the drop job and the slack job both turn it on, and the press runs the Policy check again', () => {
    expect(readFileSync('.github/agents/consolidation-pr.ts', 'utf8')).toMatch(/everyLessonAnswered\(lessonsOf\(body\), answers\)\) console\.log\(await turnOnLessonAutoMerge\(pull\.number\)\)/);
    const receive = readFileSync('.github/agents/slack-pm-receive.ts', 'utf8');
    expect(receive).toContain('const merge = done ? `; ${await turnOnLessonAutoMerge(v.pr)}` : \'\';');
    expect(receive).toContain('if (done) await rerunPolicy(v.pr);');
  });

  test('the rules file loads with no GitHub environment, so this spec runs in CI without a token', () => {
    // CI's selected-test run has no GITHUB_TOKEN; github.ts throws on import without one.
    const res = spawnSync(process.execPath, ['--input-type=module', '--eval', `await import(${JSON.stringify(pathToFileURL(resolve('.github/agents/lesson-auto-merge-rules.ts')).href)});`], {
      env: { PATH: process.env.PATH ?? '' },
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}${res.stderr}`).toBe(0);
    expect(readFileSync('.github/agents/lesson-auto-merge-rules.ts', 'utf8')).not.toContain("from './github.ts'");
  });

  test('consolidation-pr.ts loads (it runs nothing for another event)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lesson-auto-merge-'));
    try {
      const event = join(dir, 'event.json');
      writeFileSync(event, '{}');
      const res = spawnSync(process.execPath, [resolve('.github/agents/consolidation-pr.ts')], {
        env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'x', GITHUB_EVENT_NAME: 'push', GITHUB_EVENT_PATH: event },
        encoding: 'utf8',
      });
      expect(res.status, `${res.stdout}${res.stderr}`).toBe(0);
      expect(res.stdout).toContain('Nothing to do for push');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------- run.ts on a stand-in GitHub

interface Route {
  match: string;
  method?: string;
  body: unknown;
}

function policyRun(routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), 'lesson-policy-'));
  try {
    const stub = join(dir, 'stub.mjs');
    writeFileSync(
      stub,
      `const routes = ${JSON.stringify(routes)};
globalThis.setTimeout = ((orig) => (fn, ms, ...a) => orig(fn, 0, ...a))(globalThis.setTimeout);
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url ?? String(input);
  const method = init.method ?? 'GET';
  const r = routes.find((r) => (r.method ?? 'GET') === method && url.includes(r.match));
  if (!r) return new Response('not stubbed: ' + method + ' ' + url, { status: 418 });
  const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
  return new Response(text, { status: 200, headers: { 'content-type': typeof r.body === 'string' ? 'text/plain' : 'application/json' } });
};
`,
    );
    const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve('.github/policy/run.ts')], {
      env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', PR_NUMBER: '90', DRY_RUN: '1' },
      encoding: 'utf8',
    });
    return { status: res.status, out: `${res.stdout}${res.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe('run.ts reads a Lesson pull request’s files and answers (#1048)', () => {
  const HEAD = 'h'.repeat(40);
  const routes = (comments: unknown[]): Route[] => [
    { match: '/pulls/90/files', body: FILES },
    { match: '/pulls/90/commits', body: [{ commit: { message: `Consolidation ${BATCH}` } }] },
    { match: '/pulls/90/reviews', body: [] },
    { match: '/pulls/90', body: { head: { sha: HEAD, ref: `consolidation-${BATCH}` }, base: { sha: 'b1', ref: 'main' }, user: { login: BOT }, body: BODY, labels: [{ name: 'consolidation' }] } },
    { method: 'POST', match: '/graphql', body: { data: { repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } } } },
    { match: '/contents/site-agents/scopes.json', body: readFileSync('site-agents/scopes.json', 'utf8') },
    { match: '/compare/', body: { merge_base_commit: { sha: 'm1' } } },
    { match: `/contents/${DEV}?ref=${HEAD}`, body: devHead },
    { match: `/contents/${DEV}?ref=m1`, body: DEV_BASE },
    { match: `/contents/${COMPANY_FILE}?ref=${HEAD}`, body: ckHead },
    { match: `/contents/${COMPANY_FILE}?ref=m1`, body: CK_BASE },
    { match: '/issues/90/comments', body: comments },
    { match: '/issues?state=all', body: [] },
    // #1165: the open `paused` issues (pause.ts).
    { match: '/issues?state=open&labels=paused', body: [] },
    { match: `/commits/${HEAD}/check-runs`, body: { check_runs: [] } },
  ];

  test('every Lesson approved: success; one unanswered: it waits for the Project Manager', () => {
    const ok = policyRun(routes([answer('L1', 'approve'), answer('L2', 'approve'), answer('L3', 'approve')]));
    expect(ok.status, ok.out).toBe(0);
    expect(ok.out).toContain("success: Passed: every Lesson has the Project Manager's answer in #web-pm (#1048)");
    const waiting = policyRun(routes([answer('L1', 'approve'), answer('L3', 'approve')]));
    expect(waiting.status, waiting.out).toBe(0);
    expect(waiting.out).toContain("failure: Waiting for the Project Manager's approval (approval only)");
    expect(waiting.out).toContain('L2 has no answer in #web-pm yet');
  });
});
