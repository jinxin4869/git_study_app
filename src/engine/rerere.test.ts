import { describe, expect, it } from 'vitest';
import { GitEngine } from './git-simulator';
import { scenarios } from './scenarios';

const lesson = (id: string) => new GitEngine(scenarios.find(item => item.id === id)!.initialState);
const resolutions = (git: GitEngine) => Object.values(git.getState().rerere?.resolutions ?? {});

describe('rerere', () => {
  it('records nothing unless enabled', () => {
    const git = lesson('operation-rerere-record');
    expect(git.execute('git merge feature').message).not.toContain('preimage');
    git.execute('echo "combined version" > app.ts'); git.execute('git add app.ts');
    expect(git.execute('git commit -m "Merge feature"').message).not.toContain('Recorded resolution');
    expect(git.getState().rerere).toBeUndefined();
  });

  it('records what the concluding commit contains, not the first staged attempt', () => {
    const git = lesson('operation-rerere-record');
    git.execute('git config rerere.enabled true');
    expect(git.execute('git merge feature').message).toMatch(/^Recorded preimage for 'app.ts'\n/);
    git.execute('echo "wrong" > app.ts'); git.execute('git add app.ts');
    git.execute('echo "combined version" > app.ts');
    expect(git.execute('git add app.ts').message).toBe('');
    expect(git.execute('git commit -m "Merge feature"').message).toContain("Recorded resolution for 'app.ts'.");
    expect(resolutions(git)).toEqual(['combined version']);
  });

  it('reuses the resolution for the same conflict met from a rebase, leaving it to be staged', () => {
    const git = lesson('operation-rerere-record');
    git.execute('git config rerere.enabled true');
    git.execute('git merge feature'); git.execute('echo "combined version" > app.ts'); git.execute('git add app.ts'); git.execute('git commit -m "Merge feature"');
    git.execute('git reset --hard c2');
    git.execute('git switch feature');
    // The rebase sees the sides the other way round and with other labels; the key is the same.
    expect(git.execute('git rebase main').message).toMatch(/^Resolved 'app.ts' using previous resolution\.\n/);
    const state = git.getState();
    expect(state.workingDirectory['app.ts']).toBe('combined version');
    expect(state.unmergedPaths).toEqual(['app.ts']);
  });

  it('keeps a resolution recorded by --continue when the rebase is later aborted', () => {
    const git = lesson('operation-rerere-record');
    git.execute('git config rerere.enabled true');
    git.execute('git switch feature');
    git.execute('echo "feature two" > app.ts'); git.execute('git add app.ts'); git.execute('git commit -m "Feature two"');
    git.execute('git rebase main');
    git.execute('echo "combined version" > app.ts'); git.execute('git add app.ts');
    expect(git.execute('git rebase --continue').message).toMatch(/^Recorded resolution for 'app.ts'\.\n/);
    git.execute('git rebase --abort');
    expect(resolutions(git)).toEqual(['combined version']);
    expect(git.execute('git rebase main').message).toMatch(/^Resolved 'app.ts' using previous resolution\./);
  });

  it('forgets the conflict on abort, so a later commit records nothing for it', () => {
    const git = lesson('operation-rerere-record');
    git.execute('git config rerere.enabled true');
    git.execute('git merge feature');
    git.execute('git merge --abort');
    git.execute('echo "unrelated" > app.ts'); git.execute('git add app.ts');
    expect(git.execute('git commit -m "Unrelated"').message).not.toContain('Recorded resolution');
    expect(resolutions(git)).toEqual([]);
  });

  it('applies the recorded resolution in the reuse lesson but leaves it to be staged', () => {
    const git = lesson('operation-rerere-reuse');
    expect(git.execute('git merge feature').message).toContain("Resolved 'app.ts' using previous resolution.");
    expect(git.execute('git commit -m "Merge feature"').success).toBe(false);
    git.execute('git add app.ts');
    expect(git.execute('git commit -m "Merge feature"').success).toBe(true);
  });
});
