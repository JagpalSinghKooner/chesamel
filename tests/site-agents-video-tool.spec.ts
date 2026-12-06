import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { contentWriterTools, developerTools, seoSpecialistTools, VIDEO_TOOL } from '../.github/agents/engine';
import { CAP_BYTES, CRF_STEPS, compress, encodeArgs, parseQuality, sideBySide, underCap, videoPath } from '../scripts/compress-video.mjs';

// #489: the Developer's video tool. One script takes a live upload URL and
// nothing else; every ffmpeg argument is fixed in it, and raw ffmpeg is never
// an allowed command.

/** Claude Code's `Bash(<prefix>:*)` rule: the command is the prefix, or the prefix and a space. */
function permits(rules: string[], command: string): boolean {
  return rules.some((r) => {
    const m = r.match(/^Bash\((.+?)(:\*)?\)$/);
    if (!m) return false;
    return m[2] ? command === m[1] || command.startsWith(`${m[1]} `) : command === m[1];
  });
}
const allowedFor = (tools: { allowed: string[]; banned: string[] }, command: string) => permits(tools.allowed, command) && !permits(tools.banned, command);

const SHOWREEL = 'https://chesamel.com/wp-content/uploads/2024/11/Showreel-final-V3.mp4';

test('engine: the Developer may run the script with a live URL, never ffmpeg itself', () => {
  const dev = developerTools(489);
  expect(dev.allowed).toContain('Bash(node scripts/compress-video.mjs:*)');
  expect(VIDEO_TOOL).toBe('Bash(node scripts/compress-video.mjs:*)');
  expect(allowedFor(dev, `node scripts/compress-video.mjs ${SHOWREEL}`)).toBe(true);
  for (const raw of [`ffmpeg -i ${SHOWREEL} out.mp4`, 'ffmpeg -version', 'ffprobe x.mp4', 'node scripts/compress-video.mjsx', 'npx ffmpeg -i a b']) {
    expect(allowedFor(dev, raw), raw).toBe(false);
  }
  expect(dev.banned).toContain('Bash(ffmpeg:*)');
  expect(dev.banned).toContain('Bash(ffprobe:*)');
  expect(dev.allowed.some((a) => /ffmpeg|ffprobe/.test(a))).toBe(false);
});

test('engine: the Content Writer and SEO Specialist inherit it with every Developer command (Q65, Q85), and never ffmpeg', () => {
  for (const tools of [contentWriterTools(489), seoSpecialistTools(489)]) {
    expect(tools.allowed).toContain(VIDEO_TOOL);
    expect(allowedFor(tools, `ffmpeg -i ${SHOWREEL} out.mp4`)).toBe(false);
    expect(tools.banned).toContain('Bash(ffmpeg:*)');
  }
  // Only the Developer's run rules tell a Role to use it.
  expect(readFileSync('.github/agents/run-content-writer.md', 'utf8')).not.toContain('compress-video');
  expect(readFileSync('.github/agents/run-seo-specialist.md', 'utf8')).not.toContain('compress-video');
});

test('role-developer.yml and its two copies install ffmpeg before the model step', () => {
  for (const name of ['role-developer.yml', 'role-content-writer.yml', 'role-seo-specialist.yml']) {
    const dev = readFileSync(`.github/workflows/${name}`, 'utf8');
    const work = dev.slice(dev.indexOf('  work:'), dev.indexOf('  report:'));
    const install = work.indexOf('command -v ffmpeg || { sudo apt-get update -qq && sudo apt-get install -y --no-install-recommends ffmpeg; }');
    expect(install).toBeGreaterThan(-1);
    expect(install).toBeLessThan(work.indexOf('uses: anthropics/claude-code-action'));
    // `head` closing the pipe could fail the step under pipefail.
    expect(work).not.toMatch(/ffmpeg[^\n]*\| head/);
  }
});

test('the run rules name the script as a Required step for a live video over 25 MB', () => {
  const rules = readFileSync('.github/agents/run-developer.md', 'utf8');
  const required = rules.slice(rules.indexOf('## Required steps'));
  expect(required).toContain('- **A live video under the cap**, for a live video over 25 MB: `node scripts/compress-video.mjs <live upload URL>`');
  expect(rules).toMatch(/SSIM and PSNR/);
});

test('videoPath: only an .mp4 under live’s uploads, by copy-live-upload’s rules', () => {
  expect(videoPath(SHOWREEL)).toBe('/wp-content/uploads/2024/11/Showreel-final-V3.mp4');
  expect(videoPath('https://www.chesamel.com/wp-content/uploads/2024/11/a.MP4')).toBe('/wp-content/uploads/2024/11/a.MP4');
  expect(videoPath('/wp-content/uploads/2024/11/Showreel-final-V3.mp4')).toBe('/wp-content/uploads/2024/11/Showreel-final-V3.mp4');
  for (const bad of [
    'https://evil.example/wp-content/uploads/2024/11/Showreel-final-V3.mp4',
    'http://chesamel.com/wp-content/uploads/2024/11/Showreel-final-V3.mp4',
    'https://chesamel.com.evil.example/wp-content/uploads/2024/11/a.mp4',
    'https://chesamel.com:8443/wp-content/uploads/2024/11/a.mp4',
    'https://chesamel.com/wp-content/uploads/2024/11/a.mp4?x=1',
    'https://chesamel.com/media-oversized/wp-content/uploads/2024/11/Showreel-final-V3.mp4',
    '/wp-content/uploads/2024/11/../../../../.github/a.mp4',
    '/wp-content/uploads/2024/11/a.jpg',
    '/wp-content/uploads/2024/11/a.mov',
    '/wp-content/uploads/2024/11/sub/a.mp4',
    '-i /etc/passwd',
    '',
  ]) {
    expect(videoPath(bad), bad).toBeNull();
  }
});

test('the cap: 24.5 MiB, under Cloudflare’s 25 MiB, and a file at or over it is refused', () => {
  expect(CAP_BYTES).toBe(25690112);
  expect(CAP_BYTES).toBeLessThan(25 * 1024 * 1024);
  expect(underCap(CAP_BYTES - 1)).toBe(true);
  expect(underCap(CAP_BYTES)).toBe(false);
  expect(underCap(CAP_BYTES + 1)).toBe(false);
  expect(underCap(35633938)).toBe(false);
  expect(underCap(Number.NaN)).toBe(false);
});

test('the ffmpeg arguments are fixed: libx264, slow, faststart, CRF 23 up to 28 only', () => {
  expect(CRF_STEPS).toEqual([23, 24, 25, 26, 27, 28]);
  const args = encodeArgs('in.mp4', 'out.mp4', 23, true);
  expect(args.join(' ')).toContain('-c:v libx264 -preset slow -crf 23');
  expect(args.join(' ')).toContain('-movflags +faststart');
  expect(args.join(' ')).toContain('-c:a copy');
  expect(encodeArgs('in.mp4', 'out.mp4', 28, false).join(' ')).toContain('-c:a aac');
  expect(args.at(-1)).toBe('out.mp4');
  for (const crf of [18, 22, 29, 51]) expect(() => encodeArgs('in.mp4', 'out.mp4', crf, true)).toThrow();
});

test('parseQuality reads ffmpeg’s ssim and psnr lines', () => {
  const log = [
    '[Parsed_ssim_4 @ 0x1] SSIM Y:0.987 (18.9) U:0.99 (20) V:0.99 (20) All:0.989403 (19.748)',
    '[Parsed_psnr_5 @ 0x2] PSNR y:44.1 u:48.0 v:48.2 average:45.249682 min:39.1 max:52.0',
  ].join('\n');
  expect(parseQuality(log)).toEqual({ ssim: 0.989403, psnr: 45.249682 });
  expect(parseQuality('PSNR y:inf average:inf min:inf')).toEqual({ ssim: null, psnr: Infinity });
  expect(parseQuality('nothing')).toEqual({ ssim: null, psnr: null });
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

test('a small clip is encoded under the cap, with SSIM, PSNR and three frame pairs', () => {
  test.skip(!hasFfmpeg, 'ffmpeg is not installed here');
  const dir = mkdtempSync(join(tmpdir(), 'video-tool-test-'));
  try {
    const input = join(dir, 'in.mp4');
    const made = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-shortest', '-c:v', 'libx264', '-c:a', 'aac', input]);
    expect(made.status, String(made.stderr)).toBe(0);
    const output = join(dir, 'out.mp4');
    const { crf, bytes } = compress(input, output, true, () => {});
    expect(crf).toBe(23);
    expect(bytes).toBe(statSync(output).size);
    expect(underCap(bytes)).toBe(true);
    const check = sideBySide(input, output, 2, dir);
    expect(check.ssim).toBeGreaterThan(0.9);
    expect(check.psnr).toBeGreaterThan(30);
    expect(check.frames.map((f) => f.pct)).toEqual([10, 50, 90]);
    for (const f of check.frames) {
      expect(statSync(f.live).size).toBeGreaterThan(0);
      expect(statSync(f.ours).size).toBeGreaterThan(0);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the script refuses a URL that isn’t live’s, and extra arguments, before downloading', () => {
  for (const args of [['https://evil.example/wp-content/uploads/2024/11/a.mp4'], [SHOWREEL, '-crf', '0'], []]) {
    const r = spawnSync('node', ['scripts/compress-video.mjs', ...args], { encoding: 'utf8' });
    expect(r.status, args.join(' ')).toBe(1);
    expect(r.stderr).toContain('Give one .mp4 under https://chesamel.com/wp-content/uploads/');
  }
});
