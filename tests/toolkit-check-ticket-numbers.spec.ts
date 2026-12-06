import { test, expect } from '@playwright/test';
import { commentSpans, findViolations } from '../scripts/check-toolkit';

// #420: the hex rule let a ticket number in a comment fail the toolkit check.
// Inside a // or /* */ comment, #<digits> is let through; every real hex
// colour, all-digit ones included, still fails everywhere else.

const rules = (path: string, text: string) => findViolations(path, text).map((v) => `${v.line}:${v.rule}`);

test('a ticket number in a // comment passes', () => {
  expect(rules('src/components/atoms/Chip.astro', "// width; as live's (#340): medium (500),")).toEqual([]);
  expect(rules('src/lib/x.ts', 'const a = 1; // see #2740 and #231')).toEqual([]);
});

test('a ticket number in a /* */ comment passes, on one line or across lines', () => {
  expect(rules('src/styles/global.css', '.a { gap: 1rem; /* as live (#274) */ }')).toEqual([]);
  expect(rules('src/components/atoms/Chip.astro', '{/* live\'s size (#342) */}')).toEqual([]);
  expect(rules('src/layouts/Base.astro', '<style>\n  /* Copied from live\n   * in #231 and #340.\n   */\n  .a { display: block; }\n</style>')).toEqual([]);
});

test('an all-digit hex colour outside a comment still fails', () => {
  expect(rules('src/layouts/Base.astro', '<p style="color: #333">x</p>')).toEqual(['1:hex']);
  expect(rules('src/styles/global.css', '.a { color: #333; } /* #340 */')).toEqual(['1:hex']);
  expect(rules('src/lib/x.ts', "const c = '#1234'; // #420")).toEqual(['1:hex']);
  // After a block comment closes, the line is code again.
  expect(rules('src/styles/global.css', '/* note\n   #340 */ .a { color: #333; }')).toEqual(['2:hex']);
});

test('a hex colour with letters fails even in a comment', () => {
  expect(rules('src/lib/x.ts', '// was #fff before')).toEqual(['1:hex']);
  expect(rules('src/styles/global.css', '/* live uses #7342FF */')).toEqual(['1:hex']);
});

test('Markdown is prose: a /* opens no comment and #333 still fails', () => {
  expect(rules('src/content/blog/post.md', 'Some text /* here\n\ncolour #333')).toEqual(['3:hex']);
});

test('a URL is not a // comment', () => {
  expect(rules('src/layouts/Base.astro', '<a href="https://example.com">x</a> <p style="color: #333">y</p>')).toEqual(['1:hex']);
});

test('commentSpans finds each comment and carries an open /* to the next line', () => {
  expect(commentSpans('a /* b */ c // d')).toEqual({ spans: [[2, 9], [12, 16]], open: false });
  expect(commentSpans('a /* b')).toEqual({ spans: [[2, 6]], open: true });
  expect(commentSpans('still */ code', true)).toEqual({ spans: [[0, 8]], open: false });
  expect(commentSpans('https://x.com')).toEqual({ spans: [], open: false });
});
