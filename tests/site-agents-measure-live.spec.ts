import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { contentWriterTools, developerTools } from '../.github/agents/engine';
import { coordinatorTools } from '../.github/agents/coordinator-rules';
import { reviewerTools } from '../.github/agents/review-rules';
import { allowedBase, parse as cli } from '../scripts/measure-live/args.mjs';
import { extractText } from '../scripts/measure-live/text-extract.mjs';

// #153: the measure-live commands each Role's run rules print must match one
// of its allow rules, read the way Claude Code reads them
// (code.claude.com/docs/en/permissions): `:*` at the end is the same as ` *`,
// `*` matches any text, and nothing matches past an unknown VAR=… in front.

const matches = (rule: string, command: string) => {
  const inner = rule.match(/^Bash\((.*)\)$/)?.[1];
  if (inner === undefined) return false;
  const pattern = inner.endsWith(':*') ? `${inner.slice(0, -2)} *` : inner;
  const re = new RegExp(`^${pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  // `ls *` also matches a bare `ls`.
  return re.test(command) || (pattern.endsWith(' *') && command === pattern.slice(0, -2));
};
const allowed = (rules: string[], command: string) => rules.some((r) => matches(r, command));

test('the matcher reads rules as the docs say', () => {
  expect(matches('Bash(ls:*)', 'ls -la')).toBe(true);
  expect(matches('Bash(ls:*)', 'lsof')).toBe(false);
  // The #137 and #120 refusals, reproduced.
  expect(matches('Bash(node scripts/measure-live/:*)', 'node scripts/measure-live/shots.mjs /who-we-are/')).toBe(false);
  expect(matches('Bash(node scripts/measure-live/shots.mjs:*)', 'node scripts/measure-live/shots.mjs /who-we-are/')).toBe(true);
});

for (const [role, tools] of [
  ['Developer', developerTools(1)],
  ['Content Writer', contentWriterTools(1)],
] as const) {
  test(`${role}: every measure-live command its run rules print is allowed`, () => {
    for (const command of [
      'node scripts/measure-live/shots.mjs /who-we-are/',
      'node scripts/measure-live/shots.mjs --ours /who-we-are/ /culture/',
      'node scripts/measure-live/measure.mjs /what-we-do/',
      'node scripts/measure-live/measure.mjs --ours /',
      'node scripts/measure-live/colours.mjs /',
      'node scripts/measure-live/motion.mjs /what-we-do/',
      'node scripts/measure-live/text.mjs /our-team/',
      'node scripts/measure-live/text.mjs --ours /our-team/',
      'python3 scripts/measure-live/compare.py who-we-are_1440 ours',
      'npm run serve -- 4322',
    ]) {
      expect(allowed(tools.allowed, command), command).toBe(true);
    }
    // Only the named scripts: no folder-wide rule a `../` path could slip through.
    expect(allowed(tools.allowed, 'node scripts/measure-live/../../evil.mjs')).toBe(false);
    expect(tools.allowed.some((a) => a.includes('BASE='))).toBe(false);
  });
}

test('Reviewer and Coordinator: the Preview command they print is allowed', () => {
  const preview = 'https://0123abcd.chesamel.pages.dev';
  expect(allowed(reviewerTools(preview).allowed, `node tools/scripts/measure-live/measure.mjs --base=${preview} --tag=preview /who-we-are/`)).toBe(true);
  const coordinator = coordinatorTools('check');
  expect(allowed(coordinator.allowed, 'node scripts/measure-live/shots.mjs --base=https://chesamel.pages.dev --tag=preview /who-we-are/')).toBe(true);
  // #81 asked: the whole-request check can hover and read the Preview too.
  expect(allowed(coordinator.allowed, "node scripts/measure-live/motion.mjs --base=https://chesamel.pages.dev --tag=preview --select='.job-card' --shots /careers/")).toBe(true);
  expect(allowed(coordinator.allowed, 'node scripts/measure-live/text.mjs --base=https://chesamel.pages.dev --tag=preview /who-we-are/')).toBe(true);
  expect(allowed(coordinatorTools('split').allowed, 'node scripts/measure-live/motion.mjs /')).toBe(false);
});

test('the run rules print the flag form, never BASE= in front', () => {
  for (const f of ['run-developer.md', 'run-content-writer.md', 'run-reviewer.md', 'run-coordinator.md']) {
    const text = readFileSync(`.github/agents/${f}`, 'utf8');
    expect(text, f).not.toMatch(/`BASE=\S+ (TAG=\S+ )?node /);
  }
});

test('args.mjs: flags, options, and only our own sites', () => {
  expect(cli(['/a/'], {})).toEqual({ base: 'https://chesamel.com', tag: 'live', paths: ['/a/'], options: {} });
  // #417: --ours is the screenshot server on 4322, never Playwright's 4321.
  expect(cli(['--ours', '/a/', '/b/'], {})).toMatchObject({ base: 'http://localhost:4322', tag: 'ours', paths: ['/a/', '/b/'] });
  expect(cli(['--base=https://0123abcd.chesamel.pages.dev/', '--tag=preview', '/'], {})).toMatchObject({ base: 'https://0123abcd.chesamel.pages.dev', tag: 'preview' });
  expect(cli(['/'], { BASE: 'http://localhost:4322', TAG: 'ours' })).toMatchObject({ base: 'http://localhost:4322', tag: 'ours' });
  expect(cli(['/'], { BASE: 'http://localhost:4322' }).tag).toBe('ours');
  // A script's own options (#149's --select, --shots) pass through.
  expect(cli(['--select=.card a', '--shots', '/'], {}, ['select', 'shots']).options).toEqual({ select: '.card a', shots: true });
  // A typo never quietly measures live.
  expect(() => cli(['--our', '/'], {})).toThrow(/Unknown option --our/);
  for (const base of ['https://chesamel.com', 'https://www.chesamel.com', 'http://localhost:4321', 'https://chesamel.pages.dev', 'https://0123abcd.chesamel.pages.dev']) {
    expect(allowedBase(base), base).toBe(true);
  }
  for (const base of ['https://evil.example', 'http://chesamel.com', 'https://chesamel.com.evil.example', 'https://evil.pages.dev', 'https://a.b.chesamel.pages.dev', 'https://u:p@chesamel.com', 'not a url']) {
    expect(allowedBase(base), base).toBe(false);
  }
  expect(() => cli(['--base=https://evil.example', '/'], {})).toThrow();
  // A Preview without --tag never lands in live's folder.
  expect(cli(['--base=https://0123abcd.chesamel.pages.dev', '/'], {}).tag).toBe('other');
  expect(cli(['--base=https://chesamel.com', '/'], {}).tag).toBe('live');
  expect(() => cli(['--tag=../x', '/'], {})).toThrow();
  expect(() => cli(['no-slash'], {})).toThrow();
  expect(() => cli(['/../x/'], {})).toThrow();
  // A local fixture only through BASE (a test), never the --base flag (an agent).
  expect(cli(['/a.html'], { BASE: 'file:///tmp/site' })).toMatchObject({ base: 'file:///tmp/site' });
  expect(cli(['/a.html'], { BASE: 'file:///tmp/site/' })).toMatchObject({ base: 'file:///tmp/site' });
  expect(() => cli(['--base=file:///etc', '/passwd'], {})).toThrow();
});

test('text.mjs: words never run together, loose text keeps its place, hidden text is marked', async ({ page }) => {
  // #1262: the fixture's image addresses name live, and setContent waits for
  // every image to load, so a slow or blocking chesamel.com failed this test.
  // Nothing leaves the runner: every request outside the page gets an empty 404
  // at once. The image's address, not its bytes, is what extractText reads.
  const offPage: string[] = [];
  await page.route(/^https?:\/\//, (route) => {
    offPage.push(route.request().url());
    return route.fulfill({ status: 404, body: '' });
  });
  await page.setContent(`<!doctype html><body>
    <h2>We build<br>brands</h2>
    <div class="elementor-text">Loose text in a div.</div>
    <p>Read <a href="/who-we-are/">who we are</a> today.</p>
    <div class="testimonial">Second loose text.</div>
    <div style="display:none"><div>A bio behind a button.</div></div>
    <p>Shown <span style="display:none">not shown</span>here.</p>
    <img data-src="https://chesamel.com/wp-content/uploads/2024/05/a.png" src="data:image/svg+xml,x" alt="A team photo">
    <img src="https://chesamel.com/b.png">
  </body>`);
  const lines = (await page.evaluate(extractText)) as string[];
  expect(lines).toEqual([
    'H2: We build\n    brands',
    'DIV: Loose text in a div.',
    'P: Read who we are today.',
    '    link: "who we are" -> /who-we-are/',
    'DIV: Second loose text.',
    '[hidden] DIV: A bio behind a button.',
    'P: Shown here.',
    'IMG https://chesamel.com/wp-content/uploads/2024/05/a.png alt="A team photo"',
    'IMG https://chesamel.com/b.png alt=(no alt attribute)',
  ]);
  // The one network image was answered here, never by live.
  expect(offPage).toEqual(['https://chesamel.com/b.png']);
});
