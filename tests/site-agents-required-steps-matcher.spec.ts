import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { blockedSteps, requiredSteps, runsCommand, withoutQuotedText } from '../.github/agents/required-steps';

// A Required command counts only where it really runs (#360). #340's run
// (47415033632), #357's (47421720494) and #370's (47447437508) stopped with
// `needs-human` because a refused `python3 - <<'EOF'` edit quoted
// `node scripts/measure-live/measure.mjs …` in its body, and the old matcher
// found the command's key anywhere in the Bash string.

const REFUSAL = "Claude requested permissions to use Bash, but you haven't granted it yet.";
const MEASURE = 'node scripts/measure-live/measure.mjs <paths>';
const dev = requiredSteps('developer');

type Msg = Record<string, unknown>;
let ids = 0;
function bash(command: string, outcome: 'refused' | 'ok'): { msgs: Msg[]; denial?: Msg } {
  const id = `toolu_m${++ids}`;
  return {
    msgs: [
      { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: outcome !== 'ok', content: outcome === 'ok' ? 'Wrote 4 files' : REFUSAL }] } },
    ],
    denial: outcome === 'refused' ? { tool_name: 'Bash', tool_use_id: id, tool_input: { command } } : undefined,
  };
}
function run(calls: ReturnType<typeof bash>[]): string {
  return JSON.stringify([
    { type: 'system', subtype: 'init' },
    ...calls.flatMap((c) => c.msgs),
    { type: 'result', subtype: 'success', num_turns: 9, result: 'Opened the pull request.', permission_denials: calls.flatMap((c) => (c.denial ? [c.denial] : [])) },
  ]);
}

// #340's refused command, shortened: a heredoc whose body quotes the measurement command.
const HEREDOC = [
  "python3 - <<'EOF'",
  "p = 'docs/changes-from-live.md'",
  "s = open(p).read()",
  "s = s.replace('old', 'Measured with `node scripts/measure-live/measure.mjs /careers/account-director/`')",
  "open(p, 'w').write(s)",
  'EOF',
].join('\n');

test.describe('a Required command quoted, not run, never marks its step blocked', () => {
  test("#340's case: a refused heredoc edit after the measurement ran", () => {
    const calls = [bash('node scripts/measure-live/measure.mjs /careers/account-director/', 'ok'), bash(HEREDOC, 'refused')];
    expect(blockedSteps(run(calls), dev)).toEqual([]);
  });

  test('a refused heredoc mentioning a Required command that never ran: still not that step', () => {
    expect(blockedSteps(run([bash(HEREDOC, 'refused')]), dev)).toEqual([]);
  });

  test('heredoc bodies: every form, and the command after the closing word still counts', () => {
    for (const open of ["<<'EOF'", '<<"EOF"', '<<EOF', '<< EOF']) {
      expect(runsCommand(`cat ${open}\nnode scripts/measure-live/measure.mjs /a/\nEOF`, MEASURE)).toBe(false);
    }
    expect(runsCommand("cat <<-'EOF'\n\tnode scripts/measure-live/measure.mjs /a/\n\tEOF", MEASURE)).toBe(false);
    expect(runsCommand("cat <<'EOF' > x\nnode scripts/measure-live/measure.mjs\nEOF\nnode scripts/measure-live/measure.mjs /a/", MEASURE)).toBe(true);
  });

  test('quoted strings and comments', () => {
    expect(runsCommand(`python3 -c "print('node scripts/measure-live/measure.mjs /a/')"`, MEASURE)).toBe(false);
    expect(runsCommand(`echo 'node scripts/measure-live/measure.mjs /a/ && npm run check'`, MEASURE)).toBe(false);
    expect(runsCommand(`echo 'x' && npm run check`, 'npm run check')).toBe(true);
    expect(runsCommand(`git commit -m "Run npm run check; node scripts/measure-live/measure.mjs"`, 'npm run check')).toBe(false);
    expect(runsCommand(`git commit -m "Run npm run check; node scripts/measure-live/measure.mjs"`, MEASURE)).toBe(false);
    expect(runsCommand('ls # then node scripts/measure-live/measure.mjs /a/', MEASURE)).toBe(false);
  });

  test('a mention as an argument, not at a command start', () => {
    expect(runsCommand('grep -n measure-live/measure.mjs .github/agents/run-developer.md', MEASURE)).toBe(false);
    expect(runsCommand('cat scripts/measure-live/measure.mjs', MEASURE)).toBe(false);
    expect(runsCommand('echo npm run check', 'npm run check')).toBe(false);
  });

  test('withoutQuotedText keeps the commands and drops the rest', () => {
    expect(withoutQuotedText(HEREDOC)).toBe("python3 - <<'   '");
    expect(withoutQuotedText('echo "a \\" b" && ls')).toBe('echo "      " && ls');
  });
});

test.describe('a refused command that really runs a Required command still marks it blocked', () => {
  test('at the start, after ; && || | & ( or a newline, and with NAME=value in front', () => {
    for (const line of [
      'node scripts/measure-live/measure.mjs /a/',
      'cd site && node scripts/measure-live/measure.mjs /a/',
      'false || node scripts/measure-live/measure.mjs /a/',
      'ls; node scripts/measure-live/measure.mjs /a/',
      'true | node scripts/measure-live/measure.mjs /a/',
      'sleep 1 & node scripts/measure-live/measure.mjs /a/',
      '(cd site && node scripts/measure-live/measure.mjs /a/)',
      'ls\nnode scripts/measure-live/measure.mjs /a/',
      'BASE=https://chesamel.pages.dev node scripts/measure-live/measure.mjs /a/',
      'node tools/scripts/measure-live/measure.mjs --base=https://x.chesamel.pages.dev --tag=preview /',
      'node scripts/measure-live/measure.mjs "/who we are/"',
    ]) expect(runsCommand(line, MEASURE), line).toBe(true);
  });

  test('blockedSteps: the refused real run, never run again, is the measurement table', () => {
    const blocked = blockedSteps(run([bash('BASE=https://chesamel.com node scripts/measure-live/measure.mjs /a/', 'refused')]), dev);
    expect(blocked.map((b) => b.step)).toEqual(['The measurement table']);
  });

  test('a successful run inside a heredoc never recovers a refused step', () => {
    const calls = [bash('node scripts/measure-live/measure.mjs /a/', 'refused'), bash("cat <<'EOF'\nnode scripts/measure-live/measure.mjs /a/\nEOF", 'ok')];
    expect(blockedSteps(run(calls), dev).map((b) => b.step)).toEqual(['The measurement table']);
  });
});

test('each pull-request Role edits files with the Edit tool, never a python heredoc (#360)', () => {
  for (const role of ['developer', 'content-writer', 'seo-specialist', 'harness-developer']) {
    const text = readFileSync(`.github/agents/run-${role}.md`, 'utf8');
    expect(text, role).toContain('Editing files, with the Edit or Write tool only, never a `python3 -` heredoc or other inline script');
  }
});
