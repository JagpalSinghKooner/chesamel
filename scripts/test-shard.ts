// Picks one CI shard's tests round-robin (#164 Q4): every test in list order,
// test k going to shard (k mod total) + 1, written as a Playwright --test-list
// file. Playwright's own --shard cuts the list into contiguous slices, so one
// shard got every slow page file (10.3 minutes against 1.6); round-robin
// spreads each file over all shards.
//
//   node scripts/test-shard.ts <shard> <total> <out-file>
//
// Exits 1 when it can't write a list that runs every test (listing failed, or
// a title Playwright's test-list format can't express); ci.yml then falls back
// to --shard=<shard>/<total>. A title that is a prefix of another only makes a
// test run twice, never not at all.

import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** A test as Playwright's --list --reporter=json gives it. */
export interface ListedTest {
  project: string;
  /** Relative to testDir, as --test-list wants it. */
  file: string;
  /** Describe titles, then the test's own title. */
  titles: string[];
}

interface JsonSuite {
  title: string;
  file?: string;
  suites?: JsonSuite[];
  specs?: { title: string; file: string; tests: { projectName: string }[] }[];
}

/** Every test in the JSON report's order, one entry per project. */
export function listedTests(report: { suites: JsonSuite[] }): ListedTest[] {
  const out: ListedTest[] = [];
  const walk = (suite: JsonSuite, describes: string[]) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests) out.push({ project: t.projectName, file: spec.file, titles: [...describes, spec.title] });
    }
    for (const child of suite.suites ?? []) walk(child, [...describes, child.title]);
  };
  // The top suites are the files; their titles are not part of a test's path.
  for (const file of report.suites) walk(file, []);
  return out;
}

/** A --test-list line, or null when the format can't express the test. */
export function testListLine(t: ListedTest): string | null {
  const parts = [t.file, ...t.titles];
  if (parts.some((p) => !p.trim() || p !== p.trim() || p.includes('›'))) return null;
  // A line starting with "#" is a comment; one starting with "[" names a project.
  if (/^[#[]/.test(t.file)) return null;
  return [`[${t.project}]`, ...parts].join(' › ');
}

/** Shard `shard` of `total` (1-based): every test whose index mod total is shard - 1. */
export function roundRobin<T>(tests: readonly T[], shard: number, total: number): T[] {
  if (!Number.isInteger(total) || total < 1 || !Number.isInteger(shard) || shard < 1 || shard > total) {
    throw new Error(`Shard ${shard} of ${total} is not a shard`);
  }
  return tests.filter((_, k) => k % total === shard - 1);
}

/** This shard's --test-list file content, or an error saying why there's none. */
export function shardList(tests: readonly ListedTest[], shard: number, total: number): string {
  if (!tests.length) throw new Error('Playwright listed no tests');
  const lines = tests.map((t) => {
    const line = testListLine(t);
    if (line === null) throw new Error(`A test title --test-list can't express: ${[t.file, ...t.titles].join(' > ')}`);
    return line;
  });
  return roundRobin(lines, shard, total).join('\n') + '\n';
}

function main() {
  const [shard, total, outFile] = process.argv.slice(2);
  if (!outFile) throw new Error('Usage: node scripts/test-shard.ts <shard> <total> <out-file>');
  const listing = spawnSync('npx', ['playwright', 'test', '--list', '--reporter=json'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (listing.status !== 0) throw new Error(`playwright --list exited ${listing.status}: ${listing.stderr}`);
  const tests = listedTests(JSON.parse(listing.stdout));
  const list = shardList(tests, Number(shard), Number(total));
  writeFileSync(outFile, list);
  console.log(`Shard ${shard} of ${total}: ${list.trim().split('\n').length} of ${tests.length} tests, round-robin`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(`::warning::${(e as Error).message}`);
    process.exit(1);
  }
}
