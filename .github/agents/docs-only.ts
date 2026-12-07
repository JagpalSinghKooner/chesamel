// Docs only (#132): a pull request whose changes can't touch the site gets
// `Build and test` and `URL parity on Preview` green at once, and the Reviewer
// skips its browser install. The required checks still run and report; only
// their slow steps are skipped (a path filter would leave them "Expected" and
// block the merge).
//
// Pure rules, no GitHub client, so the tests import this file directly.
// ci.yml runs it through docs-only-check.ts; review.yml's gate imports it.

/** One entry of GET /pulls/{n}/files. A rename carries its old path too. */
export interface ChangedFile {
  filename: string;
  previous_filename?: string;
}

/**
 * Folders whose Markdown still reaches the site or the engine (#132 Q1, Q5):
 * `src/` builds pages (src/content/**), `public/` is copied into the built site
 * as is, and `.github/` holds the agents' prompts (.github/agents/*.md).
 */
export const NOT_DOCS = ['src/', 'public/', '.github/'] as const;

/** A path that is docs: a `.md` file outside src/, public/ and .github/. */
export function isDocsPath(path: string): boolean {
  if (!path.endsWith('.md')) return false;
  if (path.startsWith('/') || path.split('/').includes('..')) return false;
  return !NOT_DOCS.some((dir) => path.startsWith(dir));
}

/**
 * True only when every changed path, old and new, is docs. Fails closed: no
 * files, or a list shorter than the pull request's `changed_files` (the files
 * API stops at 3000), means the full run.
 */
export function isDocsOnly(files: readonly ChangedFile[], changedFiles: number): boolean {
  if (!files.length || files.length !== changedFiles) return false;
  return files.every((f) => isDocsPath(f.filename) && (f.previous_filename === undefined || isDocsPath(f.previous_filename)));
}

/**
 * #790: the changed files from `git diff --name-status -z -M <base> <merge>`,
 * so CI's "Docs only?" spends no call on the job token. A rename or copy
 * (`R…`, `C…`) carries its old path, as the files API does.
 */
export function changedFilesFromNameStatus(z: string): ChangedFile[] {
  const parts = z.split('\0');
  const files: ChangedFile[] = [];
  for (let i = 0; i < parts.length && parts[i] !== ''; ) {
    const status = parts[i++];
    if (/^[RC]/.test(status)) {
      files.push({ previous_filename: parts[i], filename: parts[i + 1] });
      i += 2;
    } else {
      files.push({ filename: parts[i++] });
    }
  }
  return files;
}
