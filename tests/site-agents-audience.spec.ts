import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { BOT, PROJECT_MANAGER } from '../.github/agents/engine';
import { TOP_LINE, decideAudience, hasRequester, hasTopLine, plainWordsProblems, questionHead, readAudience, relabelStopComment, stopComment } from '../.github/agents/audience';
import { parseOutput as designerOutput } from '../.github/agents/designer-rules';
import { parseOutput as coordinatorOutput } from '../.github/agents/coordinator-rules';

// #176: every Role's question names its audience, the Requester or the
// Project Manager (ADR-0010 decision 10). A Requester question that isn't in
// plain words, or on a ticket with no Change Request, goes to the Project
// Manager, and the comment opens with a bold top line naming the audience.

const src = (f: string) => readFileSync(f, 'utf8');
const schema = (f: string) => JSON.parse(src(`.github/agents/${f}`));
const designerAsk = (o: object) => JSON.stringify({ action: 'ask', summary: 'Which hero picture?', brief: '', screenshots: [], ...o });
const coordinatorAsk = (o: object) => JSON.stringify({ action: 'ask', summary: 'Which page?', tickets: [], ...o });
const problemsOf = (r: { ok: true } | { ok: false; problems: string[] }) => (r.ok ? [] : r.problems);

test('schemas: the Designer and the Coordinator answers carry an optional audience, requester or project-manager', () => {
  for (const f of ['designer-output.schema.json', 'coordinator-output.schema.json']) {
    const s = schema(f);
    expect(s.properties.audience, f).toMatchObject({ type: 'string', enum: ['requester', 'project-manager'] });
    expect(s.required, f).not.toContain('audience');
    const { $comment: _, ...rest } = s;
    expect(JSON.stringify(rest), `${f} goes in claude_args in single quotes`).not.toContain("'");
  }
});

test('Designer parseOutput: an ask takes an audience, a brief takes none, and only the two values pass', () => {
  expect(designerOutput(designerAsk({ audience: 'requester' }))).toMatchObject({ ok: true, output: { audience: 'requester' } });
  expect(designerOutput(designerAsk({ audience: 'project-manager' }))).toMatchObject({ ok: true, output: { audience: 'project-manager' } });
  expect(designerOutput(designerAsk({}))).toMatchObject({ ok: true }); // left out: the Project Manager
  expect(problemsOf(designerOutput(designerAsk({ audience: 'client' })))).toEqual([expect.stringMatching(/audience "client" isn't requester or project-manager/)]);
  const brief = JSON.stringify({
    action: 'brief',
    summary: 'The hero.',
    brief: '### Live measurements\n\nx\n\n### Tokens\n\nx\n\n### Components\n\nx\n\n### Interactions\n\nNone',
    screenshots: [{ file: 'home_1440_0.png', caption: 'Home' }],
    audience: 'requester',
  });
  expect(problemsOf(designerOutput(brief))).toEqual(['only ask takes an audience']);
});

test('Coordinator parseOutput: an ask takes an audience, a split takes none, and only the two values pass', () => {
  expect(coordinatorOutput(coordinatorAsk({ audience: 'requester' }), 'split', [])).toMatchObject({ ok: true, output: { audience: 'requester' } });
  expect(coordinatorOutput(coordinatorAsk({}), 'split', [])).toMatchObject({ ok: true });
  expect(problemsOf(coordinatorOutput(coordinatorAsk({ audience: 'Requester' }), 'split', []))).toEqual([expect.stringMatching(/isn't requester or project-manager/)]);
  const body = '## What to build\n\nx\n\n## Settled decisions\n\nx\n\n## Acceptance criteria\n\nx';
  const split = JSON.stringify({ action: 'split', summary: 'One ticket.', tickets: [{ key: 'copy', role: 'content-writer', title: 'Copy', body, blockedBy: [], sentBack: 0 }], audience: 'project-manager' });
  expect(problemsOf(coordinatorOutput(split, 'split', []))).toEqual(['only ask takes an audience']);
});

test('the plain-words check: a Requester question with backticks or a file path fails', () => {
  expect(plainWordsProblems('Should the button say `Contact us`?')).toContain('it has backticks');
  for (const q of ['Change src/pages/about.astro?', 'Is the hero in Hero.astro right?', 'Edit global.css?', 'Look at ./public/x?', 'Is it in .github/agents?', 'Is it in components/organisms/ still?']) {
    expect(plainWordsProblems(q), q).toContain('it names a file path');
  }
});

test('the plain-words check: label names, ADR, PR, pull request, # and a number, and two questions fail', () => {
  expect(plainWordsProblems('Should I add needs-human here?')).toEqual(['it names the label needs-human']);
  expect(plainWordsProblems('Is this role:developer work?')).toEqual(['it names the label role:developer']);
  expect(plainWordsProblems('Does ADR-0008 allow it?')).toEqual(['it says "ADR"']);
  expect(plainWordsProblems('Should the PR wait?')).toEqual(['it says "PR"']);
  expect(plainWordsProblems('Should the pull request wait?')).toEqual(['it says "pull request"']);
  expect(plainWordsProblems('Is this like #65?')).toEqual(['it has a # and a number']);
  expect(plainWordsProblems('Which picture? And which page?')).toEqual(['it asks more than one question']);
});

test('the plain-words check: a plain question with choices, a web address and a page address passes', () => {
  expect(plainWordsProblems('Which picture should lead the page: the team photo or the office photo? I recommend the team photo.')).toEqual([]);
  expect(plainWordsProblems('Should this go on https://chesamel.com/our-team/?utm=x or on /about/? It is your call.')).toEqual([]);
  expect(plainWordsProblems('Should this go on https://chesamel.com/our-team/?utm=x or on the About page?')).toEqual([]);
  expect(plainWordsProblems('For the button, "Get in touch" or "Contact us"? I suggest "Get in touch", e.g. as on the home page and/or the footer.')).toEqual([]);
});

test('only a ticket under a Change Request (or the request itself) has a Requester', () => {
  expect(hasRequester(['role:content-writer'], ['change-request'])).toBe(true);
  expect(hasRequester(['change-request'], null)).toBe(true);
  expect(hasRequester(['role:developer'], ['role:developer'])).toBe(false);
  expect(hasRequester(['role:developer'], null)).toBe(false);
});

test('the audience: a failing or Requester-less Requester question is relabelled, never rejected; unsure is the Project Manager', () => {
  const plain = 'Which picture should lead the page: the team photo or the office photo?';
  expect(decideAudience('requester', plain, true)).toEqual({ audience: 'requester', why: null });
  expect(decideAudience('project-manager', plain, true)).toEqual({ audience: 'project-manager', why: null });
  expect(decideAudience(null, plain, true)).toEqual({ audience: 'project-manager', why: 'it named no audience' });
  expect(decideAudience(undefined, plain, true).audience).toBe('project-manager');
  expect(decideAudience('requester', plain, false)).toMatchObject({ audience: 'project-manager', why: expect.stringContaining('Change Request') });
  expect(decideAudience('requester', 'Use the photo in public/images/team.jpg?', true)).toMatchObject({ audience: 'project-manager', why: expect.stringContaining('file path') });
  expect(decideAudience('requester', 'Should the button say `Contact us`?', true)).toMatchObject({ audience: 'project-manager', why: expect.stringContaining('backticks') });
});

test('the top line: bold, naming the Requester (the Project Manager answers until Slack) or the Project Manager', () => {
  expect(TOP_LINE.requester).toBe('**Question for the Requester (until Slack, the Project Manager answers)**');
  expect(TOP_LINE['project-manager']).toBe('**Question for the Project Manager**');
  expect(questionHead({ audience: 'requester', why: null })).toBe(TOP_LINE.requester);
  expect(questionHead({ audience: 'project-manager', why: 'it has backticks' }).split('\n')[0]).toBe(TOP_LINE['project-manager']);
});

test("a PR Role's stop comment: its Audience line is read, then rewritten into the top line", () => {
  expect(readAudience('Audience: Requester\n\nWhich photo?')).toEqual({ asked: 'requester', question: 'Which photo?' });
  expect(readAudience('**Audience: Project Manager**\nWhich rule?')).toEqual({ asked: 'project-manager', question: 'Which rule?' });
  expect(readAudience('audience: project manager.\nWhich rule?').asked).toBe('project-manager');
  expect(readAudience('Which photo?')).toEqual({ asked: null, question: 'Which photo?' });

  const plain = `Audience: Requester\n\n@${PROJECT_MANAGER}, which photo should lead the page: the team photo or the office photo? I recommend the team photo.`;
  const sent = relabelStopComment(plain, true);
  expect(sent.changed).toBe(true);
  expect(sent.body).toBe(`${TOP_LINE.requester}\n\n@${PROJECT_MANAGER}, which photo should lead the page: the team photo or the office photo? I recommend the team photo.`);
});

test('a Requester stop comment with a file path or backticks is sent as a Project Manager question', () => {
  for (const q of ['which photo, the one in `public/images/team.jpg`?', 'should src/pages/index.astro keep the old hero?']) {
    const out = relabelStopComment(`Audience: Requester\n\n@${PROJECT_MANAGER}, ${q}`, true);
    expect(out.decision?.audience, q).toBe('project-manager');
    const [top, , note] = out.body.split('\n');
    expect(top).toBe(TOP_LINE['project-manager']);
    expect(note).toMatch(/^_Sent to the Project Manager: it isn't in plain words for the Requester: .*\(#176\)\._$/);
  }
  // No Change Request above the ticket: no Requester to ask.
  expect(relabelStopComment('Audience: Requester\n\nWhich photo?', false).body.split('\n')[0]).toBe(TOP_LINE['project-manager']);
  // No Audience line at all: the Project Manager, and the whole comment kept.
  const none = relabelStopComment(`@${PROJECT_MANAGER}, which approach?`, true);
  expect(none.body).toBe(`${TOP_LINE['project-manager']}\n\n_Sent to the Project Manager: it named no audience (#176)._\n\n@${PROJECT_MANAGER}, which approach?`);
});

test('a re-run of the Report job changes nothing, and a Role writing the top line itself is still checked', () => {
  const relabelled = relabelStopComment('Audience: Requester\n\nWhich `file`?', true).body;
  expect(hasTopLine(relabelled)).toBe(true);
  expect(relabelStopComment(relabelled, true)).toEqual({ body: relabelled, decision: null, changed: false });
  const passed = relabelStopComment('Audience: Requester\n\nWhich photo, the team or the office?', true).body;
  expect(relabelStopComment(passed, true)).toMatchObject({ body: passed, changed: false });
  const forged = `${TOP_LINE.requester}\n\nShould src/pages/index.astro change?`;
  const out = relabelStopComment(forged, true);
  expect(out.changed).toBe(true);
  expect(out.body.split('\n')[0]).toBe(TOP_LINE['project-manager']);
  expect(out.body).toContain('Should src/pages/index.astro change?');
  expect(out.body).not.toContain(TOP_LINE.requester);
});

test("the stop comment is chesamel-bot's newest comment from around the needs-info label on", () => {
  const c = (id: number, login: string, at: string) => ({ id, user: { login }, created_at: at, body: `${id}` });
  const comments = [c(1, BOT, '2026-12-02T10:00:00Z'), c(2, BOT, '2026-12-02T12:00:30Z'), c(3, PROJECT_MANAGER, '2026-12-02T12:01:00Z'), c(4, 'someone', '2026-12-02T12:02:00Z')];
  expect(stopComment(comments, '2026-12-02T12:00:00Z', BOT)?.id).toBe(2);
  // Commented a moment before labelling still counts; an old handoff doesn't.
  expect(stopComment([c(5, BOT, '2026-12-02T11:58:00Z')], '2026-12-02T12:00:00Z', BOT)?.id).toBe(5);
  expect(stopComment([c(1, BOT, '2026-12-02T10:00:00Z')], '2026-12-02T12:00:00Z', BOT)).toBeNull();
  expect(stopComment(comments, null, BOT)).toBeNull();
});

test('every Role is told to name its audience, in every mode (run rules)', () => {
  for (const f of ['run-developer.md', 'run-content-writer.md', 'run-seo-specialist.md']) {
    const text = src(`.github/agents/${f}`);
    expect(text, f).toContain('**Every question names its audience** (#176, ADR-0010 decision 10). In every mode');
    expect(text, f).toContain('`Audience: Requester` or `Audience: Project Manager`');
  }
  for (const f of ['run-designer.md', 'run-coordinator.md']) {
    const text = src(`.github/agents/${f}`);
    expect(text, f).toContain('**Every question names its audience** (#176, ADR-0010 decision 10).');
    expect(text, f).toContain('`"audience": "requester"` or `"audience": "project-manager"`');
  }
});

test('the Report job and both apply jobs open every question comment with its audience', () => {
  const report = src('.github/agents/report.ts');
  expect(report).toMatch(/if \(labels\(issue\)\.includes\(NEEDS_INFO\)\) await labelStopQuestion\(ticket\);\s*return freeSlot/);
  const designer = src('.github/agents/designer-apply.ts');
  expect(designer).toContain('await askHead(ticket, audience, summary.trim())');
  expect(designer).toContain('await comment(ticket, `${head}\\n\\n@${PROJECT_MANAGER}, a question before the Design Brief:');
  const coordinator = src('.github/agents/coordinator-apply.ts');
  expect(coordinator).toContain('await askHead(ticket, audience, summary.trim())');
  // The marker is an HTML comment, so the top line is the first line shown.
  expect(coordinator).toContain('await comment(ticket, `${MARK.ask}\\n${head}\\n\\n@${PROJECT_MANAGER}, a question before this request is split:');
});
