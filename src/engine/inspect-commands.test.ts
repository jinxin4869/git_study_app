import { describe, expect, it } from 'vitest';
import { inspectCommand } from './inspect-commands';
import { GitEngine } from './git-simulator';
import { scenarios } from './scenarios';

/** Frozen objects throw on any write in strict mode, so a mutation anywhere in the state fails the test. */
const freeze = <T,>(value: T): T => {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};
const commands: [string, string[]][] = [
  ['status', []], ['status', ['--ignored']], ['log', ['--oneline', '--graph', '--all']], ['log', ['--grep', 'fix']],
  ['show', []], ['diff', []], ['diff', ['--cached', '--name-only']], ['reflog', []], ['blame', ['README.md']],
];

describe('read-only commands', () => {
  it('never change the state they inspect, in every lesson starting state', () => {
    for (const scenario of scenarios) {
      const state = freeze(new GitEngine(scenario.initialState).getState());
      for (const [command, args] of commands) expect(() => inspectCommand(state, command, args), `${scenario.id}: git ${command} ${args.join(' ')}`).not.toThrow();
    }
  });

  it('leaves every other command to the engine', () => {
    expect(inspectCommand(new GitEngine().getState(), 'commit', ['-m', 'message'])).toBeUndefined();
  });
});

describe('engine fast path for read-only commands', () => {
  const engine = () => new GitEngine(scenarios.find(scenario => scenario.id === 'remote-pull')!.initialState);
  const revision = (target: GitEngine) => (target as unknown as { revision: number }).revision;

  it('keeps the revision and returns no snapshot for every read-only form', () => {
    const target = engine();
    const before = JSON.stringify(target.getState());
    for (const command of ['git status', 'git log --oneline', 'git diff --cached', 'git show', 'git reflog', 'git help', 'git status --help', 'help', 'ls']) {
      const result = target.execute(command);
      expect(result.newState, command).toBeUndefined();
      expect(revision(target), command).toBe(0);
    }
    expect(JSON.stringify(target.getState())).toBe(before);
  });

  it('still returns a detached snapshot after a state-changing command', () => {
    const target = engine();
    const result = target.execute('git branch topic');
    expect(revision(target)).toBe(1);
    result.newState!.branches.topic = 'changed';
    expect(target.getState().branches.topic).not.toBe('changed');
  });
});
