// #1173 (ADR-0019 decision 4): what a lockfile may install. Every package
// comes from the npm registry, at that package's own address, checked by a
// sha512 hash, so an edit to a lockfile can't point `npm ci` at another
// server, a git repository or a local folder, or weaken a hash. A package
// bundled inside another (`inBundle`) arrives in its parent's checked tarball.
// Run by lockfile-check.ts in CI; tests in tests/site-agents-lockfile.spec.ts.

export const REGISTRY = 'https://registry.npmjs.org';

/** The lockfiles CI checks; one that doesn't exist yet is skipped. */
export const LOCKFILES = ['package-lock.json', 'worker/package-lock.json'];

type Entry = { name?: unknown; resolved?: unknown; integrity?: unknown; inBundle?: unknown; link?: unknown };

/** Each problem as `<package path>: <why>`; none means the lockfile passes. */
export function lockfileProblems(lock: unknown): string[] {
  if (!lock || typeof lock !== 'object') return ['not a lockfile'];
  const { lockfileVersion, packages } = lock as { lockfileVersion?: unknown; packages?: unknown };
  if (lockfileVersion !== 2 && lockfileVersion !== 3) return [`lockfileVersion ${String(lockfileVersion)}: only 2 or 3 list every package`];
  if (!packages || typeof packages !== 'object') return ['no packages list'];
  const problems: string[] = [];
  for (const [path, raw] of Object.entries(packages as Record<string, Entry>)) {
    if (path === '') continue; // the project itself
    const entry = (raw ?? {}) as Entry;
    const at = path.lastIndexOf('node_modules/');
    if (at < 0) {
      problems.push(`${path}: not a package under node_modules`);
      continue;
    }
    if (entry.link) {
      problems.push(`${path}: a link to a local folder, not a registry package`);
      continue;
    }
    if (entry.inBundle === true) continue;
    const name = typeof entry.name === 'string' ? entry.name : path.slice(at + 'node_modules/'.length);
    if (typeof entry.resolved !== 'string') problems.push(`${path}: no resolved URL`);
    else if (!entry.resolved.startsWith(`${REGISTRY}/${name}/-/`)) problems.push(`${path}: resolved ${entry.resolved} is not ${name} on ${REGISTRY}`);
    if (typeof entry.integrity !== 'string' || !/^sha512-[A-Za-z0-9+/]+=*$/.test(entry.integrity)) problems.push(`${path}: integrity is not a sha512 hash`);
  }
  return problems;
}
