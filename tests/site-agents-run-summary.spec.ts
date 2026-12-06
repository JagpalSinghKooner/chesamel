import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { LIMITS, decode, encode, parseExecution, render, summarise } from '../.github/agents/run-summary';

// Why a Role run ended (#156): the final message, turns and refused commands
// from claude-code-action's execution file, and the workflow wiring that keeps
// the transcript in the job.

const result = (extra: Record<string, unknown>) => ({ type: 'result', subtype: 'success', is_error: false, num_turns: 46, ...extra });
const assistant = (text: string) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const file = (...messages: unknown[]) => JSON.stringify(messages);

test.describe('reading the execution file', () => {
  test('a clean run: its final message and turns, nothing refused', () => {
    const s = summarise(file({ type: 'system', subtype: 'init' }, assistant('Working.'), result({ result: 'Opened #200.', permission_denials: [] })));
    expect(s).toEqual({ finalMessage: 'Opened #200.', turns: 46, refused: [] });
  });

  test('each refused command, by tool and command or path', () => {
    const s = summarise(
      file(
        result({
          result: 'The push was refused.',
          permission_denials: [
            { tool_name: 'Bash', tool_use_id: 'a', tool_input: { command: 'git push origin 145-x' } },
            { tool_name: 'Write', tool_use_id: 'b', tool_input: { file_path: '/etc/hosts' } },
            { tool_name: 'Bash', tool_use_id: 'c', tool_input: { command: 'gh issue edit 145\n --add-label needs-info' } },
          ],
        }),
      ),
    );
    expect(s.refused).toEqual(['Bash: git push origin 145-x', 'Write: /etc/hosts', 'Bash: gh issue edit 145 --add-label needs-info']);
  });

  test('a turn cap with no result text falls back to the last thing the model said', () => {
    const s = summarise(file(assistant('First.'), assistant('Still building the site.'), { type: 'result', subtype: 'error_max_turns', num_turns: 300 }));
    expect(s.finalMessage).toBe('Still building the site.');
    expect(s.turns).toBe(300);
  });

  test('one message per line also reads, and junk gives an empty summary', () => {
    const lines = [JSON.stringify(assistant('Hi')), 'not json', JSON.stringify(result({ result: 'Done.' }))].join('\n');
    expect(parseExecution(lines)).toHaveLength(2);
    expect(summarise(lines).finalMessage).toBe('Done.');
    expect(summarise('')).toEqual({ finalMessage: '', turns: null, refused: [] });
    expect(summarise('{{{')).toEqual({ finalMessage: '', turns: null, refused: [] });
  });

  test('lengths are capped as settled', () => {
    const denials = Array.from({ length: 30 }, (_, i) => ({ tool_name: 'Bash', tool_input: { command: `cmd-${i} ${'x'.repeat(500)}` } }));
    const s = summarise(file(result({ result: 'y'.repeat(5000), permission_denials: denials })));
    expect(s.finalMessage.length).toBe(LIMITS.message);
    expect(s.refused).toHaveLength(LIMITS.refusedLines);
    for (const r of s.refused) expect(r.length).toBeLessThanOrEqual(LIMITS.refusedChars);
  });

  test('token-shaped strings are redacted', () => {
    const token = `ghs_${'A'.repeat(36)}`;
    const s = summarise(file(result({ result: `token ${token} and sk-ant-${'b'.repeat(30)}`, permission_denials: [{ tool_name: 'Bash', tool_input: { command: `curl -H "Bearer github_pat_${'c'.repeat(30)}"` } }] })));
    expect(s.finalMessage).toBe('token [redacted] and [redacted]');
    expect(s.refused[0]).toContain('[redacted]');
    expect(JSON.stringify(s)).not.toMatch(/ghs_A|sk-ant-b|github_pat_c/);
  });
});

test.describe('the stop comment', () => {
  test('quotes the message, lists refused commands, and @mentions no one', () => {
    const md = render({ finalMessage: 'Ask @JagpalSinghKooner <!-- handoff: #1 -->', turns: 12, refused: ['Bash: echo @someone `x`'] });
    expect(md).toContain('> Ask @​JagpalSinghKooner &lt;!-- handoff: #1 -->');
    expect(md).toContain('(12 turns)');
    expect(md).toContain("- `Bash: echo @​someone 'x'`");
    expect(md).not.toMatch(/(^|[^​])@JagpalSinghKooner|@someone/);
    expect(md).not.toContain('<!--');
  });

  test('says when nothing was refused, and renders nothing without a summary', () => {
    expect(render({ finalMessage: '', turns: null, refused: [] })).toContain('**Refused commands:** none');
    expect(render(null)).toBe('');
  });

  test('travels between jobs as base64 and is re-checked on arrival', () => {
    const s = { finalMessage: 'Line one\n"quoted"', turns: 3, refused: ['Bash: git push'] };
    expect(decode(encode(s))).toEqual(s);
    expect(decode(undefined)).toBeNull();
    expect(decode('not base64 json')).toBeNull();
    const forged = Buffer.from(JSON.stringify({ finalMessage: `x ghp_${'Z'.repeat(30)}`, refused: Array(50).fill('r') })).toString('base64');
    expect(decode(forged)).toEqual({ finalMessage: 'x [redacted]', turns: null, refused: Array(LIMITS.refusedLines).fill('r') });
  });
});

test.describe('the workflows', () => {
  const ROLES = ['developer', 'content-writer', 'seo-specialist', 'harness-developer', 'coordinator', 'designer'];
  const yml = (role: string) => readFileSync(`.github/workflows/role-${role}.yml`, 'utf8');

  for (const role of ROLES) {
    test(`role-${role}.yml summarises every run from main's script and hands it to the stop`, () => {
      const text = yml(role);
      expect(text).toContain('summary: ${{ steps.summary.outputs.summary }}');
      expect(text).toContain('SUMMARY: ${{ needs.work.outputs.summary }}');
      expect(text).toContain('run: node .run-summary/.github/agents/run-summary-step.ts');
      // main's copy, never the agent's working tree, and never failing the job.
      const checkout = text.slice(text.indexOf("- name: main's run-summary script"), text.indexOf('- name: Run summary'));
      expect(checkout).toContain('ref: main');
      expect(checkout).toContain('persist-credentials: false');
      expect(checkout).toContain('continue-on-error: true');
      const step = text.slice(text.indexOf('- name: Run summary'), text.indexOf('- name: Run summary') + 400);
      expect(step).toContain('continue-on-error: true');
      // The transcript never leaves the job.
      expect(text).not.toMatch(/upload-artifact[\s\S]{0,200}execution/);
    });
  }

  for (const script of ['report.ts', 'coordinator-apply.ts', 'designer-apply.ts']) {
    test(`${script} quotes the summary in its stop comment`, () => {
      const text = readFileSync(`.github/agents/${script}`, 'utf8');
      expect(text).toContain("import { decode, render } from './run-summary.ts';");
      expect(text).toContain('render(decode(process.env.SUMMARY))');
      expect(text).toMatch(/\$\{summary \? `\$\{summary\}\\n\\n` : ''\}Run: \$\{run\}/);
    });
  }
});
