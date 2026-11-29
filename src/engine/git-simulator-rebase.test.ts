import { describe, it, expect, beforeEach } from 'vitest';
import { GitEngine } from './git-simulator';

describe('GitEngine: rebase', () => {
  let engine: GitEngine;

  beforeEach(() => {
    engine = new GitEngine();
    engine.execute('git init');
  });

  it('should fast-forward if current branch is ancestor of target', () => {
    // c1 (main)
    //  \
    //   c2 (feature) - HEAD
    //
    // rebase main -> fast-forward? No, rebase target is upstream.
    // git rebase <upstream>
    // If I am on feature, and I rebase main.
    // If main is ancestor of feature -> "Current branch is up to date" (or similar, if main hasn't moved)
    
    // Scenario:
    // c1 (main)
    //  \
    //   c2 (feature)
    //
    // switch to main
    // rebase feature -> fast-forward to c2
    
    engine.execute('touch file1.txt');
    engine.execute('git add file1.txt');
    engine.execute('git commit -m "c1"');
    
    engine.execute('git branch feature');
    engine.execute('git checkout feature');
    engine.execute('touch file2.txt');
    engine.execute('git add file2.txt');
    engine.execute('git commit -m "c2"');
    
    engine.execute('git checkout main');
    // main is at c1. feature is at c2. c1 is parent of c2.
    // rebase feature should fast-forward main to c2.
    
    const result = engine.execute('git rebase feature');
    expect(result.success).toBe(true);
    expect(result.message).toContain('Fast-forward');
    
    const state = engine.getState();
    expect(state.branches['main']).toBe(state.branches['feature']);
  });

  it('should rebase commits onto target', () => {
    // c1 (main) -> c2
    //  \
    //   c3 (feature)
    //
    // rebase main (while on feature)
    // Result: c1 -> c2 -> c3'
    
    engine.execute('touch file1.txt');
    engine.execute('git add file1.txt');
    engine.execute('git commit -m "c1"');
    
    engine.execute('git branch feature');
    
    // Create c2 on main
    engine.execute('touch file2.txt');
    engine.execute('git add file2.txt');
    engine.execute('git commit -m "c2"');
    
    // Create c3 on feature
    engine.execute('git checkout feature');
    engine.execute('touch file3.txt');
    engine.execute('git add file3.txt');
    engine.execute('git commit -m "c3"');
    
    // Rebase feature onto main
    const result = engine.execute('git rebase main');
    expect(result.success).toBe(true);
    expect(result.message).toContain('Successfully rebased');
    
    const state = engine.getState();
    const featureHeadId = state.branches['feature'];
    const featureHead = state.commits[featureHeadId];
    
    // featureHead should have parent c2 (main's tip)
    const mainHeadId = state.branches['main'];
    expect(featureHead.parents[0]).toBe(mainHeadId);
    
    // Verify content: should have file1, file2, and file3
    expect(state.workingDirectory['file1.txt']).toBeDefined();
    expect(state.workingDirectory['file2.txt']).toBeDefined();
    expect(state.workingDirectory['file3.txt']).toBeDefined();
  });

  it('should abort on conflict', () => {
    // c1 (main) -> c2 (modifies file1)
    //  \
    //   c3 (feature) (modifies file1 differently)
    
    engine.execute('touch file1.txt');
    engine.execute('echo "base" > file1.txt');
    engine.execute('git add file1.txt');
    engine.execute('git commit -m "c1"');
    
    engine.execute('git branch feature');
    
    // Main modifies file1
    engine.execute('echo "main change" > file1.txt');
    engine.execute('git add file1.txt');
    engine.execute('git commit -m "c2"');
    
    // Feature modifies file1
    engine.execute('git checkout feature');
    engine.execute('echo "feature change" > file1.txt');
    engine.execute('git add file1.txt');
    engine.execute('git commit -m "c3"');
    
    // Rebase
    const result = engine.execute('git rebase main');
    expect(result.success).toBe(false);
    expect(result.message).toContain('Conflict detected');
  });
});

describe('GitEngine: fixup, autosquash and --onto', () => {
  const setup = () => {
    const engine = new GitEngine();
    for (const command of ['git init', 'echo "1" > app.ts', 'git add .', 'git commit -m "Initial"', 'echo "2" > app.ts', 'git add .', 'git commit -m "Feature"', 'echo "docs" > README.md', 'git add .', 'git commit -m "Docs"']) engine.execute(command);
    return engine;
  };
  const messages = (engine: GitEngine) => {
    const state = engine.getState();
    const out: string[] = [];
    for (let id: string | undefined = state.branches[state.HEAD.value]; id; id = state.commits[id].parents[0]) out.push(state.commits[id].message);
    return out;
  };

  it('records a fixup commit from the target subject and rejects mixing it with -m or --amend', () => {
    const engine = setup();
    engine.execute('echo "2 fixed" > app.ts');
    engine.execute('git add app.ts');
    expect(engine.execute('git commit --fixup HEAD~1 -m "other"').success).toBe(false);
    expect(engine.execute('git commit --fixup nowhere').message).toBe('Commit not found.');
    expect(engine.execute('git commit --fixup HEAD~1').success).toBe(true);
    expect(messages(engine)[0]).toBe('fixup! Feature');
  });

  it('places fixes after their target in order and folds them in on --continue', () => {
    const engine = setup();
    for (const [content, target] of [['2 fixed', 'HEAD~1'], ['2 fixed again', 'HEAD~2']]) {
      engine.execute(`echo "${content}" > app.ts`);
      engine.execute('git add app.ts');
      engine.execute(`git commit --fixup ${target}`);
    }
    expect(engine.execute('git rebase --autosquash HEAD~4').success).toBe(false);
    expect(engine.execute('git rebase -i --autosquash HEAD~4').success).toBe(true);
    const todo = engine.getState().operation!.todo!.split('\n').map(line => line.split(' ').slice(0, 1).concat(line.split(' ').slice(2).join(' ')).join(' '));
    expect(todo).toEqual(['pick Feature', 'fixup fixup! Feature', 'fixup fixup! Feature', 'pick Docs']);
    expect(engine.execute('git rebase --continue').success).toBe(true);
    expect(messages(engine)).toEqual(['Docs', 'Feature', 'Initial']);
    expect(engine.getState().workingDirectory['app.ts']).toBe('2 fixed again');
  });

  it('moves only the commits after the old base with --onto and requires the old base', () => {
    const engine = new GitEngine();
    for (const command of ['git init', 'echo "1" > app.ts', 'git add .', 'git commit -m "Initial"', 'git switch -c feature-a', 'echo "try" > experiment.ts', 'git add .', 'git commit -m "Experiment"', 'git switch -c feature-b', 'echo "login" > login.ts', 'git add .', 'git commit -m "Login"']) engine.execute(command);
    const before = engine.getState().branches['feature-b'];
    expect(engine.execute('git rebase --onto main').success).toBe(false);
    expect(engine.execute('git rebase --onto main feature-a').success).toBe(true);
    expect(messages(engine)).toEqual(['Login', 'Initial']);
    expect(engine.getState().workingDirectory['experiment.ts']).toBeUndefined();
    expect(engine.getState().branches['feature-b']).not.toBe(before);
  });
});

describe('GitEngine: autosquash and --onto edge cases', () => {
  const run = (engine: GitEngine, commands: string[]) => commands.forEach(command => engine.execute(command));
  const base = () => {
    const engine = new GitEngine();
    run(engine, ['git init', 'echo "1" > app.ts', 'git add .', 'git commit -m "Initial"', 'echo "2" > app.ts', 'git add .', 'git commit -m "Feature"']);
    return engine;
  };
  const todo = (engine: GitEngine) => engine.getState().operation!.todo!.split('\n').map(line => `${line.split(' ')[0]} ${line.split(' ').slice(2).join(' ')}`);

  it('keeps each todo line to the subject so a message body does not break --continue', () => {
    const engine = base();
    run(engine, ['echo "3" > app.ts', 'git add .', 'git commit -m "squash! Feature" -m "Explain the fix"', 'git rebase -i --autosquash HEAD~2']);
    expect(todo(engine)).toEqual(['pick Feature', 'squash squash! Feature']);
    expect(engine.execute('git rebase --continue').success).toBe(true);
    const state = engine.getState();
    expect(state.commits[state.branches.main].message).toBe('Feature\n\nExplain the fix');
  });

  it('files a nested fixup under the commit it finally names, in the order recorded', () => {
    const engine = base();
    run(engine, ['echo "2a" > app.ts', 'git add .', 'git commit --fixup=HEAD', 'echo "2b" > app.ts', 'git add .', 'git commit --fixup HEAD', 'echo "2c" > app.ts', 'git add .', 'git commit --fixup HEAD~2']);
    expect(engine.getState().commits[engine.getState().branches.main].message).toBe('fixup! Feature');
    run(engine, ['git rebase -i --autosquash HEAD~4']);
    expect(todo(engine)).toEqual(['pick Feature', 'fixup fixup! Feature', 'fixup fixup! fixup! Feature', 'fixup fixup! Feature']);
    expect(engine.execute('git rebase --continue').success).toBe(true);
    expect(engine.getState().workingDirectory['app.ts']).toBe('2c');
  });

  it('leaves the history alone when --onto would not move anything, and accepts --onto=', () => {
    const engine = base();
    run(engine, ['git switch -c feature', 'echo "x" > x.ts', 'git add .', 'git commit -m "X"']);
    const before = engine.getState().branches.feature;
    expect(engine.execute('git rebase --onto main main').message).toBe('Already up to date.');
    expect(engine.getState().branches.feature).toBe(before);
    expect(engine.execute('git rebase --onto=HEAD~2 main').success).toBe(true);
    expect(engine.getState().commits[engine.getState().branches.feature].parents).toEqual([engine.getState().commits[engine.getState().branches.main].parents[0]]);
  });

  it('says Successfully rebased when --onto drops every commit', () => {
    const engine = base();
    run(engine, ['git switch -c feature', 'echo "x" > x.ts', 'git add .', 'git commit -m "X"']);
    // Nothing lies after feature itself, so feature moves back to main and X is dropped, as in real Git.
    expect(engine.execute('git rebase --onto main feature').message).toBe('Successfully rebased.');
    expect(engine.getState().branches.feature).toBe(engine.getState().branches.main);
  });
});
