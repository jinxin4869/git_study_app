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

describe('connection problems', () => {
  const engine = async (id: string) => {
    const { scenarios } = await import('./scenarios');
    return new GitEngine(scenarios.find(item => item.id === id)!.initialState);
  };

  it('reports a mistyped URL as not found, in the HTTPS and SSH wording', async () => {
    const git = await engine('remote-repository-not-found');
    expect(git.execute('git fetch origin').message).toMatch(/^remote: Repository not found\.\nfatal: repository 'https:\/\/github\.com\/example-org\/projcet\.git\/' not found/);
    git.execute('git remote set-url origin git@github.com:example-org/projcet.git');
    expect(git.execute('git fetch origin').message).toMatch(/^ERROR: Repository not found\.\nfatal: Could not read from remote repository\./);
    git.execute('git remote set-url origin git@github.com:example-org/project.git');
    expect(git.execute('git fetch origin').success).toBe(true);
  });

  it('refuses HTTPS with a password for push, fetch and pull, and leaves the server unchanged', async () => {
    const git = await engine('remote-https-auth');
    const before = JSON.stringify(git.getState().mockServers);
    for (const command of ['git push origin main', 'git fetch origin', 'git pull origin main']) {
      expect(git.execute(command).message, command).toContain('remote: Support for password authentication was removed on August 13, 2021.');
    }
    expect(JSON.stringify(git.getState().mockServers)).toBe(before);
  });

  it('accepts every spelling of a known address, and checks clone too', async () => {
    const git = await engine('remote-repository-not-found');
    for (const url of ['https://github.com/example-org/project', 'https://github.com/example-org/project.git/', 'ssh://git@github.com/example-org/project.git']) {
      git.execute(`git remote set-url origin ${url}`);
      expect(git.execute('git fetch origin').success, url).toBe(true);
    }
    const auth = await engine('remote-https-auth');
    const before = auth.getState();
    expect(auth.execute('git clone https://github.com/example-org/project.git').message).toContain('Authentication failed');
    expect(auth.getState()).toEqual(before);
    expect(auth.execute('git clone git@github.com:example-org/project.git').success).toBe(true);
  });

  it('accepts any URL for a server without known addresses, as before', async () => {
    const git = await engine('remote-fetch');
    git.execute('git remote set-url origin https://example.test/anything.git');
    expect(git.execute('git fetch origin').success).toBe(true);
  });
});
