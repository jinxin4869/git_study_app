import { describe, expect, it } from 'vitest';
import { GitEngine } from './git-simulator';
import { scenarios } from './scenarios';

const lesson = (id: string) => new GitEngine(scenarios.find(item => item.id === id)!.initialState);

describe('rerere', () => {
  it('records nothing unless enabled', () => {
    const git = lesson('operation-rerere-record');
    expect(git.execute('git merge feature').message).not.toContain('preimage');
    git.execute('echo "combined version" > app.ts');
    expect(git.execute('git add app.ts').message).toBe('');
    expect(git.getState().rerere).toBeUndefined();
  });

  it('records a resolution only once the markers are gone, and reuses it for the same conflict met from a rebase', () => {
    const git = lesson('operation-rerere-record');
    git.execute('git config rerere.enabled true');
    expect(git.execute('git merge feature').message).toMatch(/^Recorded preimage for 'app.ts'\n/);
    expect(git.execute('git add app.ts').message).toBe('');
    git.execute('echo "combined version" > app.ts');
    expect(git.execute('git add app.ts').message).toBe("Recorded resolution for 'app.ts'.");
    git.execute('git commit -m "Merge feature"');
    git.execute('git reset --hard c2');
    git.execute('git switch feature');
    // The rebase sees the sides the other way round and with other labels; the key is the same.
    expect(git.execute('git rebase main').message).toMatch(/^Resolved 'app.ts' using previous resolution\.\n/);
    const state = git.getState();
    expect(state.workingDirectory['app.ts']).toBe('combined version');
    expect(state.unmergedPaths).toEqual(['app.ts']);
  });

  it('records nothing for a path staged after the merge was aborted', () => {
    const git = lesson('operation-rerere-record');
    git.execute('git config rerere.enabled true');
    git.execute('git merge feature');
    git.execute('git merge --abort');
    git.execute('echo "unrelated" > app.ts');
    expect(git.execute('git add app.ts').message).toBe('');
    expect(Object.keys(git.getState().rerere!.resolutions)).toEqual([]);
  });

  it('applies the recorded resolution in the reuse lesson but leaves it to be staged', () => {
    const git = lesson('operation-rerere-reuse');
    expect(git.execute('git merge feature').message).toContain("Resolved 'app.ts' using previous resolution.");
    expect(git.execute('git commit -m "Merge feature"').success).toBe(false);
    git.execute('git add app.ts');
    expect(git.execute('git commit -m "Merge feature"').success).toBe(true);
  });
});
