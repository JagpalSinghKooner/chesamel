import { test, expect } from '@playwright/test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import {
  PART_LINES,
  PART_TOKENS,
  READ_CAP_TOKENS,
  contextFiles,
  estimateTokens,
  partPath,
  splitParts,
  writeContext,
} from '../.github/agents/context-parts.ts';
import { HANDOFF_GUIDE, PR_SHAPE_CARD, builderContext, fileSection, parentSection, type BuilderParts, type SubIssue } from '../.github/agents/context-rules.ts';
import { BOT, PROJECT_MANAGER } from '../.github/agents/engine.ts';

// #1037: a Role run's context file was over the Read tool's 25,000-token cap
// (five hiccups, 45,500 to 58,000 tokens), so every run paged it through
// refused reads, the ticket last. Settled by the Project Manager on 8 Dec: the
// ticket comes straight after the job, the handoff guide leaves the builders'
// file for a short card, a file still over the cap is written as numbered
// parts, and this test guards the always-included parts.

const read = (path: string) => readFileSync(path, 'utf8');
const BUILDERS = ['developer', 'content-writer', 'seo-specialist', 'harness-developer'] as const;
const words = (n: number, w = 'word') => Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ');

test.describe('parts', () => {
  test('part 1 is the file itself, part n puts -n before the extension', () => {
    expect(partPath('.site-agent/context.md', 1)).toBe('.site-agent/context.md');
    expect(partPath('.site-agent/context.md', 2)).toBe('.site-agent/context-2.md');
    expect(partPath('.site-agent/review.md', 3)).toBe('.site-agent/review-3.md');
  });

  test('a part stays under the Read cap, with room for the estimate to be wrong', () => {
    // The Read tool counted 52,484 tokens for #1037's 141,546-byte context file:
    // a part the estimate fills stays under the cap even at 2 bytes a token.
    expect(PART_TOKENS).toBeLessThan(READ_CAP_TOKENS);
    expect(estimateTokens('x'.repeat(141_546))).toBeGreaterThan(52_484);
  });

  test('splitting cuts nothing out, and cuts at headings', () => {
    const text = ['# Top', ...Array.from({ length: 12 }, (_, i) => `## Section ${i}\n\n${words(400, `s${i}-`)}`)].join('\n\n');
    const chunks = splitParts(text, 3_000);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('\n')).toBe(text);
    for (const c of chunks) expect(estimateTokens(c)).toBeLessThanOrEqual(3_000);
    for (const c of chunks.slice(1)) expect(c).toMatch(/^## Section \d+/);
  });

  test('a heading inside a fenced block is never a place to cut', () => {
    const fenced = `## Pull request #1's current body\n\n\`\`\`\`\`markdown\n${Array.from({ length: 6 }, (_, i) => `## Inside ${i}\n\n${words(300)}`).join('\n\n')}\n\`\`\`\`\``;
    // Room for the fenced section alone, so a cut at "## Inside" would be the only other way to fit.
    const chunks = splitParts(`## Before\n\n${words(50)}\n\n${fenced}\n\n## After\n\n${words(50)}`, estimateTokens(fenced) + 10);
    expect(chunks.map((c) => c.split('\n')[0])).toEqual(['## Before', "## Pull request #1's current body", '## After']);
  });

  test('an over-long section is cut at line breaks, and an over-long line inside it', () => {
    const text = `## Big\n\n${Array.from({ length: 40 }, () => words(200)).join('\n')}\n${'y'.repeat(30_000)}`;
    const chunks = splitParts(text, 2_000);
    // A cut line gains a line break where it was cut; no character is lost.
    expect(chunks.join('\n').replace(/\n/g, '')).toBe(text.replace(/\n/g, ''));
    expect(chunks.some((c) => c.startsWith('y') && !c.startsWith('y'.repeat(30_000)))).toBe(true);
    for (const c of chunks) expect(estimateTokens(c)).toBeLessThanOrEqual(2_000);
  });

  test('a part holds at most PART_LINES lines, under the Read tool’s 2,000-line default', () => {
    const text = Array.from({ length: 4_000 }, (_, i) => `- line ${i}`).join('\n');
    const files = contextFiles('.site-agent/context.md', text);
    expect(files.length).toBeGreaterThan(1);
    for (const f of files) expect(f.content.split('\n').length).toBeLessThanOrEqual(PART_LINES);
    expect(PART_LINES).toBeLessThan(2_000);
  });

  test('a context that fits is one file with no parts header', () => {
    const files = contextFiles('.site-agent/context.md', '# Context\n\nShort.');
    expect(files).toEqual([{ path: '.site-agent/context.md', content: '# Context\n\nShort.\n' }]);
  });

  test("a context over a part's size is numbered parts, and part 1's first lines name every part in order", () => {
    const text = `# Context\n\n${Array.from({ length: 8 }, (_, i) => `## S${i}\n\n${words(4_000, `p${i}-`)}`).join('\n\n')}`;
    const files = contextFiles('.site-agent/context.md', text);
    expect(files.length).toBeGreaterThan(1);
    expect(files.map((f) => f.path)).toEqual(files.map((_, i) => partPath('.site-agent/context.md', i + 1)));
    const head = files[0].content.split('\n\n')[0];
    expect(head).toContain(`**This context is in ${files.length} parts**`);
    expect(head).toContain('Read every part in full, in this order, before anything else');
    files.forEach((f, i) => expect(head).toContain(`${i + 1}. \`${f.path}\``));
    files.slice(1).forEach((f, i) => expect(f.content.split('\n')[0]).toContain(`**Part ${i + 2} of ${files.length}**`));
    for (const f of files) expect(estimateTokens(f.content)).toBeLessThanOrEqual(PART_TOKENS);
    // Nothing is lost: the parts without their own first lines give the text back.
    expect(files.map((f, i) => f.content.split('\n').slice(i === 0 ? files.length + 2 : 2).join('\n').replace(/\n$/, '')).join('\n')).toBe(text);
  });

  test('writeContext writes the parts and removes the parts an earlier, longer write left', () => {
    mkdirSync('test-results', { recursive: true });
    const dir = mkdtempSync(join('test-results', 'context-parts-'));
    const out = join(dir, 'context.md');
    writeContext(out, `# C\n\n${Array.from({ length: 5 }, (_, i) => `## S${i}\n\n${words(5_000)}`).join('\n\n')}`);
    expect(existsSync(partPath(out, 2))).toBe(true);
    const many = writeContext(out, `# C\n\n${Array.from({ length: 30 }, (_, i) => `## S${i}\n\n${words(5_000)}`).join('\n\n')}`);
    expect(existsSync(partPath(out, 6))).toBe(true);
    expect(many).toContain(partPath(out, 6));
    expect(writeContext(out, '# C\n\nShort.')).toContain('one file');
    expect(read(out)).toBe('# C\n\nShort.\n');
    for (let n = 2; n <= 40; n++) expect(existsSync(partPath(out, n))).toBe(false);
  });

  test('a context of any size is written, in as many parts as it needs: the run never stops for size', () => {
    const files = contextFiles('c.md', 'x'.repeat(30 * PART_TOKENS * 3));
    expect(files.length).toBeGreaterThan(30);
    for (const f of files) expect(estimateTokens(f.content)).toBeLessThanOrEqual(PART_TOKENS);
    expect(files[0].content).toContain(`${files.length}. \`${partPath('c.md', files.length)}\``);
  });
});

// A ticket's parts, filled in by the test that needs them.
function parts(role: string, over: Partial<BuilderParts> = {}): BuilderParts {
  return {
    role,
    ticket: 1037,
    job: 'Build ticket #1037 from the latest `main` and open its pull request.',
    issue: { title: 'Fit the Role context file under the Read cap', labels: [`role:${role}`], author: BOT, body: '## Settled decisions\n\n- One.' },
    comments: [],
    runRules: read(`.github/agents/run-${role}.md`),
    parent: parentSection(1037, null, [], []),
    read,
    ...over,
  };
}

test.describe('a builder’s context file', () => {
  test('keeps the settled order: job, ticket, comments, fix input, body, run rules, role, lessons, Company Knowledge, card, parent', () => {
    const text = builderContext(
      parts('developer', {
        comments: [{ user: { login: PROJECT_MANAGER }, created_at: '2026-12-08T22:24:34Z', body: 'COMMENT-MARK' }],
        review: '## The latest review of abc1234: REVIEW-MARK',
        whyRed: '## Why the check is red\n\nRED-MARK',
        prBody: { pr: '9', how: 'HOW-MARK', body: 'BODY-MARK' },
      }),
    );
    const marks = [
      '## Your job this run',
      '## Ticket #1037: Fit the Role context file under the Read cap',
      '## Settled decisions',
      'COMMENT-MARK',
      'REVIEW-MARK',
      'RED-MARK',
      "## Pull request #9's current body",
      'BODY-MARK',
      '## How this run works (#17)',
      '### site-agents/developer/role.md',
      '### site-agents/developer/lessons.md',
      '### site-agents/company-knowledge.md',
      `### ${PR_SHAPE_CARD}`,
      '## Parent of #1037',
    ];
    const at = marks.map((m) => text.indexOf(m));
    at.forEach((i, n) => expect(i, marks[n]).toBeGreaterThan(-1));
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  for (const role of BUILDERS) {
    test(`the ${role}'s has the card, never the handoff guide, and its run rules say to look the guide up by heading`, () => {
      const text = builderContext(parts(role));
      expect(text).toContain(fileSection(PR_SHAPE_CARD, read(PR_SHAPE_CARD)));
      expect(text).not.toContain(`### ${HANDOFF_GUIDE}`);
      expect(text).not.toContain(read(HANDOFF_GUIDE).trim().split('\n').slice(0, 3).join('\n'));
      const rules = read(`.github/agents/run-${role}.md`);
      expect(rules).toContain("The handoff guide, `docs/agents/handoff.md`, isn't in this file (#1037): when your work touches the engine or needs one of its sections, Grep it for that heading");
      expect(rules).toContain("then the card's four fields (`docs/agents/pr-shape.md`)");
    });
  }

  test('the card carries every section a pull request body needs', () => {
    const card = read(PR_SHAPE_CARD);
    for (const s of ['`## For the Project Manager`', '`Ticket: #<n>`', '`Requester: <first name>`', '`## Follow-ups`', '`## Handoff` last', '**Landed:**', '**Settled during work:**', '**Gotchas:**', '**For the next ticket:**', '"Unverified:"']) {
      expect(card, s).toContain(s);
    }
    expect(card).toContain('- role: <developer|content-writer|seo-specialist|designer|harness-developer> | brief: yes|no | kind: copy-live|decide | what: <a short title> | where: <page or file> | source: <where you found it> | priority: high|medium|low');
  });
});

// Today's always-included reference parts per builder Role, in estimated tokens
// (estimateTokens()): the context file's own lines, the run rules, role.md,
// Company Knowledge and the card, with an empty ticket. Pinned at today's
// value, so adding to any of them fails here: put new reference text in a
// look-up page instead (#1037). lessons.md is left out: Consolidation adds to
// it with the Project Manager's approval, and a part holds what it adds.
// #1040 re-pinned each one sentence higher (31 or 32 tokens): the Project
// Manager settled that the run rules name the type-check command.
// #1122 re-pinned the three that measure live one clause higher (27 or 28
// tokens): the Required-step stop rule says live's bot check is never a stop,
// since the script reads live's saved copy (the detail is in handoff.md's
// "### Measuring live" and the script's own words).
const FIXED_BUDGET: Record<(typeof BUILDERS)[number], number> = {
  developer: 13_484,
  'content-writer': 13_714,
  'seo-specialist': 14_334,
  'harness-developer': 12_306,
};

test.describe('the always-included parts', () => {
  for (const role of BUILDERS) {
    test(`the ${role}'s stay at today's size`, () => {
      const noLessons = (path: string) => (path.endsWith('/lessons.md') ? '' : read(path));
      const fixed = estimateTokens(builderContext(parts(role, { issue: { title: '', labels: [], author: BOT, body: '' }, read: noLessons })));
      expect(fixed, `the ${role}'s always-included parts grew: move the new reference text to a look-up page (#1037)`).toBeLessThanOrEqual(FIXED_BUDGET[role]);
    });

    test(`the ${role}'s context for a ticket the size of #1037's is one file, under the cap`, () => {
      // #1037's own ticket section in its context file: 5,318 bytes.
      const files = contextFiles('.site-agent/context.md', builderContext(parts(role, { issue: { title: 't', labels: [], author: BOT, body: words(700) } })));
      expect(Buffer.byteLength(words(700))).toBeGreaterThanOrEqual(5_318);
      expect(files).toHaveLength(1);
      expect(estimateTokens(files[0].content)).toBeLessThanOrEqual(PART_TOKENS);
    });
  }
});

// The largest recorded: #718's context file, 978 lines and about 58,000
// tokens, most of it parent #70's old handoffs and 54 closed sub-issues
// (docs/agents/hiccups/2026-12-07-718-context-file-over-read-cap.md).
test('the largest recorded ticket is written in parts, each under the cap, the whole ticket and its comments in part 1', () => {
  const children: SubIssue[] = Array.from({ length: 54 }, (_, i) => ({
    number: 100 + i,
    title: `A closed sub-issue with a long enough title to be realistic, number ${i}`,
    state: 'closed',
    user: { login: BOT },
    labels: [{ name: 'role:developer' }],
    body: null,
    closed_at: '2026-12-01T00:00:00Z',
    state_reason: 'completed',
  }));
  const handoffs = Array.from({ length: 30 }, (_, i) => ({ user: { login: BOT }, created_at: `2026-12-0${(i % 9) + 1}T00:00:00Z`, body: `## Handoff from #${100 + i}\n\n${words(450)}` }));
  const parent = { number: 70, title: 'Parent', state: 'open' as const, user: { login: PROJECT_MANAGER }, labels: [], body: words(1_500) };
  for (const role of BUILDERS) {
    const comments = Array.from({ length: 6 }, (_, i) => ({ user: { login: PROJECT_MANAGER }, created_at: `2026-12-08T0${i}:00:00Z`, body: `COMMENT-${i} ${words(150)}` }));
    const text = builderContext(parts(role, { issue: { title: 'Big', labels: [], author: BOT, body: words(900) }, comments, parent: parentSection(1037, parent, handoffs, children) }));
    expect(estimateTokens(text)).toBeGreaterThan(50_000);
    const files = contextFiles('.site-agent/context.md', text);
    expect(files.length).toBeGreaterThan(1);
    for (const f of files) expect(estimateTokens(f.content), f.path).toBeLessThan(READ_CAP_TOKENS);
    expect(files[0].content).toContain('## Ticket #1037: Big');
    expect(files[0].content).toContain('COMMENT-5');
  }
});

test.describe('every context file and prompt', () => {
  const BUILDERS_OF_CONTEXT = [
    'context.ts',
    'coordinator-context.ts',
    'pr-check-context.ts',
    'refresh-context.ts',
    'watch-context.ts',
    'designer-context.ts',
    'review-context.ts',
    'consolidation-context.ts',
  ];
  for (const f of BUILDERS_OF_CONTEXT) {
    test(`${f} writes through writeContext(), so a context over the cap comes in parts`, () => {
      const src = read(`.github/agents/${f}`);
      expect(src).toContain("import { writeContext } from './context-parts.ts';");
      expect(src).toMatch(/writeContext\(out, /);
      expect(src).not.toMatch(/writeFileSync\(out/);
    });
  }

  // Lesson L7: no other spec runs these four, so load each: it gets past its
  // imports to its own check of its inputs, before any call to GitHub.
  for (const [f, refusal] of [
    ['coordinator-context.ts', /TICKET, MODE \(split, check or intake\) and OUT are required/],
    ['designer-context.ts', /TICKET and OUT are required/],
    ['review-context.ts', /PR_NUMBER, SHA and OUT are required/],
    ['pr-check-context.ts', /TICKET \(the pull request\) and OUT are required/],
  ] as const) {
    test(`${f} loads, then refuses to run without its inputs`, () => {
      const env = { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 't' };
      const res = spawnSync(process.execPath, [`.github/agents/${f}`], { encoding: 'utf8', env });
      expect(res.status).not.toBe(0);
      expect(res.stderr).toMatch(refusal);
    });
  }

  test('the Reviewer gets the card to check the shape against', () => {
    expect(read('.github/agents/review-context.ts')).toContain('file(PR_SHAPE_CARD)');
    expect(read('.github/agents/run-reviewer.md')).toContain('(`docs/agents/pr-shape.md`, #1037)');
  });

  // #1074: the Coordinator, Designer and Reviewer get the card in place of the
  // whole handoff guide too, so their always-included parts fit one part.
  for (const [f, rules] of [
    ['coordinator-context.ts', 'run-coordinator.md'],
    ['pr-check-context.ts', 'run-coordinator.md'],
    ['designer-context.ts', 'run-designer.md'],
    ['review-context.ts', 'run-reviewer.md'],
  ] as const) {
    test(`${f} includes the card, never the handoff guide, and its run rules say to look the guide up by heading`, () => {
      const src = read(`.github/agents/${f}`);
      expect(src).toContain("import { PR_SHAPE_CARD } from './context-rules.ts';");
      expect(src).toContain('file(PR_SHAPE_CARD)');
      expect(src).not.toContain(`'${HANDOFF_GUIDE}'`);
      expect(src).not.toContain('HANDOFF_GUIDE');
      expect(read(`.github/agents/${rules}`)).toContain(
        "The handoff guide, `docs/agents/handoff.md`, isn't in this file (#1074): when your work needs one of its sections, Grep it for that heading and read that section only.",
      );
    });

    test(`${f}'s always-included files fit one part, with nothing of the run's own`, () => {
      const src = read(`.github/agents/${f}`);
      const paths = [...src.matchAll(/file\('([^']+)'\)/g)].map((m) => m[1]);
      expect(paths.length).toBeGreaterThan(0);
      const fixed = [read(`.github/agents/${rules}`), ...paths.map((p) => fileSection(p, read(p))), fileSection(PR_SHAPE_CARD, read(PR_SHAPE_CARD))].join('\n\n');
      expect(estimateTokens(fixed), `${f}'s always-included files are over one part`).toBeLessThanOrEqual(PART_TOKENS);
    });
  }

  for (const w of ['role-developer.yml', 'role-content-writer.yml', 'role-seo-specialist.yml', 'role-harness-developer.yml', 'role-designer.yml', 'role-coordinator.yml', 'consolidation.yml', 'review.yml']) {
    test(`${w}'s prompt reads every part in order and never asks for the whole file in one read`, () => {
      const prompt = read(`.github/workflows/${w}`).match(/\n\s+prompt: \|\n\s+(.+)\n/)?.[1] ?? '';
      expect(prompt).toMatch(/^Read \.site-agent\/(context|review)\.md before anything else, and every further part its first lines name, in order \(#1037\), then /);
      expect(prompt).not.toContain('in full');
    });
  }
});
