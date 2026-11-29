import { describe, expect, it } from 'vitest';
import { GitEngine } from './git-simulator';
import { githubScenarios } from './github-scenarios';
import { requiredOwners } from './github-simulator';
import { checkGoal } from './goal-checker';

const openPR = () => new GitEngine(githubScenarios.find(s => s.id === 'github-merge')!.initialState);

describe('Mock GitHub exercises', () => {
  it.each(githubScenarios)('$id has an executable solution and resets independently', scenario => {
    const initial = JSON.stringify(scenario.initialState);
    const engine = new GitEngine(scenario.initialState);
    for (let attempt = 0; attempt < 2; attempt++) {
      engine.loadState(scenario.initialState!);
      expect(checkGoal(engine.getState(), scenario)).toBe(false);
      for (const command of scenario.solution!) expect(engine.execute(command).success, command).toBe(true);
      expect(checkGoal(engine.getState(), scenario, scenario.solution!.at(-1))).toBe(true);
      expect(JSON.stringify(scenario.initialState)).toBe(initial);
    }
  });

  it('blocks unapproved, failed and stale checks without changing main', () => {
    const engine = openPR();
    const merge = () => engine.execute('gh pr merge 1 --merge');
    expect(merge().success).toBe(false);
    engine.execute('simulate review approve 1');
    engine.execute('simulate ci fail 1');
    expect(merge().success).toBe(false);
    engine.execute('simulate ci pass 1');
    engine.execute('echo "version 3" > app.ts');
    engine.execute('git add app.ts');
    engine.execute('git commit -m "New changes"');
    engine.execute('git push origin feature/login');
    expect(merge().success).toBe(false);
    engine.execute('simulate review approve 1');
    expect(merge().success).toBe(false);
    engine.execute('simulate ci pass 1');
    expect(merge().success).toBe(true);
    const state = engine.getState();
    const server = state.mockServers.origin;
    expect(server.commits[server.branches.main].tree['app.ts']).toBe('version 3');
    expect(state.branches.main).toBe('c1'); // Merge updates the mock server, not local main.
    expect(merge().success).toBe(false);
  });

  it('requires push before PR creation and refuses duplicate PRs', () => {
    const initial = githubScenarios[0].initialState!;
    const engine = new GitEngine(initial);
    engine.execute('git switch -c feature/unpublished');
    expect(engine.execute('gh pr create --title "New" --body "Description"').success).toBe(false);
    engine.execute('git switch feature/login');
    expect(engine.execute(githubScenarios[0].solution![0]).success).toBe(true);
    expect(engine.execute(githubScenarios[0].solution![0]).success).toBe(false);
  });

  it('retains independent base changes and rejects conflicting base changes', () => {
    const engine = openPR();
    const state = engine.getState();
    state.mockServers.origin.commits.c3 = { ...state.commits.c1, id: 'c3', parents: ['c1'], tree: { 'app.ts': 'version 1', 'README.md': 'Team update' } };
    state.mockServers.origin.branches.main = 'c3';
    engine.loadState(state);
    engine.execute('simulate review approve 1');
    engine.execute('simulate ci pass 1');
    expect(engine.execute('gh pr merge 1 --merge').success).toBe(true);
    const result = engine.getState().mockServers.origin;
    expect(result.commits[result.branches.main].tree).toEqual({ 'app.ts': 'version 2', 'README.md': 'Team update' });

    state.mockServers.origin.commits.c3.tree['app.ts'] = 'conflicting update';
    engine.loadState(state);
    expect(engine.execute('gh pr merge 1 --merge').success).toBe(false);
    expect(engine.getState().mockServers.origin.branches.main).toBe('c3');
  });
});

describe('squash and rebase merge', () => {
  const lesson = (id: string) => new GitEngine(githubScenarios.find(s => s.id === id)!.initialState);
  const serverLog = (engine: GitEngine) => {
    const server = engine.getState().mockServers.origin;
    const log: { id: string; message: string; parents: string[] }[] = [];
    for (let id: string | undefined = server.branches.main; id; id = server.commits[id].parents[0]) log.push({ id, message: server.commits[id].message, parents: server.commits[id].parents });
    return log;
  };

  it('requires exactly one merge method', () => {
    const engine = lesson('github-squash-merge');
    expect(engine.execute('gh pr merge 1').success).toBe(false);
    expect(engine.execute('gh pr merge 1 --merge --squash').success).toBe(false);
    expect(engine.getState().github!.pullRequests[1].status).toBe('open');
  });

  it('squashes the PR into one commit on main, so -d refuses the original branch', () => {
    const engine = lesson('github-squash-merge');
    expect(engine.execute('gh pr merge 1 --squash').message).toContain('git branch -D');
    const [tip, previous] = serverLog(engine);
    expect(tip).toMatchObject({ message: 'Add login (#1)', parents: ['c1'] });
    expect(previous.id).toBe('c1');
    expect(engine.getState().github!.pullRequests[1]).toMatchObject({ status: 'merged', mergeMethod: 'squash' });
    expect(engine.execute('git switch main').success).toBe(true);
    expect(engine.execute('git pull origin main').success).toBe(true);
    expect(engine.execute('git branch -d feature/login').message).toBe('Branch is not fully merged.');
    expect(engine.execute('git branch -D feature/login').success).toBe(true);
  });

  it('replays each PR commit onto main with new ids and no merge commit', () => {
    const engine = lesson('github-rebase-merge');
    engine.execute('gh pr merge 1 --rebase');
    const log = serverLog(engine);
    expect(log.map(entry => entry.message)).toEqual(['Add login tests', 'Add login', 'Update docs', 'Initial']);
    expect(log.slice(0, 2).every(entry => entry.parents.length === 1 && !['c2', 'c3'].includes(entry.id))).toBe(true);
    expect(engine.execute('gh pr view 1').message).toContain('状態: merged（rebase）');
  });

  it('refuses a rebase merge that conflicts or contains a merge commit, leaving the server unchanged', () => {
    const conflicting = lesson('github-rebase-merge');
    const state = conflicting.getState();
    state.mockServers.origin.commits.c4.tree = { 'app.ts': 'teammate version' };
    conflicting.loadState(state);
    const before = JSON.stringify(conflicting.getState().mockServers.origin);
    expect(conflicting.execute('gh pr merge 1 --rebase').message).toContain('競合');
    expect(JSON.stringify(conflicting.getState().mockServers.origin)).toBe(before);

    const merged = lesson('github-rebase-merge');
    const withMerge = merged.getState();
    const server = withMerge.mockServers.origin;
    server.commits.m = { ...server.commits.c3, id: 'm', message: 'Merge main', parents: ['c3', 'c4'] };
    server.branches['feature/login'] = 'm';
    withMerge.github!.pullRequests[1].review = { commitId: 'm', result: 'approved', body: '' };
    withMerge.github!.pullRequests[1].checks = { commitId: 'm', status: 'success' };
    merged.loadState(withMerge);
    expect(merged.execute('gh pr merge 1 --rebase').message).toContain('マージコミットを含むPR');
    expect(merged.execute('gh pr merge 1 --squash').success).toBe(true);
  });

  it('lets -d delete a branch whose upstream already has the commits, as real Git does', () => {
    const engine = lesson('github-squash-merge');
    engine.execute('git push -u origin feature/login');
    engine.execute('gh pr merge 1 --squash');
    engine.execute('git switch main');
    engine.execute('git pull origin main');
    expect(engine.execute('git branch -d feature/login').success).toBe(true);
  });

  it('refuses to merge a PR whose head is already on the base', () => {
    const engine = lesson('github-squash-merge');
    const state = engine.getState();
    state.mockServers.origin.branches.main = 'c3';
    engine.loadState(state);
    for (const method of ['--merge', '--squash', '--rebase']) expect(engine.execute(`gh pr merge 1 ${method}`).message).toContain('既に統合先に含まれています');
    expect(engine.getState().github!.pullRequests[1].status).toBe('open');
  });

  it('does not accept the wrong method, a renamed branch, or a branch missing on both sides', () => {
    const mergeLesson = githubScenarios.find(s => s.id === 'github-merge')!;
    const squashed = new GitEngine(mergeLesson.initialState);
    for (const command of ['simulate review approve 1', 'simulate ci pass 1', 'gh pr merge 1 --squash']) squashed.execute(command);
    expect(checkGoal(squashed.getState(), mergeLesson)).toBe(false);

    const scenario = githubScenarios.find(s => s.id === 'github-squash-merge')!;
    const renamed = new GitEngine(scenario.initialState);
    for (const command of ['gh pr merge 1 --squash', 'git switch main', 'git pull origin main', 'git branch -m feature/login old']) renamed.execute(command);
    expect(checkGoal(renamed.getState(), scenario)).toBe(false);
    expect(checkGoal(renamed.getState(), { ...scenario, goal: { type: 'github_state', params: { localSynced: 'nowhere' } } })).toBe(false);
  });

  it('treats a merged PR saved before merge methods existed as a merge commit', () => {
    const scenario = githubScenarios.find(s => s.id === 'github-merge')!;
    const engine = new GitEngine(scenario.initialState);
    for (const command of scenario.solution!) engine.execute(command);
    const state = engine.getState();
    delete state.github!.pullRequests[1].mergeMethod;
    expect(checkGoal(state, { ...scenario, goal: { type: 'github_state', params: { mergeMethod: 'merge' } } })).toBe(true);
    expect(checkGoal(state, { ...scenario, goal: { type: 'github_state', params: { mergeMethod: 'squash' } } })).toBe(false);
  });
});

describe('protection rules', () => {
  const lesson = (id: string) => githubScenarios.find(s => s.id === id)!;

  it('refuses a merge commit when linear history is required, and accepts squash or rebase for the goal', () => {
    for (const method of ['squash', 'rebase']) {
      const engine = new GitEngine(lesson('github-linear-history').initialState);
      const before = JSON.stringify(engine.getState().mockServers);
      expect(engine.execute('gh pr merge 1 --merge')).toMatchObject({ success: false, message: '保護ルールで直線の履歴が必須です。マージコミットを作らない--squashか--rebaseでマージしてください。' });
      expect(JSON.stringify(engine.getState().mockServers)).toBe(before);
      expect(engine.execute(`gh pr merge 1 --${method}`).success).toBe(true);
      expect(checkGoal(engine.getState(), lesson('github-linear-history'))).toBe(true);
    }
  });

  it('counts an approval of an older commit only when stale approvals are kept, and shows it as old', () => {
    const push = (engine: GitEngine) => ['echo "version 3" > app.ts', 'git add app.ts', 'git commit -m "Fix login"', 'git push origin feature/login', 'simulate ci pass 1'].forEach(command => engine.execute(command));
    const kept = new GitEngine(lesson('github-stale-approval').initialState);
    push(kept);
    expect(kept.execute('gh pr view 1').message).toContain('レビュー: approved（古いコミットc2へのレビュー）');
    expect(kept.execute('gh pr merge 1 --merge').success).toBe(true);
    // Merged on the stale approval, so the lesson's goal (an approval of the fixed commit) stays unmet.
    expect(checkGoal(kept.getState(), lesson('github-stale-approval'))).toBe(false);

    const dismissed = new GitEngine(lesson('github-stale-approval').initialState);
    dismissed.loadState({ ...dismissed.getState(), github: { ...dismissed.getState().github!, keepStaleApprovals: false } });
    push(dismissed);
    expect(dismissed.execute('gh pr view 1').message).toContain('レビュー: 承認待ち');
    expect(dismissed.execute('gh pr merge 1 --merge')).toMatchObject({ success: false, message: '最新コミットへの承認が必要です。' });
  });
});

describe('gh pr view shows the protection rules', () => {
  const view = (id: string) => new GitEngine(githubScenarios.find(s => s.id === id)!.initialState).execute('gh pr view 1').message.split('\n').at(-1);
  it('names each rule of the lesson repository', () => {
    expect(view('github-merge')).toBe('保護ルール: レビュー必須・CI必須・新しいpushで古い承認を取り消す');
    expect(view('github-stale-approval')).toBe('保護ルール: レビュー必須・CI必須・新しいpushでも古い承認を残す');
    expect(view('github-linear-history')).toBe('保護ルール: レビュー必須・CI必須・新しいpushで古い承認を取り消す・直線の履歴が必須');
  });
});

describe('review threads and code owners', () => {
  const lesson = (id: string) => githubScenarios.find(s => s.id === id)!;

  it('refuses to merge while a thread is open, and lists threads in gh pr view', () => {
    const engine = new GitEngine(lesson('github-resolve-thread').initialState);
    ['simulate review approve 1', 'simulate ci pass 1'].forEach(command => engine.execute(command));
    expect(engine.execute('gh pr view 1').message).toContain('スレッド: 未解決1件\n  #1 app.ts:1 「入力が空のときの扱いを足してください」（未解決）');
    expect(engine.execute('gh pr merge 1 --merge')).toMatchObject({ success: false, message: '未解決のスレッドが1件あります（#1）。指摘に対応して解決してからマージしてください。' });
    expect(engine.execute('simulate thread resolve 1').success).toBe(true);
    expect(engine.execute('simulate thread resolve 1')).toMatchObject({ success: false, message: 'スレッド #1 は既に解決済みです。' });
    expect(engine.execute('simulate thread resolve 9').success).toBe(false);
    expect(engine.execute('gh pr merge 1 --merge').success).toBe(true);
    // Resolving without the fix merges version 2, so the lesson's goal stays unmet.
    expect(checkGoal(engine.getState(), lesson('github-resolve-thread'))).toBe(false);
  });

  it('adds a thread only on an existing line of the PR head, numbered across PRs', () => {
    const engine = new GitEngine(lesson('github-resolve-thread').initialState);
    expect(engine.execute('simulate review comment 1 app.ts:1 --body "名前を見直してください"')).toMatchObject({ success: true, message: '模擬レビュアーがスレッド #2 を作りました（app.ts:1）。' });
    expect(engine.execute('simulate review comment 1 app.ts:5 --body "x"')).toMatchObject({ success: false, message: 'app.tsは1行です。1〜1行目を指定してください。' });
    expect(engine.execute('simulate review comment 1 app.ts:0 --body "x"').message).toBe('app.tsは1行です。1〜1行目を指定してください。');
    expect(engine.execute('simulate review comment 1 a:b.ts --body "x"').message).toContain('行は1以上');
    expect(engine.execute('simulate review comment 1 missing.ts:1 --body "x"').message).toBe('missing.tsはPRで変更したファイルではありません。PRの差分にあるファイルを指定してください。');
    expect(engine.execute('simulate review comment 1 app.ts:1').success).toBe(false);
  });

  it('requires the approval of the owner of each changed file, read from CODEOWNERS on the base branch', () => {
    const engine = new GitEngine(lesson('github-codeowners').initialState);
    expect(engine.execute('gh pr view 1').message).toContain('コードオーナー:\n  auth/login.ts: @example-org/security（承認待ち）');
    expect(engine.execute('gh pr merge 1 --merge')).toMatchObject({ success: false, message: '変更したファイルのコードオーナーの承認が必要です（各行のオーナーのうち1人）: auth/login.ts: @example-org/security。統合先のCODEOWNERSで担当を確認できます。' });
    expect(engine.execute('simulate review approve 1 --as security').success).toBe(false);
    engine.execute('simulate review approve 1 --as @example-org/security');
    expect(engine.execute('gh pr view 1').message).toContain('auth/login.ts: @example-org/security（承認済み）');
    engine.execute('simulate review request-changes 1 --as @example-org/security');
    expect(engine.execute('gh pr merge 1 --merge').success).toBe(false);
  });

  it('keeps a named reviewer\'s request for changes until that reviewer approves', () => {
    const engine = new GitEngine(lesson('github-codeowners').initialState);
    engine.execute('simulate review request-changes 1 --as @alice');
    engine.execute('simulate review approve 1 --as @example-org/security');
    expect(engine.execute('gh pr merge 1 --merge')).toMatchObject({ success: false, message: '@aliceが修正を依頼しています。対応して承認を得てからマージしてください。' });
    engine.execute('simulate review approve 1 --as @alice');
    expect(engine.execute('gh pr merge 1 --merge').success).toBe(true);
  });

  it('matches CODEOWNERS like the examples in GitHub\'s documentation', () => {
    const paths = ['README.md', 'lib/util.js', 'docs/getting-started.md', 'docs/build-app/troubleshooting.md', 'web/docs/x.md', 'logs/a.txt', 'build/logs/b.txt', 'apps/github/x.ts', 'apps/web/y.ts', 'scripts/run.sh'];
    const owners = (codeowners: string, path: string) => {
      const base = { id: 'b', message: 'Base', parents: [], timestamp: 1, author: 'U', changes: [], tree: { '.github/CODEOWNERS': codeowners, ...Object.fromEntries(paths.map(item => [item, 'old'])) } };
      const head = { ...base, id: 'h', parents: ['b'], tree: { ...base.tree, [path]: 'new' } };
      return requiredOwners({ commits: { b: base, h: head }, branches: { main: 'b', topic: 'h' } }, 'b', 'h').map(group => group.owners);
    };
    expect(owners('* @global', 'README.md')).toEqual([['@global']]);
    expect(owners('*.js @js-owner #This is an inline comment.', 'lib/util.js')).toEqual([['@js-owner']]);
    expect(owners('docs/* docs@example.com', 'docs/getting-started.md')).toEqual([['docs@example.com']]);
    expect(owners('docs/* docs@example.com', 'docs/build-app/troubleshooting.md')).toEqual([]);
    expect(owners('docs/ @doctocat', 'web/docs/x.md')).toEqual([['@doctocat']]);
    expect(owners('/docs/ @doctocat', 'web/docs/x.md')).toEqual([]);
    expect(owners('**/logs @octocat', 'logs/a.txt')).toEqual([['@octocat']]);
    expect(owners('**/logs @octocat', 'build/logs/b.txt')).toEqual([['@octocat']]);
    expect(owners('/apps/ @octocat\n/apps/github', 'apps/github/x.ts')).toEqual([]);
    expect(owners('/apps/ @octocat\n/apps/github @doctocat', 'apps/github/x.ts')).toEqual([['@doctocat']]);
    expect(owners('/apps/ @octocat\n/apps/github @doctocat', 'apps/web/y.ts')).toEqual([['@octocat']]);
    expect(owners('/scripts/ @doctocat @octocat', 'scripts/run.sh')).toEqual([['@doctocat', '@octocat']]);
    expect(owners('docs/**/getting-started.md @a', 'docs/getting-started.md')).toEqual([['@a']]);
  });

  it('needs only one of several owners on a line', () => {
    const state = new GitEngine(lesson('github-codeowners').initialState).getState();
    const tree = (id: string) => state.mockServers.origin.commits[id].tree;
    tree('c1')['.github/CODEOWNERS'] = 'auth/ @example-org/security @alice';
    const engine = new GitEngine(state);
    engine.execute('simulate review approve 1 --as @alice');
    expect(engine.execute('gh pr merge 1 --merge').success).toBe(true);
  });

  it('clears named approvals when the base changes, like the other reviews', () => {
    const engine = new GitEngine(lesson('github-codeowners').initialState);
    engine.execute('simulate review approve 1 --as @example-org/security');
    const state = engine.getState();
    state.mockServers.origin.branches.release = 'c1';
    engine.loadState(state);
    expect(engine.execute('gh pr edit 1 --base release').success).toBe(true);
    expect(engine.getState().github!.pullRequests[1].reviews).toBeUndefined();
  });
});

describe('CI logs and reruns', () => {
  const lesson = (id: string) => githubScenarios.find(s => s.id === id)!;

  it('points gh pr checks at the failed run and shows its log', () => {
    const engine = new GitEngine(lesson('github-ci-log').initialState);
    expect(engine.execute('gh pr checks 1').message).toBe('CI: failure (c2)\n  test / Run unit tests: fail（run 101）\n  ログ: gh run view 101 --log-failed');
    expect(engine.execute('gh run view 101 --log-failed').message).toContain('Expected: "reject empty password"');
    expect(engine.execute('gh run view 999 --log-failed').success).toBe(false);
    expect(engine.execute('gh run view 101').success).toBe(false);
    expect(engine.execute('gh run view --log-failed 101').success).toBe(true);
  });

  it('passes a flaky failure on rerun but fails a real one again, and refuses a run of an older commit', () => {
    const flaky = new GitEngine(lesson('github-ci-rerun').initialState);
    // The recorded run cannot be overwritten to skip reading it.
    expect(flaky.execute('simulate ci pass 1').message).toContain('run 102で実行済みです');
    expect(flaky.execute('gh run rerun 102 --failed').message).toBe('run 102の失敗したジョブを再実行し、成功しました。');
    expect(flaky.execute('gh pr checks 1').message).toBe('CI: success (c3)');
    const real = new GitEngine(lesson('github-ci-log').initialState);
    expect(real.execute('gh run rerun 101 --failed').message).toContain('同じ箇所で失敗しました');
    expect(real.getState().github!.pullRequests[1].checks!.status).toBe('failure');
    ['echo "reject empty password" > app.ts', 'git add app.ts', 'git commit -m "Fix"', 'git push origin feature/login'].forEach(command => real.execute(command));
    expect(real.execute('gh run rerun 101 --failed').message).toBe('run 101は古いコミットc2のものです。最新のコミットのCIを確かめてください。');
  });
});
