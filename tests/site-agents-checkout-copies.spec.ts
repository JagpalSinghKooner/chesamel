import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHECKOUT_TOOLS, contentWriterTools, developerTools, harnessDeveloperTools, seoSpecialistTools } from '../.github/agents/engine';
import { copyAll, inside, planCopies } from '../scripts/copy-in-checkout.mjs';
import { allowedCommand, LOG_DIR, problem, runLogged, tail, validName } from '../scripts/keep-log.mjs';
import { FRAMES_DIR, framesDir } from '../scripts/compress-video.mjs';

// #870: five hiccups (#500, #526, #536, #540, #587) were everyday copies and
// logs refused: `cp` with a flag or a glob, a path outside the checkout, a
// redirect to a log. The Project Manager settled it: "allow file copies and
// saving build logs inside the checkout only, never outside it". One plain
// command per call stays (#416).

/** Claude Code's `Bash(<prefix>:*)` rule: the command is the prefix, or the prefix and a space. */
function permits(rules: string[], command: string): boolean {
  return rules.some((r) => {
    const m = r.match(/^Bash\((.+?)(:\*)?\)$/);
    if (!m) return false;
    return m[2] ? command === m[1] || command.startsWith(`${m[1]} `) : command === m[1];
  });
}
const allowedFor = (tools: { allowed: string[]; banned: string[] }, command: string) => permits(tools.allowed, command) && !permits(tools.banned, command);

test('engine: every Role that builds may run both scripts', () => {
  expect(CHECKOUT_TOOLS).toEqual(['Bash(node scripts/copy-in-checkout.mjs:*)', 'Bash(node scripts/keep-log.mjs:*)']);
  for (const tools of [developerTools(870), contentWriterTools(870), seoSpecialistTools(870), harnessDeveloperTools(870)]) {
    expect(allowedFor(tools, 'node scripts/copy-in-checkout.mjs scripts/measure-live/out/cmp .site-agent/shots/pr-1')).toBe(true);
    expect(allowedFor(tools, 'node scripts/keep-log.mjs build npm run build')).toBe(true);
    expect(allowedFor(tools, 'node scripts/keep-log.mjsx build')).toBe(false);
    expect(allowedFor(tools, 'node -e 1')).toBe(false);
  }
});

/** A fake checkout in the temp folder, with a file outside it. */
function sandbox() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'copy-in-checkout-')));
  const root = join(base, 'repo');
  mkdirSync(join(root, 'out', 'cmp', 'sub'), { recursive: true });
  mkdirSync(join(root, '.git', 'hooks'), { recursive: true });
  writeFileSync(join(root, 'out', 'cmp', 'a.png'), 'a');
  writeFileSync(join(root, 'out', 'cmp', 'b.png'), 'b');
  writeFileSync(join(root, 'out', 'cmp', 'sub', 'c.png'), 'c');
  writeFileSync(join(base, 'secret.txt'), 'secret');
  return { base, root, done: () => rmSync(base, { recursive: true, force: true }) };
}

test('inside: only paths under the checkout, never through .git', () => {
  expect(inside('/r', '/r/a/b.png')).toBe(join('a', 'b.png'));
  expect(inside('/r', '/r')).toBe('');
  expect(inside('/r', '/tmp/x')).toBeNull();
  expect(inside('/r', '/r/../x')).toBeNull();
  expect(inside('/r', '/rx/a')).toBeNull();
  expect(inside('/r', '/r/.git/hooks/pre-commit')).toBeNull();
  expect(inside('/r', '/r/.site-agent/shots/.git')).toBeNull();
  expect(inside('/r', '/r/.gitignore')).toBe('.gitignore');
});

test('a folder’s files, subfolders included, and named files are copied into the destination', () => {
  const s = sandbox();
  try {
    const copies = planCopies(['out/cmp', 'shots/pr-1'], { root: s.root, cwd: s.root });
    expect(copies.map((c) => c.to)).toEqual(['a.png', 'b.png', join('sub', 'c.png')].map((f) => join(s.root, 'shots', 'pr-1', f)));
    copyAll(copies, { cwd: s.root, log: () => {} });
    expect(readFileSync(join(s.root, 'shots', 'pr-1', 'sub', 'c.png'), 'utf8')).toBe('c');
    const named = planCopies(['out/cmp/a.png', 'out/cmp/sub/c.png', 'shots/pr-2'], { root: s.root, cwd: s.root });
    expect(named.map((c) => c.to)).toEqual([join(s.root, 'shots', 'pr-2', 'a.png'), join(s.root, 'shots', 'pr-2', 'c.png')]);
  } finally {
    s.done();
  }
});

test('anything outside the checkout, through .git, a flag or a symbolic link out is refused before copying', () => {
  const s = sandbox();
  try {
    const opts = { root: s.root, cwd: s.root };
    const refused: [string[], RegExp][] = [
      [[join(s.base, 'secret.txt'), 'shots'], /outside the checkout/],
      [['../secret.txt', 'shots'], /outside the checkout/],
      [['out/cmp/a.png', '/tmp/elsewhere'], /outside the checkout/],
      [['out/cmp/a.png', '../elsewhere'], /outside the checkout/],
      [['out/cmp/a.png', '.git/hooks'], /\.git folder/],
      [['-r', 'out/cmp', 'shots'], /No flags/],
      [['out/cmp/a.png', '-t'], /No flags/],
      [['out/cmp'], /Give one or more/],
      [['out/cmp', 'out/cmp/sub'], /is inside out\/cmp/],
      [['out/cmp/a.png', 'out/cmp/a.png'], /is a file/],
      [['out/missing.png', 'shots'], /isn't there/],
      [['out/cmp/a.png', 'out/cmp/a.png', 'shots'], /Two sources/],
      [['out/cmp/a.png', 'out/cmp'], /onto itself/],
    ];
    for (const [args, why] of refused) {
      expect(() => planCopies(args, opts), args.join(' ')).toThrow(why);
    }
    // A link pointing out, as a source, inside a source folder or under the destination.
    symlinkSync(join(s.base, 'secret.txt'), join(s.root, 'link.txt'));
    expect(() => planCopies(['link.txt', 'shots'], opts)).toThrow(/outside the checkout/);
    symlinkSync(join(s.base, 'secret.txt'), join(s.root, 'out', 'cmp', 'sub', 'link.png'));
    expect(() => planCopies(['out/cmp', 'shots'], opts)).toThrow(/symbolic link/);
    mkdirSync(join(s.root, 'shots'));
    symlinkSync(s.base, join(s.root, 'shots', 'away'));
    expect(() => planCopies(['out/cmp/a.png', 'shots/away'], opts)).toThrow(/outside the checkout/);
    expect(existsSync(join(s.base, 'a.png'))).toBe(false);
  } finally {
    s.done();
  }
});

test('the copy script refuses from the command line with exit 1', () => {
  const r = spawnSync('node', ['scripts/copy-in-checkout.mjs', '/etc/passwd', '.site-agent/copy-test'], { encoding: 'utf8' });
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('outside the checkout');
  expect(existsSync('.site-agent/copy-test')).toBe(false);
});

test('keep-log: only a command a Role may already run, under a plain name', () => {
  for (const cmd of [['npm', 'ci', '--ignore-scripts'], ['npm', 'run', 'build'], ['npm', 'test', '--', 'x'], ['npx', 'astro', 'build', '--outDir', '.site-agent/dist'], ['npx', 'playwright', 'test', 'a.spec.ts']]) {
    expect(allowedCommand(cmd), cmd.join(' ')).toBe(true);
  }
  // #1161: never `npm ci` with the packages' scripts.
  for (const cmd of [['npm', 'ci'], ['npm', 'ci', '--x'], ['npm', 'exec', 'x'], ['npm', 'install', 'x'], ['npx', 'x'], ['node', '-e', '1'], ['bash', '-c', 'x'], ['git', 'push'], []]) {
    expect(allowedCommand(cmd), cmd.join(' ')).toBe(false);
  }
  for (const name of ['build', 'build-main', 'inv2']) expect(validName(name), name).toBe(true);
  for (const name of ['', '../x', 'a/b', 'Build', '-x', '.log', 'a'.repeat(61)]) expect(validName(name), name).toBe(false);
  expect(problem(['build', 'npm', 'run', 'build'])).toBeNull();
  expect(problem(['../x', 'npm', 'run', 'build'])).toContain('log name');
  expect(problem(['build', 'curl', 'x'])).toContain('Only npm ci');
  expect(LOG_DIR).toBe('.site-agent/logs');
});

test('keep-log keeps the whole output in the log and passes the exit code on', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'keep-log-')));
  try {
    const script = join(root, 'say.mjs');
    writeFileSync(script, "for (let i = 1; i <= 50; i++) console.log('line ' + i); console.error('to stderr'); process.exit(3);\n");
    const { code, log } = await runLogged('test', [process.execPath, script], { root });
    expect(code).toBe(3);
    expect(log).toBe(join(root, '.site-agent', 'logs', 'test.log'));
    const text = readFileSync(log, 'utf8');
    expect(text).toContain('line 1\n');
    expect(text).toContain('line 50\n');
    expect(text).toContain('to stderr');
    const missing = await runLogged('missing', ['no-such-command-870'], { root });
    expect(missing.code).toBe(127);
    expect(readFileSync(missing.log, 'utf8')).toContain('could not run');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  expect(tail('a\nb\nc\n', 2)).toBe('b\nc');
});

test('keep-log refuses from the command line with exit 1, running nothing', () => {
  const r = spawnSync('node', ['scripts/keep-log.mjs', 'x', 'node', '-e', '1'], { encoding: 'utf8' });
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('Only npm ci');
});

test('compress-video writes its frames inside the checkout, never the temp folder (#587)', () => {
  expect(FRAMES_DIR).toBe('scripts/measure-live/out/compress-video');
  expect(framesDir('/wp-content/uploads/2024/11/Showreel-final-V3.mp4')).toBe('scripts/measure-live/out/compress-video/Showreel-final-V3');
  const src = readFileSync('scripts/compress-video.mjs', 'utf8');
  expect(src).toContain('sideBySide(input, encoded, info.duration, frames)');
  expect(readFileSync('.gitignore', 'utf8')).toMatch(/^scripts\/measure-live\/out\/$/m);
});

const BUILDERS = ['run-developer.md', 'run-content-writer.md', 'run-seo-specialist.md', 'run-harness-developer.md'];
const SECTION_START = '**Copies, logs and builds inside the checkout (#870).**';

test('every builder Role’s run rules name the working shapes, word for word, above the Required steps', () => {
  const texts = BUILDERS.map((f) => readFileSync(`.github/agents/${f}`, 'utf8'));
  const paragraphs = texts.map((t) => {
    const at = t.indexOf(SECTION_START);
    expect(at).toBeGreaterThan(-1);
    const required = t.indexOf('## Required steps');
    if (required !== -1) expect(at).toBeLessThan(required);
    return t.slice(at, t.indexOf('\n', at));
  });
  for (const p of paragraphs) expect(p).toBe(paragraphs[0]);
  for (const shape of [
    '`cp <file> <file>`',
    '`node scripts/copy-in-checkout.mjs <files or folders> <folder>`',
    '`node scripts/keep-log.mjs <name> <command>`',
    '`npx astro build --outDir .site-agent/dist-branch`',
    '`git diff --no-index --stat .site-agent/dist-main .site-agent/dist-branch`',
    '`git -C <folder>`',
  ]) {
    expect(paragraphs[0], shape).toContain(shape);
  }
  // The Required steps still run on their own, so the backstop sees them.
  expect(paragraphs[0]).toContain('never through `keep-log.mjs`');
});

test('the Developer’s run rules copy compress-video’s frames with a plain cp', () => {
  const rules = readFileSync('.github/agents/run-developer.md', 'utf8');
  expect(rules).toContain('`scripts/measure-live/out/compress-video/<name>/`');
});
