import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { contentWriterTools, developerTools, harnessDeveloperTools, seoSpecialistTools, SVG_IMAGE_TOOL } from '../.github/agents/engine';
import { cssWidth, embeddedImages, MIN_PSNR, psnr, rendersDir, replaceImage, shrink, svgPath } from '../scripts/shrink-svg-image.mjs';

// #1080: a script the builder Roles may run to shrink a picture embedded in
// an SVG, at the size it is shown, with no visible change, printing the sizes
// and a side-by-side check (#1059's hiccup).

/** Claude Code's `Bash(<prefix>:*)` rule: the command is the prefix, or the prefix and a space. */
function permits(rules: string[], command: string): boolean {
  return rules.some((r) => {
    const m = r.match(/^Bash\((.+?)(:\*)?\)$/);
    if (!m) return false;
    return m[2] ? command === m[1] || command.startsWith(`${m[1]} `) : command === m[1];
  });
}
const allowedFor = (tools: { allowed: string[]; banned: string[] }, command: string) => permits(tools.allowed, command) && !permits(tools.banned, command);

/** A logo-like picture: shapes and lettering on a see-through background, `w` wide. */
async function samplePng(w: number, h: number) {
  const art = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 400 123">
    <circle cx="60" cy="61" r="50" fill="#a01b24"/><rect x="130" y="20" width="250" height="30" fill="#0e1338"/>
    <rect x="130" y="70" width="180" height="30" fill="#a01b24"/></svg>`;
  return sharp(Buffer.from(art)).png().toBuffer();
}

/** An SVG as a design tool exports one: the picture at its own pixel size, drawn into a box through a pattern. */
const sampleSvg = (png: Buffer, w: number, h: number) =>
  `<svg width="206" height="64" viewBox="0 0 206 64" fill="none" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
<rect width="206" height="64" fill="url(#p)"/>
<defs><pattern id="p" patternContentUnits="objectBoundingBox" width="1" height="1"><use xlink:href="#i" transform="matrix(${1 / w} 0 0 ${(206 / 64) / w} 0 0)"/></pattern>
<image id="i" width="${w}" height="${h}" xlink:href="data:image/png;base64,${png.toString('base64')}"/></defs>
</svg>`;

test('engine: every builder Role may run the script, and nothing else like it', () => {
  expect(SVG_IMAGE_TOOL).toBe('Bash(node scripts/shrink-svg-image.mjs:*)');
  const cmd = 'node scripts/shrink-svg-image.mjs public/images/partners/british-american-business.svg --width=206';
  for (const tools of [developerTools(1080), contentWriterTools(1080), seoSpecialistTools(1080), harnessDeveloperTools(1080)]) {
    expect(tools.allowed).toContain(SVG_IMAGE_TOOL);
    expect(allowedFor(tools, cmd)).toBe(true);
    for (const raw of ['node scripts/shrink-svg-image.mjsx a', 'node -e "require(\'sharp\')"', 'npx sharp-cli a.png']) expect(allowedFor(tools, raw), raw).toBe(false);
  }
});

test('the Developer’s run rules name the command, and the handoff guide holds the detail they point to (#1037)', () => {
  const rules = readFileSync('.github/agents/run-developer.md', 'utf8');
  expect(rules).toContain('`node scripts/shrink-svg-image.mjs <public/…svg> --width=<CSS px>` (Grep the handoff guide for `SVG (#1080)`)');
  const guide = readFileSync('docs/agents/handoff.md', 'utf8');
  const at = guide.indexOf('**A picture embedded in an SVG (#1080).**');
  expect(at).toBeGreaterThan(-1);
  const para = guide.slice(at, guide.indexOf('\n', at));
  expect(para).toContain('scripts/measure-live/out/shrink-svg-image/<name>/');
  expect(para).toContain('`needs-info`');
});

test('svgPath: only one .svg under public/ inside the checkout', () => {
  expect(svgPath('public/images/partners/british-american-business.svg')).toBe('public/images/partners/british-american-business.svg');
  expect(svgPath('./public/a.svg')).toBe('public/a.svg');
  expect(svgPath(`${process.cwd()}/public/a.SVG`)).toBe('public/a.SVG');
  for (const bad of ['public/a.png', 'src/a.svg', 'public/../src/a.svg', '../public/a.svg', '/etc/a.svg', 'public/.hidden.svg', '--width=2', '', 'public/a b.svg']) {
    expect(svgPath(bad), bad).toBeNull();
  }
});

test('cssWidth: --width=<1 to 4000> only', () => {
  expect(cssWidth('--width=206')).toBe(206);
  for (const bad of ['--width=0', '--width=4001', '--width=2.5', '--width=-3', '206', '--width', '--width=abc', '']) expect(cssWidth(bad), bad).toBeNull();
});

test('embeddedImages and replaceImage find and swap a data: URI on href or xlink:href', () => {
  const svg = `<svg><image href="data:image/jpeg;base64,AAAA"/><image xlink:href='data:image/png;base64,QkJC'/><image href="a.png"/></svg>`;
  const found = embeddedImages(svg);
  expect(found.map((i) => i.format)).toEqual(['jpeg', 'png']);
  expect(found[1].bytes.toString()).toBe('BBB');
  const swapped = replaceImage(svg, 1, 'png', Buffer.from('CC'));
  expect(swapped).toBe(`<svg><image href="data:image/jpeg;base64,AAAA"/><image xlink:href='data:image/png;base64,Q0M='/><image href="a.png"/></svg>`);
});

test('psnr: Infinity when identical, lower as the difference grows', () => {
  const a = Buffer.from([0, 100, 200, 255]);
  expect(psnr(a, Buffer.from(a))).toBe(Infinity);
  expect(psnr(a, Buffer.from([1, 100, 200, 255]))).toBeGreaterThan(psnr(a, Buffer.from([50, 100, 200, 255])));
});

test('a sample SVG’s 2000px picture shrinks a lot, with no visible change at its shown width', async () => {
  test.setTimeout(120_000);
  const png = await samplePng(2000, 615);
  const svg = sampleSvg(png, 2000, 615);
  const out = await shrink(svg, 206);
  const [img] = embeddedImages(out.svg);
  const meta = await sharp(img.bytes).metadata();
  expect(meta.width).toBeLessThan(2000);
  expect(meta.width).toBeGreaterThanOrEqual(200);
  expect(img.bytes.length).toBeLessThan(png.length);
  expect(Buffer.byteLength(out.svg)).toBeLessThan(Buffer.byteLength(svg));
  expect(out.psnr).toBeGreaterThanOrEqual(MIN_PSNR);
  expect(out.px).toBe(412);
  expect((await sharp(out.after).metadata()).width).toBe(412);
  // The <image>'s own box is untouched, so the picture fills the same place.
  expect(out.svg).toContain('<image id="i" width="2000" height="615"');
  expect(out.pictures[0]).toMatch(/^Picture 1 \(png\): 2000x615, \d+ bytes -> \d+x\d+, \d+ bytes$/);
});

test('an SVG with no embedded picture is refused', async () => {
  await expect(shrink('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', 10)).rejects.toThrow('nothing to shrink');
});

test('the script refuses anything but one SVG under public/ and --width, before reading', () => {
  for (const args of [[], ['public/images/partners/british-american-business.svg'], ['src/a.svg', '--width=200'], ['public/a.svg', '--width=200', '--x'], ['public/a.png', '--width=200']]) {
    const r = spawnSync('node', ['scripts/shrink-svg-image.mjs', ...args], { encoding: 'utf8' });
    expect(r.status, args.join(' ')).toBe(1);
    expect(r.stderr).toContain('Give one .svg under public/ and --width=');
  }
});

test('the script shrinks a sample SVG in place and prints the sizes and the side-by-side check', async () => {
  test.setTimeout(120_000);
  const path = `public/shrink-svg-image-test-${process.pid}.svg`;
  const dir = rendersDir(path);
  try {
    writeFileSync(path, sampleSvg(await samplePng(2000, 615), 2000, 615));
    const before = statSync(path).size;
    const r = spawnSync('node', ['scripts/shrink-svg-image.mjs', path, '--width=206'], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const after = statSync(path).size;
    expect(after).toBeLessThan(before);
    expect(r.stdout).toContain(`Wrote ${path}: ${before} -> ${after} bytes`);
    expect(r.stdout).toMatch(/Side-by-side check: PSNR (inf|\d+\.\d\d) dB/);
    for (const f of ['before.png', 'after.png', 'side-by-side.png']) expect(existsSync(`${dir}/${f}`), f).toBe(true);
  } finally {
    rmSync(path, { force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});
