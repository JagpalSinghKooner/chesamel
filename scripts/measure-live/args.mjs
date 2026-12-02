// The measure-live scripts' shared command line (#153).
//
//   node scripts/measure-live/<script>.mjs [--ours | --base=<url> --tag=<name>] /path/ …
//
// --ours is our local build (http://localhost:4321, tag `ours`). A Site Agent
// passes flags, never BASE=… in front of the command: Claude Code's allow
// rules don't match past an unknown environment variable, so those commands
// were refused (#137, #120). BASE and TAG still work by hand.
//
// Only chesamel.com, our local build and a Cloudflare Pages Preview of the
// site may be read, so an agent can't point a script at a site whose text
// could carry a prompt injection.

export const LIVE = 'https://chesamel.com';
export const OURS = 'http://localhost:4321';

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
 */
export function parse(argv = process.argv.slice(2), env = process.env, known = []) {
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
      if (!known.includes(name)) throw new Error(`Unknown option --${name}${known.length ? `: use ${known.map((k) => `--${k}`).join(' or ')}` : ''}.`);
      options[name] = value.length ? value.join('=') : true;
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

/** parse(), for a script: a bad argument prints its reason and exits 1. */
export function cli(known = [], argv = process.argv.slice(2), env = process.env) {
  try {
    return parse(argv, env, known);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
