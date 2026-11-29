import { describe, expect, it } from 'vitest';
import { inspectCommand, READ_ONLY_COMMANDS } from './inspect-commands';
import { advancedCommand } from './advanced-simulator';
import { supportedCommands } from './command-input';
import type { GitState } from '@/types/git';
import { GitEngine } from './git-simulator';
import { scenarios } from './scenarios';
import { checkGoal } from './goal-checker';

/** Frozen objects throw on any write in strict mode, so a mutation anywhere in the state fails the test. */
const freeze = <T,>(value: T): T => {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};
const commands: [string, string[]][] = [
  ['status', []], ['status', ['--ignored']], ['log', ['--oneline', '--graph', '--all']], ['log', ['--grep', 'fix']],
  ['show', []], ['diff', []], ['diff', ['--cached', '--name-only']], ['reflog', []], ['blame', ['README.md']], ['grep', ['-n', '-i', 'todo']], ['range-diff', ['main', 'feature-old', 'feature']],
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

describe('the read-only list matches what the engine treats as read-only', () => {
  const unexpected = '予期しないエラー';
  const internal = (engine: GitEngine) => (engine as unknown as { state: GitState }).state;
  const forms = ['git status', 'git status --ignored', 'git log', 'git log --oneline --graph --all', 'git log --grep x', 'git log -- app.ts', 'git show', 'git show HEAD', 'git show HEAD:app.ts', 'git diff', 'git diff --cached', 'git diff HEAD', 'git diff --name-only', 'git blame app.ts', 'git reflog', 'git help', 'git help status', 'git status --help', 'help', 'ls'];

  it('runs every read-only form through execute against frozen state in every lesson', () => {
    for (const scenario of scenarios) {
      const engine = new GitEngine(scenario.initialState);
      freeze(internal(engine));
      for (const command of forms) expect(engine.execute(command).message, `${scenario.id}: ${command}`).not.toContain(unexpected);
    }
  });

  it('keeps a frozen state during a partial-staging session too', () => {
    const scenario = scenarios.find(item => item.solution?.some(step => step.startsWith('git add -p')))!;
    const engine = new GitEngine(scenario.initialState);
    expect(engine.execute(scenario.solution!.find(step => step.startsWith('git add -p'))!).success).toBe(true);
    freeze(internal(engine));
    expect(engine.execute('git status').message).not.toContain(unexpected);
  });

  it('lists exactly the commands inspectCommand handles, none of which advancedCommand claims', () => {
    const state = new GitEngine().getState();
    for (const command of supportedCommands) {
      expect(inspectCommand(state, command, []) !== undefined, command).toBe(READ_ONLY_COMMANDS.has(command));
      if (READ_ONLY_COMMANDS.has(command)) expect(advancedCommand(cloneState(state), command, []), command).toBeUndefined();
    }
  });

  it('gives public calls outside execute their own copy of the state', () => {
    const conflicted = new GitEngine(scenarios.find(item => item.id === 'level-7-1')!.initialState);
    conflicted.execute('git merge feature');
    const resolved = conflicted.resolveConflict(conflicted.openConflictResolution('index.html')!, 'fixed');
    resolved.newState!.workingDirectory['index.html'] = 'tampered';
    expect(conflicted.getState().workingDirectory['index.html']).toBe('fixed');

    const rebasing = new GitEngine(scenarios.find(item => item.id === 'interactive-squash')!.initialState);
    rebasing.execute('git rebase -i HEAD~2');
    const todo = rebasing.setRebaseTodo('pick c2\nsquash c3');
    todo.newState!.operation!.todo = 'tampered';
    expect(rebasing.getState().operation!.todo).toBe('pick c2\nsquash c3');
  });
});
const cloneState = (state: GitState) => JSON.parse(JSON.stringify(state)) as GitState;

describe('git grep', () => {
  const state = () => new GitEngine(scenarios.find(item => item.id === 'history-grep')!.initialState).getState();
  const grep = (...args: string[]) => inspectCommand(state(), 'grep', args)!;

  it('lists matching lines of tracked files in path order, with line numbers on -n', () => {
    expect(grep('TODO').message).toBe('README.md:TODO: write examples\napp.ts:// TODO: handle errors');
    expect(grep('-n', 'TODO').message).toBe('README.md:2:TODO: write examples\napp.ts:2:// TODO: handle errors');
  });

  it('ignores case on -i, names files only on -l and limits to the paths after --', () => {
    expect(grep('-i', 'usage').message).toBe('README.md:Usage');
    expect(grep('-l', 'TODO').message).toBe('README.md\napp.ts');
    expect(grep('TODO', '--', 'app.ts').message).toBe('app.ts:// TODO: handle errors');
    expect(grep('TODO', '--', './app.ts').message).toBe('app.ts:// TODO: handle errors');
    expect(grep('-l', 'TODO', '--', '.').message).toBe('README.md\napp.ts');
  });

  it('meets the lesson goal however the search word is quoted', () => {
    const lesson = scenarios.find(item => item.id === 'history-grep')!;
    for (const command of ['git grep -n TODO', 'git grep -n "TODO"', "git  grep -n 'TODO'"]) expect(checkGoal(state(), lesson, command), command).toBe(true);
    expect(checkGoal(state(), lesson, 'git grep TODO')).toBe(false);
  });

  it('skips untracked files and reports no match as an unsuccessful search', () => {
    const engine = new GitEngine(state());
    engine.execute('echo "TODO later" > draft.txt');
    expect(engine.execute('git grep later')).toMatchObject({ success: false, message: '一致する行はありません。' });
    expect(grep('-n')).toMatchObject({ success: false });
  });
});

describe('git range-diff', () => {
  const engine = () => new GitEngine(scenarios.find(item => item.id === 'history-range-diff')!.initialState);

  it('marks a commit with the same change as = and a changed one as ! with the difference', () => {
    expect(engine().execute('git range-diff main feature-old feature').message).toBe([
      '1:  r2      = 1:  n2      Handle empty input',
      '2:  r3      ! 2:  n3      Trim output',
      '    -+parse(input ?? "").trim()',
      '    ++parse(input ?? "").trimEnd()',
    ].join('\n'));
  });

  it('accepts two ranges, and shows commits only in one series as removed or added', () => {
    const git = engine();
    expect(git.execute('git range-diff main..feature-old main..feature').message).toContain('2:  r3      ! 2:  n3      Trim output');
    // r1..feature-old is r2 r3; r4..feature is n2 n3, so only the subjects pair them.
    expect(git.execute('git range-diff r2..feature-old main..feature').message).toBe([
      '-:  ------- > 1:  n2      Handle empty input',
      '1:  r3      ! 2:  n3      Trim output',
      '    -+parse(input ?? "").trim()',
      '    ++parse(input ?? "").trimEnd()',
    ].join('\n'));
  });

  it('shows a reworded commit as changed, leaves merges out, and accepts both lesson forms', async () => {
    const { checkGoal } = await import('./goal-checker');
    const state = engine().getState();
    state.commits.n2 = { ...state.commits.n2, message: 'Handle an empty input' };
    state.commits.m1 = { ...state.commits.n3, id: 'm1', message: 'Merge main', parents: ['n3', 'r4'] };
    state.branches.feature = 'm1';
    const git = new GitEngine(state);
    expect(git.execute('git range-diff main feature-old feature').message.split('\n').slice(0, 4)).toEqual([
      '1:  r2      ! 1:  n2      Handle an empty input',
      '    ## Commit message ##',
      '    -Handle empty input',
      '    +Handle an empty input',
    ]);
    expect(git.execute('git range-diff main feature-old feature').message).not.toContain('Merge main');
    const lesson = scenarios.find(item => item.id === 'history-range-diff')!;
    for (const command of ['git range-diff main feature-old feature', 'git range-diff main..feature-old main..feature']) expect(checkGoal(engine().getState(), lesson, command), command).toBe(true);
  });

  it('refuses A...B and unknown revisions', () => {
    expect(engine().execute('git range-diff feature-old...feature').success).toBe(false);
    expect(engine().execute('git range-diff main nothing feature').success).toBe(false);
  });
});
