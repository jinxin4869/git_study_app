import { describe, it, expect, beforeEach } from 'vitest';
import { GitEngine } from './git-simulator';

describe('GitEngine: cherry-pick and revert', () => {
  let engine: GitEngine;

  beforeEach(() => {
    engine = new GitEngine();
    engine.execute('git init');
  });

  describe('cherry-pick', () => {
    it('should apply changes from specified commit onto current branch', () => {
      // c1 -> c2 (main)
      //  \
      //   c3 (feature)
      //
      // Checkout main and cherry-pick c3
      
      engine.execute('touch file1.txt');
      engine.execute('git add file1.txt');
      engine.execute('git commit -m "c1"');
      
      engine.execute('git branch feature');
      
      // c2 on main
      engine.execute('touch file2.txt');
      engine.execute('git add file2.txt');
      engine.execute('git commit -m "c2"');
      
      // c3 on feature
      engine.execute('git checkout feature');
      engine.execute('touch file3.txt');
      engine.execute('git add file3.txt');
      engine.execute('git commit -m "c3"');
      
      const featureHeadId = engine.getState().branches['feature'];
      
      // Checkout main and cherry-pick c3
      engine.execute('git checkout main');
      const result = engine.execute(`git cherry-pick ${featureHeadId}`);
      
      expect(result.success).toBe(true);
      expect(result.message).toContain('c3');
      
      const state = engine.getState();
      // main should now have file1, file2, and file3
      expect(state.workingDirectory['file1.txt']).toBeDefined();
      expect(state.workingDirectory['file2.txt']).toBeDefined();
      expect(state.workingDirectory['file3.txt']).toBeDefined();
    });

    it('should abort on conflict', () => {
      engine.execute('touch file.txt');
      engine.execute('echo "base" > file.txt');
      engine.execute('git add file.txt');
      engine.execute('git commit -m "c1"');
      
      engine.execute('git branch feature');
      
      // Main modifies file
      engine.execute('echo "main" > file.txt');
      engine.execute('git add file.txt');
      engine.execute('git commit -m "c2"');
      
      // Feature modifies file differently
      engine.execute('git checkout feature');
      engine.execute('echo "feature" > file.txt');
      engine.execute('git add file.txt');
      engine.execute('git commit -m "c3"');
      
      const featureHeadId = engine.getState().branches['feature'];
      
      // Try to cherry-pick
      engine.execute('git checkout main');
      const result = engine.execute(`git cherry-pick ${featureHeadId}`);
      
      expect(result.success).toBe(false);
      expect(result.message).toContain('Conflict');
    });
  });

  describe('revert', () => {
    it('should create a new commit that undoes changes', () => {
      engine.execute('touch file1.txt');
      engine.execute('git add file1.txt');
      engine.execute('git commit -m "c1"');
      
      engine.execute('touch file2.txt');
      engine.execute('git add file2.txt');
      engine.execute('git commit -m "c2"');
      
      const c2Id = engine.getState().branches['main'];
      
      // Revert c2
      const result = engine.execute(`git revert ${c2Id}`);
      
      expect(result.success).toBe(true);
      expect(result.message).toContain('Revert');
      expect(result.message).toContain('c2');
      
      const state = engine.getState();
      // file2 should be gone
      expect(state.workingDirectory['file1.txt']).toBeDefined();
      expect(state.workingDirectory['file2.txt']).toBeUndefined();
    });

    it('should work with file modifications', () => {
      engine.execute('touch file.txt');
      engine.execute('echo "version1" > file.txt');
      engine.execute('git add file.txt');
      engine.execute('git commit -m "c1"');
      
      engine.execute('echo "version2" > file.txt');
      engine.execute('git add file.txt');
      engine.execute('git commit -m "c2"');
      
      const c2Id = engine.getState().branches['main'];
      
      // Revert c2 - should go back to version1
      const result = engine.execute(`git revert ${c2Id}`);
      
      expect(result.success).toBe(true);
      
      const state = engine.getState();
      expect(state.workingDirectory['file.txt']).toBe('version1');
    });
  });
});

describe('cherry-pick and revert of a range', () => {
  const engine = async () => {
    const { scenarios } = await import('./scenarios');
    return new GitEngine(scenarios.find(item => item.id === 'history-pick-range')!.initialState);
  };
  const messages = (state: ReturnType<GitEngine['getState']>, count: number) => {
    const list: string[] = [];
    for (let id = state.branches[state.HEAD.value]; id && list.length < count; id = state.commits[id].parents[0]) list.push(state.commits[id].message);
    return list;
  };

  it('picks the commits after A up to B, oldest first, and leaves A itself out', async () => {
    const git = await engine();
    expect(git.execute('git cherry-pick c2..c4').success).toBe(true);
    const state = git.getState();
    expect(messages(state, 4)).toEqual(['Fix parser output', 'Fix parser crash', 'Release notes', 'Add parser']);
    expect(state.workingDirectory['feature.ts']).toBeUndefined();
  });

  it('reverts a range newest first, like real Git', async () => {
    const git = await engine();
    git.execute('git switch main');
    expect(git.execute('git revert c3..c5').success).toBe(true);
    expect(messages(git.getState(), 2)).toEqual(['Revert "Fix parser output"', 'Revert "New feature"']);
  });

  it('takes HEAD for an omitted side, and refuses a range mixed with other commits', async () => {
    const git = await engine();
    expect(git.execute('git cherry-pick ..c4').success).toBe(true);
    expect(messages(git.getState(), 3)).toEqual(['Fix parser output', 'Fix parser crash', 'Release notes']);
    const mixed = await engine();
    const before = mixed.getState();
    expect(mixed.execute('git cherry-pick c5 c2..c4')).toMatchObject({ success: false, message: '範囲（A..B）は、ほかのコミットと並べずに1つだけ指定してください。' });
    expect(mixed.getState()).toEqual(before);
  });

  it('names A...B as unsupported rather than as a missing commit', async () => {
    expect((await engine()).execute('git cherry-pick c2...c4').message).toBe('c2...c4: A...B（対称差）には対応していません。A..Bで指定してください。');
  });

  it('rejects an empty range without changing anything', async () => {
    const git = await engine();
    const before = git.getState();
    expect(git.execute('git cherry-pick c4..c3')).toMatchObject({ success: false, message: 'c4..c3: 範囲にコミットがありません。' });
    expect(git.getState()).toEqual(before);
  });
});
