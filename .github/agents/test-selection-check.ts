// ci.yml's "What to test?" step (#792). Run from main's copy of the rules
// (.main-rules/.github/agents), in the pull request's merge checkout (fetched
// 2 deep, so HEAD^1 is main): reads the changed paths with git, asks
// test-selection.ts what to run, and writes to $GITHUB_OUTPUT:
//
//   mode=full            every test, in the 3 shards (the default on any doubt)
//   mode=list site=true|false browser=true|false count=<lines>
//                        only the list in $SELECTION_FILE (a Playwright
//                        --test-list), in shard 1; site=false runs it with no
//                        site build (NO_WEB_SERVER=1), browser=false installs
//                        no browser
//
// Any error means mode=full. No GitHub API call.
//
//   SELECTION_FILE=/tmp/selected.txt node .github/agents/test-selection-check.ts

import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const out: Record<string, string> = { mode: 'full' };
const summary: string[] = ['### What to test (#792)', ''];
try {
  // Loaded inside the try, so a missing or broken rule file means the full run too.
  const { parseNameStatus, selectTests, testList } = await import('./test-selection.ts');
  const listFile = process.env.SELECTION_FILE;
  if (!listFile) throw new Error('SELECTION_FILE is required');
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const changed = parseNameStatus(git('diff', '--name-status', '-M', 'HEAD^1', 'HEAD'));
  const files = git('ls-files', '-z').split('\0').filter(Boolean);
  const read = (path: string) => {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return null;
    }
  };
  const selection = selectTests(changed, { files, read });
  console.log(`${changed.length} changed path(s):`);
  for (const c of changed) console.log(`  ${c.previous ? `${c.previous} -> ` : ''}${c.path}${c.deleted ? ' (deleted)' : ''}`);
  for (const r of selection.reasons) console.log(`- ${r}`);
  summary.push(...selection.reasons.map((r) => `- ${r}`), '');
  if (selection.mode === 'list') {
    const list = testList(selection);
    writeFileSync(listFile, list);
    const count = list.split('\n').filter(Boolean).length;
    Object.assign(out, { mode: 'list', site: String(selection.site), browser: String(selection.browser), count: String(count) });
    const what = count ? `Only the touched tests ran${selection.site ? '' : selection.browser ? ', with no site build' : ', with no site build or browser'}:` : 'No test is touched, so none ran.';
    console.log(what);
    console.log(list);
    summary.push(what, '', ...(count ? ['```', list.trim(), '```'] : []));
  } else {
    summary.push('The full suite ran, in 3 shards.');
  }
} catch (e) {
  out.mode = 'full';
  console.log(`::warning::Couldn't tell which tests this pull request touches, so everything runs: ${(e as Error).message}`);
  summary.push(`Couldn't tell which tests this pull request touches, so the full suite ran: ${(e as Error).message}`);
}
console.log(`mode=${out.mode}`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(out).map(([k, v]) => `${k}=${v}\n`).join(''));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
