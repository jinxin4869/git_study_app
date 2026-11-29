import { GitState, Scenario } from '@/types/git';

const c1 = { id: 'c1', message: 'Initial', parents: [], timestamp: 1, author: 'User', changes: [], tree: { 'app.ts': 'version 1' } };
const c2 = { ...c1, id: 'c2', message: 'Add login', parents: ['c1'], tree: { 'app.ts': 'version 2' } };
const base: GitState = {
  commits: { c1, c2 }, branches: { main: 'c1', 'feature/login': 'c2' },
  HEAD: { type: 'branch', value: 'feature/login' }, index: {}, workingDirectory: c2.tree,
  detachedHead: false, stash: [], remotes: { origin: 'mock://team/project' },
  remoteBranches: { 'origin/main': 'c1', 'origin/feature/login': 'c2' },
  mockServers: { origin: { commits: { c1, c2 }, branches: { main: 'c1', 'feature/login': 'c2' } } },
  github: { requireReview: true, requireCI: true, pullRequests: {} }
};
const pullRequest = { number: 1, title: 'Add login', body: 'ログイン機能とテストを追加', head: 'feature/login', base: 'main', headCommit: 'c2', status: 'open' as const };
const exercise = (id: string, title: string, description: string, openPR: boolean, goal: Scenario['goal'], solution: string[]): Scenario => {
  const initialState: GitState = JSON.parse(JSON.stringify(base));
  if (openPR) initialState.github!.pullRequests[1] = { ...pullRequest };
  return { id, title, description: '【GitHub模擬環境】' + description, category: 'GitHub・PR・レビュー・CI', difficulty: 'advanced', initialState, goal, solution, hints: solution.map(command => '`' + command + '`') };
};

export const githubScenarios: Scenario[] = [
  exercise('github-create', 'PRを作成する', 'push済みのfeature/loginからmainへPRを作成します。タイトルをAdd loginにし、変更内容を説明してください。', false,
    { type: 'github_state', params: { status: 'open', title: 'Add login', headBranch: 'feature/login', baseBranch: 'main', bodyNonEmpty: true } }, ['gh pr create --title "Add login" --body "ログイン機能とテストを追加" --base main']),
  exercise('github-view', 'PRの差分先と状態を確認', 'PR #1のタイトル・説明・統合先・承認・CIの状態を確認してください。', true,
    { type: 'command_executed', params: { command: 'gh pr view 1' } }, ['gh pr view 1']),
  exercise('github-review-feedback', '修正依頼を受け取る', '模擬レビュアーがテスト追加を求めます。simulateはこのアプリだけの練習コマンドです。PRを確認してください。', true,
    { type: 'github_state', params: { review: 'changes_requested', command: 'gh pr view 1' } }, ['simulate review request-changes 1 --body "テストを追加してください"', 'gh pr view 1']),
  exercise('github-ci-failure', 'CI失敗を確認', '模擬CIを失敗させ、PRのチェック結果を確認します。実際のCIジョブは実行しません。', true,
    { type: 'github_state', params: { checks: 'failure', command: 'gh pr checks 1' } }, ['simulate ci fail 1', 'gh pr checks 1']),
  exercise('github-approval', 'レビュー承認を得る', '模擬レビュアーから現在のコミットへの承認を受け取ってください。', true,
    { type: 'github_state', params: { review: 'approved' } }, ['simulate review approve 1 --body "確認しました"']),
  exercise('github-ci-success', 'CIの成功を確認', '模擬CIを成功させ、PRのチェック結果を確認してください。', true,
    { type: 'github_state', params: { checks: 'success', command: 'gh pr checks 1' } }, ['simulate ci pass 1', 'gh pr checks 1']),
  exercise('github-merge', '承認とCIを満たしてマージ', '未承認・CI待ちではマージできません。最新コミットへの承認とCI成功を揃え、mainへマージしてください。', true,
    { type: 'github_state', params: { status: 'merged', mergeMethod: 'merge', tree: { 'app.ts': 'version 2' } } }, ['simulate review approve 1', 'simulate ci pass 1', 'gh pr merge 1 --merge']),
  exercise('github-close', '不要になったPRを閉じる', '採用しないPRを閉じてください。mainに変更を取り込みません。', true,
    { type: 'github_state', params: { status: 'closed', tree: { 'app.ts': 'version 1' } } }, ['gh pr close 1']),
  exercise('github-review-fix', 'レビュー修正後に再チェック', '修正依頼とCI失敗を受け、app.tsをversion 3へ修正してpushします。このリポジトリは新しいpushで古い承認を取り消す設定なので、修正後のコミットに承認とCI成功を揃えてマージしてください。', true,
    { type: 'github_state', params: { status: 'merged', tree: { 'app.ts': 'version 3' } } }, [
      'simulate review request-changes 1 --body "修正してください"', 'simulate ci fail 1',
      'echo "version 3" > app.ts', 'git add app.ts', 'git commit -m "Address review"', 'git push origin feature/login',
      'simulate review approve 1', 'simulate ci pass 1', 'gh pr merge 1 --merge'
    ])
];

// Start with an approved PR targeting the wrong release line.
const retarget = exercise('github-retarget', 'PRの統合先を変更して再確認', 'PR #1をmainからreleaseへ変更してください。統合先が変わるため、この模擬環境では承認とCIを改めて取得してreleaseへマージします。releaseのRELEASE.mdは残し、mainは変更しません。', true,
  { type: 'github_state', params: { status: 'merged', baseBranch: 'release', review: 'approved', checks: 'success', tree: { 'app.ts': 'version 2', 'RELEASE.md': 'Keep release notes' } } },
  ['gh pr view 1', 'gh pr edit 1 --base release', 'simulate review approve 1', 'simulate ci pass 1', 'gh pr merge 1 --merge']);
const retargetState = retarget.initialState!;
retargetState.mockServers.origin.commits.c3 = { ...c1, id: 'c3', message: 'Release notes', parents: ['c1'], tree: { ...c1.tree, 'RELEASE.md': 'Keep release notes' } };
retargetState.mockServers.origin.branches.release = 'c3';
retargetState.github!.pullRequests[1].review = { commitId: 'c2', result: 'approved', body: '旧統合先を確認' };
retargetState.github!.pullRequests[1].checks = { commitId: 'c2', status: 'success' };
githubScenarios.push(retarget);

// Squash and rebase merge rewrite the PR's commits, so the local branch is no longer an ancestor of main.
const twoCommitPR = (id: string, title: string, description: string, goal: Scenario['goal'], solution: string[], mainMoved: boolean): Scenario => {
  const lesson = exercise(id, title, description, true, goal, solution);
  const state = lesson.initialState!;
  const c3 = { ...c2, id: 'c3', message: 'Add login tests', parents: ['c2'], tree: { ...c2.tree, 'login.test.ts': 'test login' } };
  state.commits.c3 = c3;
  state.branches['feature/login'] = 'c3';
  state.workingDirectory = { ...c3.tree };
  state.remoteBranches['origin/feature/login'] = 'c3';
  const server = state.mockServers.origin;
  server.commits.c3 = c3;
  server.branches['feature/login'] = 'c3';
  if (mainMoved) {
    // A teammate's change already on main, so the PR's commits are replayed on top of it.
    server.commits.c4 = { ...c1, id: 'c4', message: 'Update docs', parents: ['c1'], tree: { ...c1.tree, 'README.md': 'Login guide' } };
    server.branches.main = 'c4';
  }
  const pr = state.github!.pullRequests[1];
  pr.headCommit = 'c3';
  pr.review = { commitId: 'c3', result: 'approved', body: '確認しました' };
  pr.checks = { commitId: 'c3', status: 'success' };
  return lesson;
};
const cleanUp = ['git switch main', 'git pull origin main', 'git branch -D feature/login'];
githubScenarios.push(
  twoCommitPR('github-squash-merge', 'squash mergeで1つのコミットにまとめる', '承認とCIが揃ったPR #1を、2つのコミットを1つにまとめるsquash mergeで取り込みます。その後ローカルのmainを更新し、取り込み済みのfeature/loginを削除してください。このfeature/loginにはupstreamを設定していないので、git branch -dで消せない理由も確認します。',
    { type: 'github_state', params: { status: 'merged', mergeMethod: 'squash', baseLog: ['Add login (#1)', 'Initial'], tree: { 'app.ts': 'version 2', 'login.test.ts': 'test login' }, localSynced: 'main', localBranchAbsent: 'feature/login' } },
    ['gh pr merge 1 --squash', ...cleanUp], false),
  twoCommitPR('github-rebase-merge', 'rebase mergeで履歴を一直線にする', 'mainには他の人の変更Update docsが先に入っています。承認とCIが揃ったPR #1をrebase mergeで取り込み、2つのコミットがmainの上へ新しいIDで載ることを確認します。その後ローカルのmainを更新し、feature/loginを削除してください。',
    { type: 'github_state', params: { status: 'merged', mergeMethod: 'rebase', baseLog: ['Add login tests', 'Add login', 'Update docs', 'Initial'], tree: { 'app.ts': 'version 2', 'login.test.ts': 'test login', 'README.md': 'Login guide' }, localSynced: 'main', localBranchAbsent: 'feature/login' } },
    ['gh pr merge 1 --rebase', ...cleanUp], true),
);

// Protection rules that change which merges are allowed.
const linearHistory = twoCommitPR('github-linear-history', '直線の履歴が必須のリポジトリでマージ', 'このリポジトリは保護ルールで直線の履歴を必須にしているので、マージコミットを作る--mergeは拒否されます。承認とCIが揃ったPR #1を、マージコミットを作らない方法で取り込んでください。',
  { type: 'github_state', params: { status: 'merged', mergeMethod: ['squash', 'rebase'], tree: { 'app.ts': 'version 2', 'login.test.ts': 'test login' } } },
  ['gh pr merge 1 --squash'], false);
linearHistory.initialState!.github!.requireLinearHistory = true;
const staleApproval = exercise('github-stale-approval', '承認後のpushで承認を取り直す', 'PR #1はc2で承認とCI成功を得ています。その後、app.tsをversion 3へ直す必要に気づきました。修正をコミットしてpushしてください。このリポジトリは、実GitHubの初期設定と同じく、新しいpushで承認を取り消しません。そのため古い承認のままでも、CIが通ればマージできてしまいます。マージは取り消せないので、修正後のコミットに承認とCI成功を揃えてからマージしてください。', true,
  { type: 'github_state', params: { status: 'merged', review: 'approved', checks: 'success', tree: { 'app.ts': 'version 3' } } },
  ['echo "version 3" > app.ts', 'git add app.ts', 'git commit -m "Fix login"', 'git push origin feature/login', 'gh pr view 1', 'simulate review approve 1', 'simulate ci pass 1', 'gh pr merge 1 --merge']);
const stalePR = staleApproval.initialState!.github!;
stalePR.keepStaleApprovals = true;
stalePR.pullRequests[1].review = { commitId: 'c2', result: 'approved', body: '確認しました' };
stalePR.pullRequests[1].checks = { commitId: 'c2', status: 'success' };
githubScenarios.push(linearHistory, staleApproval);

// A reviewer's thread on a line, in a repository that requires every conversation to be resolved.
const resolveThread = exercise('github-resolve-thread', '指摘のスレッドに対応してマージ', '模擬レビュアーが、app.tsの1行目にスレッド #1 を残しました。このリポジトリは、マージ前に会話の解決を必須にしています。gh pr viewでスレッドを確かめ、app.tsをversion 3に直してpushし、スレッドを解決してください。修正後のコミットに承認とCI成功を揃えてマージします。simulateはこのアプリ専用です（実GitHubではスレッドの解決を画面で行います）。', true,
  { type: 'github_state', params: { status: 'merged', threadsResolved: true, review: 'approved', tree: { 'app.ts': 'version 3' } } },
  ['gh pr view 1', 'echo "version 3" > app.ts', 'git add app.ts', 'git commit -m "Handle empty input"', 'git push origin feature/login', 'simulate thread resolve 1', 'simulate review approve 1', 'simulate ci pass 1', 'gh pr merge 1 --merge']);
const threadPR = resolveThread.initialState!.github!;
threadPR.requireConversationResolution = true;
threadPR.pullRequests[1].review = { commitId: 'c2', result: 'changes_requested', body: 'スレッドを確認してください' };
threadPR.pullRequests[1].checks = { commitId: 'c2', status: 'success' };
threadPR.pullRequests[1].threads = [{ id: 1, path: 'app.ts', line: 1, body: '入力が空のときの扱いを足してください', commitId: 'c2', resolved: false }];

// CODEOWNERS on main makes the security team own auth/, so its approval is required for a PR that touches it.
const codeOwners = exercise('github-codeowners', 'コードオーナーの承認を得てマージ', 'PR #1は承認とCI成功を得ていますが、マージが拒否されます。このリポジトリは、コードオーナーのレビューを必須にしています。統合先の.github/CODEOWNERSで、変更したファイルの担当を確かめ、そのオーナーの承認を得てマージしてください。simulate review approve 1 --as <オーナー>は、模擬のオーナーが承認する、このアプリ専用の操作です。', true,
  { type: 'github_state', params: { status: 'merged', ownerApprovals: ['@example-org/security'], tree: { 'auth/login.ts': 'login v2' } } },
  ['gh pr view 1', 'git show origin/main:.github/CODEOWNERS', 'simulate review approve 1 --as @example-org/security', 'gh pr merge 1 --merge']);
{
  const state = codeOwners.initialState!;
  const owned = { ...c1, tree: { 'app.ts': 'version 1', 'auth/login.ts': 'login v1', '.github/CODEOWNERS': '# Security reviews every change to authentication\nauth/ @example-org/security' } };
  const change = { ...c2, tree: { ...owned.tree, 'app.ts': 'version 2', 'auth/login.ts': 'login v2' } };
  state.commits = { c1: owned, c2: change };
  state.mockServers.origin.commits = { c1: owned, c2: change };
  state.workingDirectory = { ...change.tree };
  const github = state.github!;
  github.requireCodeOwnerReview = true;
  github.pullRequests[1].review = { commitId: 'c2', result: 'approved', body: '確認しました' };
  github.pullRequests[1].checks = { commitId: 'c2', status: 'success' };
}
githubScenarios.push(resolveThread, codeOwners);

// A failed CI run recorded on the PR: one fails because of the change, the other only by chance.
const ciLog = exercise('github-ci-log', 'CIの失敗ログを読んで直す', 'PR #1のCIが失敗しています。gh pr checksでrun番号を確かめ、失敗したジョブのログを読んでください。ログが示すとおりapp.tsを直してpushし、修正後のコミットに承認とCI成功を揃えてマージします。', true,
  { type: 'github_state', params: { status: 'merged', checks: 'success', tree: { 'app.ts': 'reject empty password' } } },
  ['gh pr checks 1', 'gh run view 101 --log-failed', 'echo "reject empty password" > app.ts', 'git add app.ts', 'git commit -m "Reject an empty password"', 'git push origin feature/login', 'simulate review approve 1', 'simulate ci pass 1', 'gh pr merge 1 --merge']);
{
  const state = ciLog.initialState!;
  const change = { ...c2, message: 'Add login', tree: { 'app.ts': 'accept any password' } };
  state.commits.c2 = change; state.mockServers.origin.commits.c2 = change; state.workingDirectory = { ...change.tree };
  state.github!.pullRequests[1].checks = { commitId: 'c2', status: 'failure', run: { id: 101, job: 'test', step: 'Run unit tests', log: 'FAIL  login.test.ts > rejects an empty password\n  Expected: "reject empty password"\n  Received: "accept any password"\n  at app.ts:1\nTests: 1 failed, 12 passed' } };
}
const ciRerun = twoCommitPR('github-ci-rerun', '一時的なCIの失敗を再実行する', '承認済みのPR #1のCIが失敗しています。ログを読み、変更と関係のない一時的な失敗なら、コードを変えずに失敗したジョブだけを再実行してください。成功したらマージします。', 
  { type: 'github_state', params: { status: 'merged', checks: 'success', tree: { 'app.ts': 'version 2', 'login.test.ts': 'test login' } } },
  ['gh pr checks 1', 'gh run view 102 --log-failed', 'gh run rerun 102 --failed', 'gh pr merge 1 --merge'], false);
ciRerun.initialState!.github!.pullRequests[1].checks = { commitId: 'c3', status: 'failure', run: { id: 102, job: 'e2e', step: 'Run browser tests', log: 'Error: connect ECONNRESET 127.0.0.1:3000 while downloading the browser\n  at installBrowser (setup.js:42)\nNo test ran: the job stopped while preparing the browser.', flaky: true } };
githubScenarios.push(ciLog, ciRerun);
