// The build step that gives every Markdown body a clean outline below its
// page's h1 (src/lib/heading-levels.ts, #58).
import { test, expect } from '@playwright/test';
import { markdownToHtml } from 'satteri';
import { headingLevels, outlineLevels } from '../src/lib/heading-levels';

const levels = (digits: string) => [...digits].map(Number);
const html = (markdown: string) => markdownToHtml(markdown, { hastPlugins: [headingLevels] }).html.trim();

test.describe('the outline rule', () => {
  test('a body h1 becomes h2, and what sits below it follows', () => {
    expect(outlineLevels(levels('122'))).toEqual(levels('233'));
  });

  test('a body that starts deep starts at h2', () => {
    expect(outlineLevels(levels('56'))).toEqual(levels('23'));
  });

  test('gaps close', () => {
    expect(outlineLevels(levels('35'))).toEqual(levels('23'));
    expect(outlineLevels(levels('2443'))).toEqual(levels('2333'));
  });

  test('a body already in order is left alone', () => {
    expect(outlineLevels(levels('2332342'))).toEqual(levels('2332342'));
  });

  test('never deeper than h6', () => {
    expect(outlineLevels(levels('1234566'))).toEqual(levels('2345666'));
  });

  // The bodies where mapping each distinct level to the next free one would
  // still skip: a later heading outranks the first, or a gap sits between
  // levels the body uses elsewhere. Their levels in the Markdown, and after.
  const skipCases = [
    ['ai-in-marketing-beyond-the-hype-and-whats-next', '4444333', '2222222'],
    ['changing-business-cultures-for-learning-and-development', '545554', '223332'],
    ['digital-fluency-is-the-new-competitive-edge', '2333232443', '2333232333'],
    ['digital-skills-for-the-future-of-work', '44344444', '22233333'],
    ['digital-skills-to-nurture-business-growth', '54', '22'],
    ['five-ways-big-data-can-enhance-sustainability-efforts-for-smaller-brands', '44444344', '22222233'],
    ['google-cloud-next-2025-digital-transformation-is-a-non-negotiable', '344443322333', '233332222333'],
    ['growth-with-a-backbone', '323333332333', '223333332333'],
    ['how-to-demonstrate-competence-in-your-esg-reporting', '333444344432', '222333233322'],
    ['how-to-develop-a-strong-workforce-a-step-by-step-guide', '22332433322', '22332333322'],
    ['how-to-tell-stories-with-instagram', '355555444', '233333333'],
    ['marketing-strategy-demand-generation', '54', '22'],
    ['preparing-for-business-growth', '544444', '222222'],
    ['strategic-workforce-planning', '54', '22'],
    ['the-booming-health-wellness-industry-and-improving-your-employer-branding', '54444', '22222'],
    ['case-studies/google-partnership-kickstart-2026-wembley', '323', '223'],
  ];
  for (const [post, from, to] of skipCases) {
    test(`${post}: ${from} becomes ${to}`, () => {
      expect(outlineLevels(levels(from))).toEqual(levels(to));
    });
  }
});

test.describe('the build step', () => {
  test('a moved heading keeps its old look in data-look; an unmoved one gets none', () => {
    expect(html('# Title\n\n## Part')).toBe('<h2 data-look="h1">Title</h2>\n<h3 data-look="h2">Part</h3>');
    expect(html('## Part\n\n### Detail')).toBe('<h2>Part</h2>\n<h3>Detail</h3>');
  });

  test('h5 and h6 only become h2 and h3', () => {
    expect(html('##### Quote\n\n###### Source')).toBe('<h2 data-look="h5">Quote</h2>\n<h3 data-look="h6">Source</h3>');
  });

  test('an empty heading is removed and does not count in the outline', () => {
    expect(html('#\n\n## \n\n### Part')).toBe('<h2 data-look="h3">Part</h2>');
  });

  test('a heading holding only an image is kept', () => {
    expect(html('#### ![Joan Clarke](/joan.jpg)')).toBe('<h2 data-look="h4"><img src="/joan.jpg" alt="Joan Clarke"></h2>');
  });

  test('bold and text are left as they are', () => {
    expect(html('### **SecOps**')).toBe('<h2 data-look="h3"><strong>SecOps</strong></h2>');
  });
});
