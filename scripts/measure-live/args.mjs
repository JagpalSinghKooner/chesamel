// The measure-live scripts' shared command line (#153).
//
//   node scripts/measure-live/<script>.mjs [--ours | --base=<url> --tag=<name>] /path/ …
//
// --ours is our local build, served with `npm run serve -- 4322`
// (http://localhost:4322, tag `ours`). Not 4321: that is the port Playwright
// starts its own server on, and a screenshot server left running there stopped
// the tests, with no way round it a Site Agent could run (#417). A Site Agent
// passes flags, never BASE=… in front of the command: Claude Code's allow
// rules don't match past an unknown environment variable, so those commands
// were refused (#137, #120). BASE and TAG still work by hand.
//
// Only chesamel.com, our local build and a Cloudflare Pages Preview of the
// site may be read, so an agent can't point a script at a site whose text
// could carry a prompt injection.

export const LIVE = 'https://chesamel.com';
export const OURS = 'http://localhost:4322';

/** Whether a script may read this base URL. */
export function allowedBase(base) {
  let url;
  try {
    url = new URL(base);
  } catch {
    return false;
  }
  if (url.username || url.password || url.search || url.hash) return false;
  if (url.protocol === 'https:' && ['chesamel.com', 'www.chesamel.com'].includes(url.hostname) && !url.port) return true;
  if (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)) return true;
  return url.protocol === 'https:' && !url.port && /^([a-z0-9-]+\.)?chesamel\.pages\.dev$/.test(url.hostname);
}

/**
 * base, tag and the page paths from the arguments, falling back to BASE and
 * TAG. A `--name` or `--name=value` the script lists in `known` is its own
 * option, returned in `options` (`true` when it has no value); any other is refused.
 * An option listed as `name+` may be given more than once (#311): given twice
 * or more, its values come back as an array, in order. Any other option given
 * twice is refused, so a repeat never quietly drops a value.
 */
export function parse(argv = process.argv.slice(2), env = process.env, known = []) {
  const repeatable = known.filter((k) => k.endsWith('+')).map((k) => k.slice(0, -1));
  const names = known.map((k) => k.replace(/\+$/, ''));
  let base = env.BASE ?? LIVE;
  let tag = env.TAG;
  const paths = [];
  const options = {};
  for (const a of argv) {
    if (a === '--ours') {
      base = OURS;
      tag = 'ours';
    } else if (a.startsWith('--base=')) base = a.slice('--base='.length);
    else if (a.startsWith('--tag=')) tag = a.slice('--tag='.length);
    else if (a.startsWith('--')) {
      const [name, ...value] = a.slice(2).split('=');
      // A typo such as --our must never quietly measure live.
      if (!names.includes(name)) throw new Error(`Unknown option --${name}${names.length ? `: use ${names.map((k) => `--${k}`).join(' or ')}` : ''}.`);
      const v = value.length ? value.join('=') : true;
      if (!(name in options)) options[name] = v;
      else if (repeatable.includes(name)) options[name] = [options[name]].flat().concat(v);
      else throw new Error(`--${name} given twice: give it once.`);
    }
    else paths.push(a);
  }
  base = base.replace(/\/+$/, '');
  // Without a tag, only live's own output goes to `live`: anything else gets
  // its own folder, so a Preview's values never overwrite live's.
  tag ??= base === LIVE || base === 'https://www.chesamel.com' ? 'live' : base === OURS ? 'ours' : 'other';
  // A local fixture (file://) only through BASE: a test sets it, and an agent
  // can't, since no allow rule matches a command with BASE=… in front.
  const fixture = base === env.BASE?.replace(/\/+$/, '') && base.startsWith('file://');
  if (!fixture && !allowedBase(base)) throw new Error(`${base} isn't live chesamel.com, our local build or a chesamel.pages.dev Preview`);
  // The tag names an output folder, so it stays one plain word.
  if (!/^[a-z0-9-]+$/i.test(tag)) throw new Error(`Bad tag ${JSON.stringify(tag)}`);
  for (const p of paths) {
    if (!p.startsWith('/')) throw new Error(`Page ${p} must start with /, for example /what-we-do/.`);
    if (p.includes('..') || /\s/.test(p)) throw new Error(`Bad page path ${JSON.stringify(p)}`);
  }
  return { base, tag, paths, options };
}

/**
 * The widths to load each page at: --widths=… (in `options`), else WIDTHS,
 * else 1440,390. A flag as well as WIDTHS, since a Site Agent can't put
 * WIDTHS=… in front of a command (#67, #405). A bad list throws.
 */
export function widthsFrom(options, env = process.env) {
  if (options.widths === true) throw new Error('Bad widths: give them as --widths=1024,1280.');
  const list = typeof options.widths === 'string' ? options.widths : (env.WIDTHS || '1440,390');
  const widths = list.split(',').map(Number);
  if (widths.some((w) => !Number.isInteger(w) || w < 200 || w > 3000)) {
    throw new Error(`Bad widths ${JSON.stringify(list)}: whole pixels from 200 to 3000, comma-separated.`);
  }
  return widths;
}

/**
 * Whether shots.mjs keeps motion on: --motion (in `options`), else a
 * non-empty MOTION. A flag as well as MOTION, since a Site Agent can't put
 * MOTION=1 in front of a command (#771). --motion takes no value.
 */
export function motionFrom(options, env = process.env) {
  if (typeof options.motion === 'string') throw new Error('Bad motion: give it as --motion, with no value.');
  return options.motion === true || Boolean(env.MOTION);
}

/**
 * The 2000px segments shots.mjs saves, numbered from 0: --only=… (in
 * `options`), else ONLY, else null (every segment). A flag as well as ONLY,
 * since a Site Agent can't put ONLY=0,1 in front of a command (#771). A bad
 * list throws.
 */
export function onlyFrom(options, env = process.env) {
  if (options.only === true) throw new Error('Bad segments: give them as --only=0,1.');
  const flag = typeof options.only === 'string';
  const list = flag ? options.only : env.ONLY;
  if (!flag && !list) return null;
  const only = list.split(',').map((n) => (/^\d+$/.test(n) ? Number(n) : NaN));
  if (only.some((n) => !Number.isInteger(n))) {
    throw new Error(`Bad segments ${JSON.stringify(list)}: whole numbers from 0, comma-separated.`);
  }
  return only;
}

/** parse(), for a script: a bad argument prints its reason and exits 1. */
export function cli(known = [], argv = process.argv.slice(2), env = process.env) {
  try {
    return parse(argv, env, known);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
