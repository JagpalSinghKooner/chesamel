import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  COMPANY,
  COMPANY_HEADING,
  LABEL,
  MAX_TURNS,
  PLACEHOLDER,
  TICKETS,
  WEEK_DAYS,
  addLessons,
  approvalNamesDrops,
  batchOf,
  bodyAfterDrops,
  consolidationTools,
  dropsOf,
  due,
  entryLink,
  findLastRun,
  finishedSince,
  isLessonPr,
  lessonBlock,
  lessonFile,
  newEntries,
  numbered,
  onReview,
  parseOutput,
  pendingDrops,
  prBody,
  removeLesson,
  type Closed,
  type Lesson,
  type Pull,
  type Review,
  type RunInfo,
} from '../.github/agents/consolidation-rules';

// Consolidation (#26): the Diaries become proposed Lessons in one pull request
// the Project Manager approves, weekly or after 10 finished tickets.

const yml = readFileSync('.github/workflows/consolidation.yml', 'utf8');
const schema = JSON.parse(readFileSync('.github/agents/consolidation-output.schema.json', 'utf8'));

const NEW = 'site-agents/developer/diary/2026-12-02-review-send-back-158-pr161-r1.md';
const NEW2 = 'site-agents/developer/diary/2026-12-03-pm-comment-170-c2.md';
const OLD = 'site-agents/developer/diary/2026-11-30-pm-comment-120-c1.md';
const DESIGN = 'site-agents/designer/diary/2026-12-03-pm-comment-171-c3.md';
const ROLES = ['content-writer', 'coordinator', 'designer', 'developer', 'reviewer'];
const ctx = { roles: ROLES, batch: [NEW, NEW2, DESIGN], history: [OLD] };

const lesson = (over: Partial<Lesson> = {}): Lesson => ({ role: 'developer', title: 'Never change an existing test', text: 'Add a new test file instead.', entries: [NEW], ...over });
const answer = (over: Record<string, unknown> = {}) => JSON.stringify({ outcome: 'lessons', summary: 'One repeat.', lessons: [lesson()], flagged: [], ...over });

test.describe('when it runs (Q98, Q95)', () => {
  const now = '2026-12-09T06:00:00Z';

  test('weekly, or after the 10th finished ticket, whichever comes first', () => {
    expect(WEEK_DAYS).toBe(7);
    expect(TICKETS).toBe(10);
    expect(due({ now, lastRun: '2026-12-02T06:00:00Z', finished: 0, openPr: null, manual: false }).due).toBe(true);
    expect(due({ now, lastRun: '2026-12-03T06:00:00Z', finished: 9, openPr: null, manual: false }).due).toBe(false);
    expect(due({ now, lastRun: '2026-12-08T06:00:00Z', finished: 10, openPr: null, manual: false }).due).toBe(true);
    expect(due({ now, lastRun: null, finished: 0, openPr: null, manual: false }).due).toBe(true);
  });

  test('not both for the same batch: a run resets the week and the count', () => {
    // A ticket-count run on 8 Dec: the next day's check counts from it, so neither trigger fires again.
    expect(due({ now, lastRun: '2026-12-08T06:00:00Z', finished: 0, openPr: null, manual: false })).toEqual({
      due: false,
      why: expect.stringContaining('1 of 7 days and 0 of 10'),
    });
  });

  test('an open Lesson pull request makes it skip, even by hand', () => {
    const r = due({ now, lastRun: '2026-11-01T06:00:00Z', finished: 30, openPr: 180, manual: true });
    expect(r.due).toBe(false);
    expect(r.why).toContain('#180');
    expect(due({ now, lastRun: '2026-12-08T06:00:00Z', finished: 0, openPr: null, manual: true }).due).toBe(true);
  });

  test('a finished ticket is closed as completed, after the last run, with one role: label', () => {
    const issue = (number: number, over: Partial<Closed> = {}): Closed => ({ number, closed_at: '2026-12-05T00:00:00Z', state_reason: 'completed', labels: [{ name: 'role:developer' }], ...over });
    const issues = [
      issue(3),
      issue(1),
      issue(2, { state_reason: 'not_planned' }),
      issue(4, { pull_request: {} }),
      issue(5, { labels: [] }),
      issue(6, { labels: [{ name: 'role:developer' }, { name: 'role:designer' }] }),
      issue(7, { closed_at: '2026-12-01T00:00:00Z' }),
    ];
    expect(finishedSince(issues, '2026-12-02T06:00:00Z')).toEqual([1, 3]);
  });

  test('the last run is found by event, past any number of comment-started runs (#168 review)', async () => {
    const comments: RunInfo[] = Array.from({ length: 200 }, (_, i) => ({ id: 1000 + i, event: 'issue_comment', created_at: '2026-12-08T00:00:00Z' }));
    const all: RunInfo[] = [
      ...comments,
      { id: 1, event: 'schedule', created_at: '2026-12-02T06:00:00Z' },
      { id: 2, event: 'schedule', created_at: '2026-12-03T06:00:00Z' },
      { id: 3, event: 'workflow_dispatch', created_at: '2026-12-04T09:00:00Z' },
      { id: 4, event: 'schedule', created_at: '2026-12-09T06:00:00Z' },
    ];
    const asked: string[] = [];
    const runs = async (event: string) => {
      asked.push(event);
      return all.filter((r) => r.event === event);
    };
    // Run 3 (manual) applied, run 2 only checked, run 4 is this run.
    const last = await findLastRun({ runs, applied: async (id) => id === 1 || id === 3, thisRun: 4 });
    expect(last).toBe('2026-12-04T09:00:00Z');
    expect(asked.sort()).toEqual(['schedule', 'workflow_dispatch']);
    expect(await findLastRun({ runs, applied: async () => false, thisRun: 4 })).toBeNull();
    expect(readFileSync('.github/agents/consolidation-due.ts', 'utf8')).toContain('runs?event=${event}');
  });

  test('the model and the pull request read the same pinned diaries commit', () => {
    expect(yml).toContain('diaries: ${{ steps.due.outputs.diaries }}');
    // The context file, the schema's enums (#323) and the apply job.
    expect(yml.match(/DIARIES: \$\{\{ needs\.decide\.outputs\.diaries \}\}/g)).toHaveLength(3);
    expect(yml).toContain('ENTRIES: ${{ needs.decide.outputs.entries }}');
    expect(readFileSync('.github/agents/consolidation-apply.ts', 'utf8')).not.toContain('origin/diaries');
  });

  test('the batch is what is on diaries and not yet on main', () => {
    expect(newEntries([NEW, OLD, 'site-agents/developer/lessons.md'], [OLD])).toEqual([NEW]);
  });

  test('the workflow: a daily check, a manual run, the drop comment and the approval', () => {
    expect(yml).toContain("cron: '7 6 * * *'");
    expect(yml).toMatch(/workflow_dispatch:/);
    expect(yml).toMatch(/issue_comment:\s*\n\s*types: \[created\]/);
    expect(yml).toMatch(/workflows: \[Diary relay\]/);
    // A run is the Apply job's success; only a due check reaches it.
    expect(yml).toMatch(/name: Apply\n\s*needs: \[decide, work\]\n\s*if: always\(\) && needs.decide.outputs.due == 'true'/);
    expect(yml).toContain("needs.decide.outputs.entries != '0'");
  });
});

test.describe("the model's answer (Q99, Q100, Q101)", () => {
  test('a valid answer passes', () => {
    const r = parseOutput(answer(), ctx);
    expect(r.ok).toBe(true);
  });

  test('every Lesson cites at least one entry from this batch, and only real entries', () => {
    expect(parseOutput(answer({ lessons: [lesson({ entries: [OLD] })] }), ctx)).toMatchObject({ ok: false, problems: [expect.stringContaining('cites no Diary entry from this batch')] });
    expect(parseOutput(answer({ lessons: [lesson({ entries: [NEW, OLD] })] }), ctx).ok).toBe(true);
    expect(parseOutput(answer({ lessons: [lesson({ entries: ['site-agents/developer/diary/made-up.md'] })] }), ctx)).toMatchObject({ ok: false });
  });

  test('a Role needs a folder on main; company means Company Knowledge', () => {
    expect(parseOutput(answer({ lessons: [lesson({ role: 'seo-specialist' })] }), ctx).ok).toBe(false);
    expect(parseOutput(answer({ lessons: [lesson({ role: 'seo-specialist' })] }), { ...ctx, roles: [...ROLES, 'seo-specialist'] }).ok).toBe(true);
    expect(parseOutput(answer({ lessons: [lesson({ role: COMPANY })] }), ctx).ok).toBe(true);
    expect(lessonFile(COMPANY)).toBe('site-agents/company-knowledge.md');
    expect(lessonFile('developer')).toBe('site-agents/developer/lessons.md');
  });

  test('the outcome fits the Lessons, and bad output is refused', () => {
    expect(parseOutput(answer({ outcome: 'nothing' }), ctx).ok).toBe(false);
    expect(parseOutput(answer({ lessons: [] }), ctx).ok).toBe(false);
    expect(parseOutput(answer({ outcome: 'nothing', lessons: [] }), ctx).ok).toBe(true);
    expect(parseOutput('not json', ctx)).toEqual({ ok: false, problems: ['not JSON'] });
    expect(parseOutput(answer({ extra: 1 }), ctx).ok).toBe(false);
    expect(parseOutput(answer({ lessons: [lesson({ title: 'Two\nlines' })] }), ctx).ok).toBe(false);
  });

  test('a contradiction is flagged with its clash, never proposed', () => {
    const flagged = [{ ...lesson(), clash: 'ADR-0008: copy live' }];
    expect(parseOutput(answer({ outcome: 'nothing', lessons: [], flagged }), ctx).ok).toBe(true);
    expect(parseOutput(answer({ outcome: 'nothing', lessons: [], flagged: [lesson()] }), ctx).ok).toBe(false);
  });

  test('the schema has the same fields and caps', () => {
    expect(schema.required).toEqual(['outcome', 'summary', 'lessons', 'flagged']);
    expect(schema.properties.outcome.enum).toEqual(['lessons', 'nothing']);
    expect(schema.properties.flagged.items.required).toContain('clash');
    // consolidation-tools.ts passes it in single quotes, without $comment.
    const { $comment: _, ...passed } = schema;
    expect(JSON.stringify(passed)).not.toContain("'");
  });

  test('the model only reads: no writes, no gh, no web', () => {
    const { allowed, banned } = consolidationTools();
    expect(allowed).toEqual(['Read', 'Glob', 'Grep', 'Bash(grep:*)', 'Bash(git log:*)', 'Bash(git show:*)']);
    for (const t of ['Edit', 'Write', 'WebFetch', 'Bash(gh:*)', 'Bash(git push:*)', 'Bash(git commit:*)']) expect(banned).toContain(t);
    expect(MAX_TURNS).toBe(80);
    expect(yml).toContain('timeout-minutes: 30 # Q99');
    expect(yml).toMatch(/name: Consolidate[\s\S]*?permission-contents: read\n/);
  });
});

test.describe('the Lesson pull request', () => {
  const lessons = numbered([lesson({ role: COMPANY, title: 'Say which rule' }), lesson(), lesson({ role: 'designer', title: 'Hover first', entries: [DESIGN] }), lesson({ title: 'Second', entries: [NEW2] })]);

  test('grouped by Role, Company Knowledge last, numbered L1, L2… in that order', () => {
    expect(lessons.map((l) => `${l.id} ${l.role}`)).toEqual(['L1 designer', 'L2 developer', 'L3 developer', 'L4 company']);
  });

  test('one body: @mentions the Project Manager, each Lesson with its id and Diary entries, flagged ones apart', () => {
    const body = prBody({ batch: '2026-12-09', lessons, flagged: [{ ...lesson({ title: 'Round sizes' }), clash: 'ADR-0008' }], batchEntries: [NEW, NEW2, DESIGN], summary: 'Three entries.', why: '7 days', run: 'https://run' });
    expect(body).toContain('@JagpalSinghKooner');
    expect(batchOf(body)).toBe('2026-12-09');
    expect(body.indexOf('### Designer')).toBeLessThan(body.indexOf('### Developer'));
    expect(body.indexOf('### Developer')).toBeLessThan(body.indexOf('### Company Knowledge (every Role)'));
    expect(body).toContain('#### L4: Say which rule (Company Knowledge)');
    expect(body).toContain(`From: \`${DESIGN}\``);
    expect(body).toContain('### Flagged, not proposed');
    expect(body).toContain('Clashes with: ADR-0008');
    expect(body).toContain('`Drop L2`');
  });

  test('a Lesson in its file cites its entries with links that work on GitHub', () => {
    expect(entryLink('site-agents/developer/lessons.md', NEW)).toBe('[2026-12-02-review-send-back-158-pr161-r1](diary/2026-12-02-review-send-back-158-pr161-r1.md)');
    expect(entryLink('site-agents/company-knowledge.md', NEW)).toBe('[2026-12-02-review-send-back-158-pr161-r1](developer/diary/2026-12-02-review-send-back-158-pr161-r1.md)');
    const block = lessonBlock(lessons[1], '2026-12-09');
    expect(block).toMatch(/^<!-- lesson 2026-12-09 L2 -->\n### Never change an existing test\n/);
    expect(block).toContain('(Consolidation 2026-12-09)');
  });

  test('no @mention or HTML comment from the model reaches a file', () => {
    const block = lessonBlock({ ...lessons[1], text: 'Ask @JagpalSinghKooner <!-- x -->' }, '2026-12-09');
    expect(block).not.toContain('@JagpalSinghKooner');
    expect(block.match(/<!--/g)).toHaveLength(2);
  });

  test("the first Lesson replaces the file's placeholder; Company Knowledge gets its section once", () => {
    const empty = `# Developer Lessons\n\n${PLACEHOLDER}Lessons arrive here through Consolidation (#26).\n`;
    const once = addLessons(empty, ['A']);
    expect(once).not.toContain('No Lessons yet.');
    expect(once.endsWith('\n\nA\n')).toBe(true);
    const ck = addLessons(addLessons('# Company Knowledge\n', ['A'], true), ['B'], true);
    expect(ck.split(COMPANY_HEADING)).toHaveLength(2);
  });

  test('only a pull request chesamel-bot opened from a consolidation branch, with the label, counts', () => {
    const pull = (over: Partial<Pull> = {}): Pull => ({ number: 1, state: 'open', user: { login: 'chesamel-bot[bot]' }, head: { ref: 'consolidation-2026-12-09', sha: 'abc' }, labels: [{ name: LABEL }], body: '', ...over });
    expect(isLessonPr(pull())).toBe(true);
    expect(isLessonPr(pull({ user: { login: 'someone' } }))).toBe(false);
    expect(isLessonPr(pull({ head: { ref: '26-consolidation', sha: 'abc' } }))).toBe(false);
    expect(isLessonPr(pull({ labels: [] }))).toBe(false);
  });
});

test.describe("the Project Manager's answer (Q97)", () => {
  test('a comment line "Drop L2" or "Drop L2, L4" names the Lessons to drop', () => {
    expect(dropsOf('Drop L2')).toEqual(['L2']);
    expect(dropsOf('Thanks.\ndrop l4, L2 and L10.')).toEqual(['L2', 'L4', 'L10']);
    expect(dropsOf('I might drop L2 later')).toEqual([]);
    expect(dropsOf('Looks good')).toEqual([]);
  });

  test("every run sweeps all the Project Manager's Drop comments, so a run replaced in the queue loses none (#168 review)", () => {
    const c = (login: string, body: string) => ({ user: { login }, body });
    expect(pendingDrops([c('JagpalSinghKooner', 'Drop L2'), c('chesamel-bot[bot]', 'Drop L1'), c('someone', 'Drop L3'), c('JagpalSinghKooner', 'Drop L4, L2')])).toEqual(['L2', 'L4']);
    const pr = readFileSync('.github/agents/consolidation-pr.ts', 'utf8');
    // The approval applies late drops first, and stops: their push voids the approval.
    expect(pr.indexOf('await applyDrops(pull)', pr.indexOf('async function approval'))).toBeLessThan(pr.indexOf('onReview(reviews', pr.indexOf('async function approval')));
  });

  test('concurrency is per job, never workflow-wide, so unrelated comments never replace a queued drop', () => {
    expect(yml).not.toMatch(/^concurrency:/m);
    expect(yml).toContain('group: consolidation-answer-');
    expect(yml).toContain('group: consolidation-apply');
  });

  test("model text can't pass for a Lesson heading the drop strikes", () => {
    const [l] = numbered([lesson({ text: '#### L2: fake' })]);
    const body = prBody({ batch: '2026-12-09', lessons: [l], flagged: [], batchEntries: [NEW], summary: '#### L1: also fake', why: 'x', run: 'r' });
    expect(body.match(/^#### L\d+:/gm)).toEqual(['#### L1:']);
  });

  test('a drop removes only that Lesson and strikes it in the body', () => {
    const blocks = numbered([lesson(), lesson({ title: 'Second' })]).map((l) => lessonBlock(l, '2026-12-09'));
    const file = addLessons('# Developer Lessons\n', blocks);
    const r = removeLesson(file, '2026-12-09', 'L1');
    expect(r.found).toBe(true);
    expect(r.text).not.toContain('Never change an existing test');
    expect(r.text).toContain('### Second');
    expect(removeLesson(r.text, '2026-12-09', 'L1').found).toBe(false);
    // An earlier batch's L1 is never touched.
    expect(removeLesson(file, '2026-12-16', 'L1').found).toBe(false);
    expect(bodyAfterDrops('#### L1: A\n#### L2: B', ['L2'])).toBe('#### L1: A\n#### ~~L2: B~~ (dropped)');
  });

  test("an approval of the head turns on auto-merge; one naming drops is refused; an old head's approval does nothing", () => {
    const review = (over: Partial<Review>): Review => ({ id: 1, user: { login: 'JagpalSinghKooner' }, state: 'APPROVED', body: '', commit_id: 'head', submitted_at: '2026-12-09T10:00:00Z', ...over });
    expect(onReview([review({})], 'head').action).toBe('merge');
    expect(onReview([review({ body: 'Drop L3 please' })], 'head').action).toBe('refuse');
    expect(onReview([review({ commit_id: 'old' })], 'head').action).toBe('nothing');
    expect(onReview([review({ user: { login: 'someone' } })], 'head').action).toBe('nothing');
    expect(onReview([review({}), review({ id: 2, state: 'CHANGES_REQUESTED', submitted_at: '2026-12-09T11:00:00Z' })], 'head').action).toBe('nothing');
    expect(approvalNamesDrops('LGTM')).toBe(false);
  });

  test('the answer job wakes only for the Project Manager, on Lesson pull requests', () => {
    expect(yml).toContain("github.event.comment.user.login == 'JagpalSinghKooner' && github.event.sender.login == 'JagpalSinghKooner'");
    expect(yml).toContain("contains(github.event.issue.labels.*.name, 'consolidation')");
    expect(yml).toContain("startsWith(github.event.workflow_run.head_branch, 'consolidation-')");
  });
});

test.describe('a merged Lesson takes effect on the next ticket', () => {
  test("every Role's context loads Company Knowledge and its own lessons.md from main", () => {
    const loaders: Record<string, string> = {
      // #1037: the builders' context is put together in context-rules.ts's builderContext().
      'context-rules.ts': 'site-agents/${p.role}/lessons.md',
      'coordinator-context.ts': 'site-agents/coordinator/lessons.md',
      'designer-context.ts': 'site-agents/designer/lessons.md',
      'review-context.ts': 'site-agents/reviewer/lessons.md',
    };
    for (const [file, lessons] of Object.entries(loaders)) {
      const src = readFileSync(`.github/agents/${file}`, 'utf8');
      expect(src, file).toContain(lessons);
      expect(src, file).toContain('site-agents/company-knowledge.md');
    }
  });
});
