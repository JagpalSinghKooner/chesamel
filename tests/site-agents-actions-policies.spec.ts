import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';

// #264: GitHub blocks `pull_request_target` on public repositories unless a
// repository Actions policy allows it (enforced from 2 Dec 2026). Our policies
// are copied in .github/actions-policies.json, each the body of
// POST /repos/{owner}/{repo}/actions/policies. A `restrict_action_events` rule
// lets its workflow run on the listed events only, so a trigger added to the
// workflow but not to its policy is silently blocked (`startup_failure`).
// Change a workflow's `on:` and its policy together, then update the policy on
// GitHub (PUT .../actions/policies/{id}) when the pull request merges.

type Policy = {
  name: string;
  enforcement: string;
  conditions: { workflow_path: { include: string[]; exclude: string[] } };
  rules: { type: string; parameters: { allowed_events: string[] } }[];
};

const policies: Policy[] = JSON.parse(readFileSync('.github/actions-policies.json', 'utf8'));
const triggers = (path: string) => {
  // `on` parses as the key "on" in YAML 1.2 (the yaml package's default).
  const on = parse(readFileSync(path, 'utf8')).on;
  return Object.keys(typeof on === 'string' ? { [on]: null } : Array.isArray(on) ? Object.fromEntries(on.map((e) => [e, null])) : on).sort();
};

test('actions policies: every workflow on pull_request_target has exactly one policy', () => {
  const usesPrt = readdirSync('.github/workflows')
    .filter((f) => f.endsWith('.yml'))
    .map((f) => `.github/workflows/${f}`)
    .filter((p) => triggers(p).includes('pull_request_target'));
  expect(usesPrt.length).toBeGreaterThan(0);
  for (const path of usesPrt) {
    expect(policies.filter((p) => p.conditions.workflow_path.include.includes(path)), path).toHaveLength(1);
  }
});

for (const policy of policies) {
  test(`actions policies: ${policy.name} allows exactly its workflow's triggers`, () => {
    expect(policy.enforcement).toBe('active');
    expect(policy.conditions.workflow_path.include).toHaveLength(1);
    expect(policy.rules).toHaveLength(1);
    expect(policy.rules[0].type).toBe('restrict_action_events');
    const [path] = policy.conditions.workflow_path.include;
    expect([...policy.rules[0].parameters.allowed_events].sort()).toEqual(triggers(path));
  });
}
