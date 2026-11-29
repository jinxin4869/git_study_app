import { describe, expect, it } from 'vitest';
import { remoteCommand } from './remote-commands';
import { GitEngine } from './git-simulator';
import { scenarios } from './scenarios';

describe('remote commands', () => {
  it('leaves every other command to the engine', () => {
    const integrate = () => { throw new Error('not expected'); };
    expect(remoteCommand(new GitEngine().getState(), 'commit', ['-m', 'x'], integrate)).toBeUndefined();
  });

  it('fetches first and hands the integration of the remote-tracking ref to the caller', () => {
    const scenario = scenarios.find(item => item.id === 'remote-pull')!;
    const state = new GitEngine(scenario.initialState).getState();
    const calls: [string, boolean][] = [];
    const result = remoteCommand(state, 'pull', ['--rebase'], (ref, rebase) => { calls.push([ref, rebase]); return { success: true, message: 'integrated' }; });
    expect(calls).toEqual([['origin/main', true]]);
    expect(result).toMatchObject({ success: true, message: 'integrated' });
    expect(state.remoteBranches['origin/main']).toBe(state.mockServers.origin.branches.main);
  });
});
