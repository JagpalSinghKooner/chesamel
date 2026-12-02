import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { handoffSection, isUnverified, parseVerdict, unsourcedHandoffLines, unsourcedSection, type Schema } from '../.github/agents/review-rules';
import { HANDOFF_BODY, HANDOFF_FLAGGED, UNSOURCED_CLAIM_SEND_BACK } from '../.github/agents/review-fixtures';

// Evidence for facts (#174, ADR-0010 decision 5): every claim about live,
// production or how the system works names what it checked or starts with
// "Unverified:". The Reviewer gets the handoff lines with no source marker and
// sends back the ones that are claims (answered on #174: flag, then the model).

const schema = JSON.parse(readFileSync('.github/agents/review-verdict.schema.json', 'utf8')) as Schema;
const read = (path: string) => readFileSync(path, 'utf8');

test.describe('the handoff check', () => {
  test('finds the `## Handoff` section, to the next heading outside a code block', () => {
    expect(handoffSection('## Body\n\nx')).toBeNull();
    expect(handoffSection('## Handoff\n\na\n```\n## not a heading\n```\nb\n## Next\n\nc')).toBe('\na\n```\n## not a heading\n```\nb');
  });

  test('flags the unsourced claim and nothing sourced, unverified, empty or in a code block', () => {
    expect(unsourcedHandoffLines(HANDOFF_BODY)).toEqual(HANDOFF_FLAGGED);
  });

  test('a link, a #number, an inline command and a markdown link each count as a source', () => {
    const body = (line: string) => `## Handoff\n\n${line}\n`;
    for (const line of ['Live shows it (https://chesamel.com/x/).', 'Decided on #92.', 'Live shows it (`measure.mjs /x/`).', 'See [the run](runs/1).']) {
      expect(unsourcedHandoffLines(body(line)), line).toEqual([]);
    }
    expect(unsourcedHandoffLines(body('Live shows it.'))).toEqual(['Live shows it.']);
    expect(unsourcedHandoffLines(body('C&#35;1 is not an issue.'))).toEqual(['C&#35;1 is not an issue.']);
  });

  test('"Unverified:" counts at the start or after a field label, bold or not', () => {
    for (const line of ['Unverified: x', '- **Unverified:** x', '**Gotchas:** Unverified: x', '> Gotchas: **Unverified:** x']) expect(isUnverified(line), line).toBe(true);
    for (const line of ['x is unverified: maybe', 'Gotchas: x']) expect(isUnverified(line), line).toBe(false);
  });

  test('a body with no handoff, or a fully sourced one, says so in the prompt', () => {
    expect(unsourcedSection('Ticket: #1')).toContain('no `## Handoff` section');
    expect(unsourcedSection('## Handoff\n\n**Landed:** #2.\n**Gotchas:** None.')).toContain('Every line');
    const listed = unsourcedSection(HANDOFF_BODY);
    expect(listed).toContain('found 2 lines');
    expect(listed).toContain("- Live loads the Founders' bios only on a click.");
  });

  test('the prompt lists them for agent pull requests only', () => {
    const context = read('.github/agents/review-context.ts');
    expect(context).toContain("...(agentPr ? [unsourcedSection(pr.body)] : [])");
  });

  test('the Reviewer sends back the unsourced claim (the fixture verdict)', () => {
    expect(parseVerdict(JSON.stringify(UNSOURCED_CLAIM_SEND_BACK), schema)).toMatchObject({ ok: true, outcome: 'send-back' });
  });
});

test.describe('the rule is written down', () => {
  const RULE_FILES = [
    'docs/agents/handoff.md',
    'site-agents/company-knowledge.md',
    '.github/agents/run-developer.md',
    '.github/agents/run-content-writer.md',
    '.github/agents/run-seo-specialist.md',
    '.github/agents/run-designer.md',
    '.github/agents/run-coordinator.md',
    '.github/agents/run-reviewer.md',
  ];
  for (const file of RULE_FILES) {
    test(`${file} has the rule and says how to treat "Unverified:"`, () => {
      const text = read(file);
      expect(text).toContain('ADR-0010 decision 5');
      expect(text).toContain('"Unverified:"');
      expect(text).toMatch(/never settled|not a fact/);
    });
  }

  test('the Reviewer makes an unsourced claim a blocking finding', () => {
    const text = read('.github/agents/run-reviewer.md');
    expect(text).toContain('Handoff lines with no source');
    expect(text).toContain('`blocking` finding (rule `ADR-0010 decision 5`)');
  });
});
