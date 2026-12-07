// Compresses one video from live chesamel.com's uploads under Cloudflare
// Pages' file limit and writes it into public/ at the same path, so it keeps
// its old address (#489). The only way a Role re-encodes video: it takes the
// URL and nothing else, and every ffmpeg argument is fixed here. Raw ffmpeg is
// never an allowed command.
//
//   node scripts/compress-video.mjs https://chesamel.com/wp-content/uploads/2024/11/Showreel-final-V3.mp4
//
// H.264 (libx264, -preset slow, +faststart), CRF 23 first, then one step at a
// time up to 28 until the file is under the cap; still over at 28 is a loud
// failure and nothing is written. Audio is copied when it is already AAC,
// else encoded as AAC. It then prints the sizes, the CRF used, SSIM and PSNR
// for the whole video, and matching frames of live's file and ours at 10%,
// 50% and 90% as PNGs, for the side-by-side check of "no visible loss". The
// frames go under scripts/measure-live/out/compress-video/<name>/, inside the
// checkout, so a plain cp copies them (#870).

import { spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, copyFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { LIVE, livePath } from './copy-live-upload.mjs';

/** Cloudflare Pages refuses a file over 25 MiB; ours stays under 24.5 MiB, a 0.5 MiB margin. */
export const CAP_BYTES = Math.floor(24.5 * 1024 * 1024);
/** The CRFs tried, in order: 23 is libx264's default quality, 28 the most loss allowed. */
export const CRF_STEPS = [23, 24, 25, 26, 27, 28];
/** Where the matching frames are taken, as a share of the duration. */
export const FRAME_POINTS = [0.1, 0.5, 0.9];
/**
 * Where the matching frames go: inside the checkout (git ignores
 * `scripts/measure-live/out/`), so a plain `cp` or `copy-in-checkout.mjs`
 * can copy them to the `screenshots` branch. In the system temp folder a copy
 * was refused as outside the session's working directory (#587, #870).
 */
export const FRAMES_DIR = 'scripts/measure-live/out/compress-video';
/** The frames' folder for one upload path: FRAMES_DIR/<the file's name without .mp4>. */
export const framesDir = (path) => `${FRAMES_DIR}/${String(path).split('/').at(-1).replace(/\.mp4$/i, '')}`;
/** The largest download accepted from live. */
const MAX_INPUT_BYTES = 500 * 1024 * 1024;
const PATH = /^\/wp-content\/uploads\/\d{4}\/\d{2}\/[A-Za-z0-9][A-Za-z0-9._-]*\.mp4$/i;

/** The upload path of an .mp4 under live's uploads, or null for anything else (copy-live-upload's rules). */
export const videoPath = (arg) => livePath(arg, PATH);

/** True only for a size strictly under the cap. */
export const underCap = (bytes) => Number.isFinite(bytes) && bytes >= 0 && bytes < CAP_BYTES;

/** The fixed ffmpeg arguments for one encode. Only the paths, the CRF and the audio choice vary. */
export function encodeArgs(input, output, crf, copyAudio) {
  if (!CRF_STEPS.includes(crf)) throw new Error(`CRF ${crf} is not one of ${CRF_STEPS.join(', ')}`);
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    '-i', input,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p',
    ...(copyAudio ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '160k']),
    '-movflags', '+faststart',
    output,
  ];
}

/** The SSIM "All" figure and the PSNR "average" from ffmpeg's ssim and psnr filters' log, or null when missing. */
export function parseQuality(log) {
  const ssim = String(log).match(/SSIM [^\n]*All:([\d.]+)/);
  const psnr = String(log).match(/PSNR [^\n]*average:([\d.]+|inf)/);
  return { ssim: ssim ? Number(ssim[1]) : null, psnr: psnr ? (psnr[1] === 'inf' ? Infinity : Number(psnr[1])) : null };
}

const mib = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MiB`;

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`${cmd} could not run: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} failed (${r.status}): ${(r.stderr || '').trim().slice(-2000)}`);
  return r;
}

function probe(file) {
  const r = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name', '-of', 'json', file]);
  const info = JSON.parse(r.stdout);
  const duration = Number(info.format?.duration);
  const audio = (info.streams ?? []).find((s) => s.codec_type === 'audio');
  return { duration, audioCodec: audio?.codec_name ?? null, hasVideo: (info.streams ?? []).some((s) => s.codec_type === 'video') };
}

/**
 * Encodes `input` at each CRF in turn until the result is under the cap.
 * Returns { crf, bytes }, or throws naming every size tried.
 */
export function compress(input, output, copyAudio, log = console.log) {
  const tried = [];
  for (const crf of CRF_STEPS) {
    run('ffmpeg', encodeArgs(input, output, crf, copyAudio));
    const bytes = statSync(output).size;
    tried.push(`CRF ${crf}: ${bytes} bytes`);
    log(`CRF ${crf}: ${bytes} bytes (${mib(bytes)})`);
    if (underCap(bytes)) return { crf, bytes };
  }
  throw new Error(`Still not under ${CAP_BYTES} bytes at CRF ${CRF_STEPS.at(-1)} (${tried.join('; ')}). Nothing written: ask the Project Manager.`);
}

/** SSIM and PSNR of `output` against `input` over the whole video, and matching PNG frames of each. */
export function sideBySide(input, output, duration, dir) {
  const r = run('ffmpeg', [
    '-hide_banner', '-nostdin', '-i', output, '-i', input,
    '-lavfi', '[0:v]split[a0][a1];[1:v]split[b0][b1];[a0][b0]ssim;[a1][b1]psnr',
    '-f', 'null', '-',
  ]);
  const quality = parseQuality(r.stderr);
  const frames = [];
  for (const point of FRAME_POINTS) {
    const at = (duration * point).toFixed(3);
    const pct = Math.round(point * 100);
    const [live, ours] = [['live', input], ['ours', output]].map(([name, file]) => {
      const png = join(dir, `frame-${pct}-${name}.png`);
      run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-ss', at, '-i', file, '-frames:v', '1', png]);
      return png;
    });
    frames.push({ pct, at, live, ours });
  }
  return { ...quality, frames };
}

async function download(url, file) {
  const res = await fetch(url, { redirect: 'error' });
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok) throw new Error(`Live answered ${res.status} for ${url}`);
  if (!type.startsWith('video/')) throw new Error(`Live sent ${type || 'no content type'} for ${url}, not a video`);
  const length = Number(res.headers.get('content-length'));
  if (length > MAX_INPUT_BYTES) throw new Error(`${url} is ${length} bytes, over ${MAX_INPUT_BYTES}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
  const bytes = statSync(file).size;
  if (bytes > MAX_INPUT_BYTES) throw new Error(`${url} is ${bytes} bytes, over ${MAX_INPUT_BYTES}`);
  return bytes;
}

async function main() {
  const path = videoPath(process.argv[2]);
  if (!path || process.argv.length > 3) {
    console.error('Give one .mp4 under https://chesamel.com/wp-content/uploads/<year>/<month>/, and nothing else (#489).');
    process.exit(1);
  }
  const out = `public${path}`;
  if (existsSync(out)) {
    console.log(`${out} is already there: nothing compressed.`);
    return;
  }
  run('ffmpeg', ['-hide_banner', '-version']);
  const dir = mkdtempSync(join(tmpdir(), 'compress-video-'));
  const input = join(dir, 'live.mp4');
  const encoded = join(dir, 'ours.mp4');
  const inBytes = await download(`${LIVE}${path}`, input);
  console.log(`Live: ${LIVE}${path}, ${inBytes} bytes (${mib(inBytes)}). Cap: under ${CAP_BYTES} bytes (24.5 MiB).`);
  const info = probe(input);
  if (!info.hasVideo || !(info.duration > 0)) throw new Error(`${path} has no video stream ffprobe can read`);
  const copyAudio = info.audioCodec === 'aac';
  console.log(`Audio: ${info.audioCodec ?? 'none'}${info.audioCodec ? (copyAudio ? ', copied' : ', encoded as AAC 160k') : ''}.`);
  const { crf, bytes } = compress(input, encoded, copyAudio);
  if (!underCap(bytes)) throw new Error(`Refusing to write ${bytes} bytes, not under ${CAP_BYTES}`);
  const frames = framesDir(path);
  mkdirSync(frames, { recursive: true });
  const check = sideBySide(input, encoded, info.duration, frames);
  mkdirSync(dirname(out), { recursive: true });
  copyFileSync(encoded, out);
  if (!underCap(statSync(out).size)) throw new Error(`${out} is not under ${CAP_BYTES} bytes`);
  rmSync(dir, { recursive: true, force: true });
  console.log(`Wrote ${out}: ${bytes} bytes (${mib(bytes)}), CRF ${crf}, from ${inBytes} bytes.`);
  console.log(`Side-by-side check: SSIM ${check.ssim ?? 'unread'} (1 is identical), PSNR ${check.psnr ?? 'unread'} dB.`);
  for (const f of check.frames) console.log(`Frame at ${f.pct}% (${f.at}s): live ${f.live}, ours ${f.ours}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
