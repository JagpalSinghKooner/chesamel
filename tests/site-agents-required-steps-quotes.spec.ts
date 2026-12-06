import { test, expect } from '@playwright/test';
import { runsCommand, withoutQuotedText } from '../.github/agents/required-steps';

// Two edge cases of #360's rule ("never inside a heredoc body or a quoted
// string"), noted by `Agent review` on PR #423 and settled on #429: a quoted
// string that spans lines, and a heredoc opener that sits inside quotes or is
// a `<<<` here-string.

const MEASURE = 'node scripts/measure-live/measure.mjs <paths>';
const CHECK = 'npm run check';

test.describe('a quoted string across lines (#429)', () => {
  test('a line inside a multi-line quote that starts with a Required command is not a run', () => {
    const commit = ['git commit -m "Measure the hero', 'node scripts/measure-live/measure.mjs /careers/', 'npm run check passes (#429)"'].join('\n');
    expect(runsCommand(commit, MEASURE)).toBe(false);
    expect(runsCommand(commit, CHECK)).toBe(false);
    const body = ["gh pr create --body 'Checks:", 'npm run check', "node scripts/measure-live/measure.mjs /a/'"].join('\n');
    expect(runsCommand(body, CHECK)).toBe(false);
    expect(runsCommand(body, MEASURE)).toBe(false);
  });

  test('a real command after the closing quote still counts', () => {
    expect(runsCommand('git commit -m "First line\nsecond line" && npm run check', CHECK)).toBe(true);
    expect(runsCommand("gh pr create --body 'a\nb'; node scripts/measure-live/measure.mjs /a/", MEASURE)).toBe(true);
    expect(runsCommand('echo "a\nb"\nnpm run check', CHECK)).toBe(true);
  });

  test('a backslash-escaped quote inside the string does not close it', () => {
    expect(runsCommand('git commit -m "say \\"hi\\"\nnpm run check" && ls', CHECK)).toBe(false);
  });

  test('withoutQuotedText blanks every line inside the quote and keeps the rest', () => {
    expect(withoutQuotedText('git commit -m "ab\nnpm run check\ncd" && npm run check')).toBe(
      'git commit -m "  \n             \n  " && npm run check',
    );
  });
});

test.describe('heredoc openers only outside quotes, never <<< (#429)', () => {
  test('<<EOF inside quotes hides no later line', () => {
    expect(runsCommand('git commit -m "handle <<EOF"\nnpm run check', CHECK)).toBe(true);
    expect(runsCommand("echo 'cat <<-END' && node scripts/measure-live/measure.mjs /a/", MEASURE)).toBe(true);
    expect(runsCommand('git commit -m "handle <<EOF"\nls\nnpm run check\nEOF', CHECK)).toBe(true);
  });

  test('a <<< here-string opens no heredoc', () => {
    expect(runsCommand('cat <<<"word"\nnpm run check', CHECK)).toBe(true);
    expect(runsCommand('grep x <<< word\nnode scripts/measure-live/measure.mjs /a/', MEASURE)).toBe(true);
    expect(runsCommand("tr a b <<<'EOF'\nnpm run check\nEOF", CHECK)).toBe(true);
  });

  test('a real heredoc still hides its body, after a quote on the same line too', () => {
    expect(runsCommand('cat "a b" <<EOF\nnpm run check\nEOF', CHECK)).toBe(false);
    expect(runsCommand("cat <<'EOF'\nnpm run check\nEOF\nnpm run check", CHECK)).toBe(true);
    expect(runsCommand('git commit -m "x\ny" && cat <<EOF\nnpm run check\nEOF', CHECK)).toBe(false);
  });
});
