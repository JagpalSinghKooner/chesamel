import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  DIARY_BRANCH,
  SKIP_PAGES,
  diaryRole,
  entryPath,
  entryText,
  pmFeedback,
  reviewFeedback,
  routeFindings,
  sentBackFeedback,
  sentBackOf,
  type Entry,
  type FeedbackKind,
} from '../.github/agents/diary-rules';
import { parseVerdict, type Finding, type Schema } from '../.github/agents/review-rules';
import { SEND_BACK } from '../.github/agents/review-fixtures';

// Diaries (#25): Feedback lands in the Diary of the Role that did the work,
// in one entry shape, written by a workflow step, never by an agent.

const yml = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');
const schema = JSON.parse(readFileSync('.github/agents/review-verdict.schema.json', 'utf8')) as Schema;

const finding = (cause: Finding['cause'], problem = 'Wrong padding.'): Finding => ({ severity: 'blocking', file: 'src/a.astro', line: 1, rule: 'ADR-0008', problem, fix: 'Copy live.', cause });
const entry = (kind: FeedbackKind, over: Partial<Entry> = {}): Entry => ({
  role: 'developer',
  kind,
  ticket: 65,
  pr: 130,
  source: 'https://github.com/o/r/pull/130#pullrequestreview-1',
  author: 'chesamel-bot[bot]',
  date: '2026-12-01T12:00:00Z',
  id: 'pr130-r1',
  feedback: 'Fix the padding.',
  ...over,
});

test.describe('who counts', () => {
  test("only a non-empty comment from the Project Manager's own account is their Feedback (decision 15, Q3)", () => {
    expect(pmFeedback('JagpalSinghKooner', '  Too tight on mobile. ')).toBe('Too tight on mobile.');
    expect(pmFeedback('chesamel-bot[bot]', 'Posted by a chat')).toBeNull();
    expect(pmFeedback('someone-else', 'I am the Project Manager')).toBeNull();
    expect(pmFeedback('jagpalsinghkooner', 'case matters')).toBeNull();
    expect(pmFeedback('JagpalSinghKooner', '   ')).toBeNull(); // a bare approval
    expect(pmFeedback(undefined, 'x')).toBeNull();
  });

  test('a Coordinator send-back is a chesamel-bot ticket with exactly one "Sent back: #<n>" line (Q2)', () => {
    expect(sentBackOf('chesamel-bot[bot]', 'The header is wrong.\n\nSent back: #66\n')).toBe(66);
    expect(sentBackOf('chesamel-bot[bot]', 'Sent back: #66\r\nSent back: #67')).toBeNull();
    expect(sentBackOf('chesamel-bot[bot]', 'Text. Sent back: #66 and more')).toBeNull();
    expect(sentBackOf('chesamel-bot[bot]', 'Sent back: #0')).toBeNull();
    expect(sentBackOf('JagpalSinghKooner', 'Sent back: #66')).toBeNull();
    expect(sentBackOf('someone-else', 'Sent back: #66')).toBeNull();
  });

  test("a Coordinator send-back's Feedback is the text after its Sent back line, without the Requester's quote", () => {
    const body = ['## Parent', '', '#200, a Change Request.', '', "The Requester's original words:", '', '> Make the header blue', '> Sent back: #9', '', 'Sent back: #66', '', '## What to build', '', 'The header is grey; ask @someone.'].join('\n');
    expect(sentBackOf('chesamel-bot[bot]', body)).toBe(66);
    const text = sentBackFeedback(body);
    expect(text.startsWith('## What to build')).toBe(true);
    expect(text).not.toContain('Make the header blue');
    expect(text).not.toMatch(/@[A-Za-z]/);
  });

  test("an entry goes to the ticket's one role: label, and nowhere when there isn't exactly one", () => {
    expect(diaryRole(['ready-for-agent', 'role:developer'])).toBe('developer');
    expect(diaryRole(['role:developer', 'role:designer'])).toBeNull();
    expect(diaryRole(['change-request'])).toBeNull();
    expect(diaryRole(['role:../reviewer'])).toBeNull();
  });
});

test.describe('the entry', () => {
  test('one file per entry under site-agents/<role>/diary/, named so a re-run finds it (decision 28)', () => {
    expect(DIARY_BRANCH).toBe('diaries');
    expect(entryPath(entry('review-send-back'))).toBe('site-agents/developer/diary/2026-12-01-review-send-back-65-pr130-r1.md');
    expect(entryPath(entry('pm-comment', { id: 'c123' }))).toBe('site-agents/developer/diary/2026-12-01-pm-comment-65-c123.md');
    expect(() => entryPath(entry('pm-comment', { id: '../x' }))).toThrow();
    expect(() => entryPath(entry('pm-comment', { role: '../reviewer' }))).toThrow();
  });

  test('every kind has the same shape, linking the ticket and the pull request', () => {
    const keys = (text: string) => text.split('---')[1].trim().split('\n').map((l) => l.split(':')[0]);
    const kinds: FeedbackKind[] = ['review-send-back', 'pm-comment', 'coordinator-send-back'];
    const texts = kinds.map((k) => entryText(entry(k), 'https://github.com', 'o/r'));
    for (const text of texts) {
      expect(keys(text)).toEqual(['role', 'kind', 'ticket', 'pullRequest', 'source', 'author', 'date']);
      expect(text).toContain('- Ticket: https://github.com/o/r/issues/65');
      expect(text).toContain('- Pull request: https://github.com/o/r/pull/130');
      expect(text).toContain('- Source: ');
    }
    expect(entryText(entry('pm-comment', { pr: null }), 'https://github.com', 'o/r')).toContain('pullRequest: null');
    expect(entryText(entry('pm-comment', { feedback: 'x'.repeat(30_000) }), 'https://github.com', 'o/r').length).toBeLessThan(21_000);
  });

  test('model text is quietened: no @mentions or HTML comments', () => {
    const route = routeFindings({ findings: [finding('work', 'ping @someone <!-- marker -->')], workRole: 'developer', workTicket: 65, blockers: [] })[0];
    const text = reviewFeedback({ summary: 'Hi @JagpalSinghKooner', route, pr: 130, workTicket: 65 });
    expect(text).not.toMatch(/@[A-Za-z]/);
    expect(text).not.toContain('<!--');
  });
});

test.describe('which Diary a Reviewer send-back lands in (Q1, decision 34)', () => {
  const designer = { number: 101, labels: ['role:designer'] };
  const writer = { number: 102, labels: ['role:content-writer'] };

  test('with no Designer ticket blocking the work, every finding stays with the Role that did it', () => {
    const routes = routeFindings({ findings: [finding('work'), finding('design-brief')], workRole: 'developer', workTicket: 65, blockers: [writer] });
    expect(routes).toEqual([{ role: 'developer', ticket: 65, findings: [finding('work'), finding('design-brief')], briefs: [] }]);
  });

  test("a finding caused by a wrong Design Brief goes to the Designer's Diary, the rest to the Developer's", () => {
    const routes = routeFindings({ findings: [finding('work', 'a'), finding('design-brief', 'b')], workRole: 'developer', workTicket: 65, blockers: [writer, designer] });
    expect(routes.map((r) => [r.role, r.ticket, r.findings.map((f) => f.problem)])).toEqual([
      ['developer', 65, ['a']],
      ['designer', 101, ['b']],
    ]);
    const text = reviewFeedback({ summary: 's', route: routes[1], pr: 130, workTicket: 65 });
    expect(text).toContain('Design Brief from #101');
  });

  test("a send-back caused only by the Brief writes nothing in the Developer's Diary", () => {
    const routes = routeFindings({ findings: [finding('design-brief')], workRole: 'developer', workTicket: 65, blockers: [designer] });
    expect(routes.map((r) => r.role)).toEqual(['designer']);
  });

  test('a send-back with no findings is still recorded, for the Role that did the work', () => {
    expect(routeFindings({ findings: [], workRole: 'developer', workTicket: 65, blockers: [designer] }).map((r) => r.role)).toEqual(['developer']);
  });

  test('the verdict schema requires a cause on every finding', () => {
    expect(parseVerdict(JSON.stringify({ ...SEND_BACK, findings: [finding('design-brief')] }), schema).ok).toBe(true);
    const { cause: _, ...noCause } = finding('work');
    expect(parseVerdict(JSON.stringify({ ...SEND_BACK, findings: [noCause] }), schema).ok).toBe(false);
  });
});

test.describe('the workflows', () => {
  test('diary.yml runs main’s copy, holds the secret only in the agents environment, and runs no pull request code', () => {
    const text = yml('diary.yml');
    expect(text).toMatch(/^on:\n {2}issue_comment:\n {4}types: \[created\]\n {2}issues:\n {4}types: \[opened\]\n {2}workflow_run:\n {4}workflows: \[Diary relay\]\n {4}types: \[completed\]\n\n/m);
    expect(text).not.toMatch(/^\s+pull_request(_target|_review|_review_comment)?:/m);
    expect(text).toMatch(/^permissions: \{\}$/m);
    expect(text.match(/environment: agents/g)).toHaveLength(1);
    expect(text).toMatch(/ref: main\n\s+persist-credentials: false\n\s+sparse-checkout: \.github\/agents/);
    expect(text).not.toMatch(/head\.(sha|ref)|head_sha|head_branch|npm (ci|install)|checks: write|permission-checks/);
    expect(text).not.toMatch(/^concurrency:/m);
    // Only the Project Manager's own comments, and only chesamel-bot's send-back tickets.
    expect(text).toContain("github.event.comment.user.login == 'JagpalSinghKooner' && github.event.sender.login == 'JagpalSinghKooner'");
    expect(text).toContain("github.event.issue.user.login == 'chesamel-bot[bot]'");
  });

  test('the relay holds no secret, checks nothing out and only runs for the Project Manager', () => {
    const text = yml('diary-relay.yml');
    expect(text).not.toMatch(/secrets\.|environment:|actions\/checkout|GITHUB_TOKEN|\$\{\{ github\.event\.(review|comment)/);
    expect(text.match(/permissions: \{\}/g)).toHaveLength(2);
    expect(text).toContain("if: github.event.sender.login == 'JagpalSinghKooner'");
  });

  test("the verdict job's bot token can write the Diary; the review job's still can't write anything", () => {
    const text = yml('review.yml');
    const verdict = text.slice(text.indexOf('\n  verdict:\n'));
    const review = text.slice(text.indexOf('\n  review:\n'), text.indexOf('\n  verdict:\n'));
    expect(verdict).toContain('permission-contents: write');
    expect(review).not.toMatch(/permission-[a-z-]+: write/);
  });

  test('diary commits skip the Cloudflare Pages build, and the send-back entry is written last', () => {
    expect(SKIP_PAGES).toBe('[CF-Pages-Skip]');
    expect(readFileSync('.github/agents/diary.ts', 'utf8')).toContain('${SKIP_PAGES}');
    const verdict = readFileSync('.github/agents/verdict.ts', 'utf8');
    const main = verdict.slice(verdict.indexOf('async function main'), verdict.indexOf('async function diary'));
    expect(main.lastIndexOf('await dispatch(')).toBeLessThan(main.indexOf('await diary('));
  });
});
