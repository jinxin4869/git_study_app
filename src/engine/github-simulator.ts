import { Commit, CommandResult, GitState } from '@/types/git';
import { mergeTrees } from './merge-content';
import { mergeBase } from './revisions';
import { newCommitId } from './simulation-ids';

type Server = NonNullable<GitState['mockServers'][string]>;

/**
 * A CODEOWNERS pattern as a regular expression, following GitHub's documented examples: `*`, `?` and `**`,
 * a leading `/` or an inner `/` anchors to the root, a trailing `/` means a directory, and a last segment
 * without a wildcard also owns everything below it (`docs/*` stops at that level).
 */
const ownerPattern = (pattern: string) => {
  const anchored = pattern.startsWith('/') || pattern.replace(/\/$/, '').includes('/');
  const body = pattern.replace(/^\//, '').replace(/\/$/, '');
  const last = body.split('/').at(-1)!;
  const glob = body.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '\u0001').replace(/\/\*\*$/, '\u0002').replace(/\*\*/g, '\u0003')
    .replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')
    .replace(/\u0001/g, '(?:.*/)?').replace(/\u0002/g, '/.*').replace(/\u0003/g, '.*');
  const suffix = pattern.endsWith('/') ? '/' : !/[*?]/.test(last) || last === '**' ? '(?:/|$)' : '$';
  return new RegExp(`${anchored ? '^' : '(?:^|/)'}${glob}${suffix}`);
};

/**
 * The owners each changed file needs, from CODEOWNERS on the base branch; the last matching line wins, and an
 * approval by any one owner on that line is enough, as on GitHub. Files with the same owners form one entry.
 */
export function requiredOwners(server: Server, baseId: string, headId: string): { owners: string[]; paths: string[] }[] {
  const baseTree = server.commits[baseId]?.tree ?? {};
  const file = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'].map(path => baseTree[path]).find(content => content !== undefined);
  if (!file) return [];
  const rules = file.split('\n').map(line => line.replace(/(^|\s)#.*$/, '').trim()).filter(Boolean).map(line => {
    const [pattern, ...owners] = line.split(/\s+/);
    return { match: ownerPattern(pattern), owners };
  });
  const groups = new Map<string, { owners: string[]; paths: string[] }>();
  for (const path of changedPaths(server, baseId, headId)) {
    const owners = rules.findLast(rule => rule.match.test(path))?.owners ?? [];
    if (!owners.length) continue;
    const key = owners.join(' ');
    if (!groups.has(key)) groups.set(key, { owners, paths: [] });
    groups.get(key)!.paths.push(path);
  }
  return [...groups.values()];
}

/** Files that differ between the merge base and the PR head: what the PR changes. */
function changedPaths(server: Server, baseId: string, headId: string): string[] {
  const common = mergeBase(server.commits, baseId, headId);
  if (!common) return [];
  const before = server.commits[common].tree, after = server.commits[headId].tree;
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(path => before[path] !== after[path]).sort();
}

/** gh run view <id> --log-failed and gh run rerun <id> --failed, for the failed run recorded on a PR's checks. */
function runCommand(state: GitState, args: string[]): CommandResult {
  const [action, ...rest] = args;
  const flag = action === 'view' ? '--log-failed' : '--failed';
  // The flag may come before or after the run number, as with gh.
  const reference = rest.filter(arg => arg !== flag);
  if (!['view', 'rerun'].includes(action) || rest.length !== 2 || reference.length !== 1 || !/^[1-9]\d*$/.test(reference[0])) return { success: false, message: '対応コマンド: gh run view <run番号> --log-failed / gh run rerun <run番号> --failed' };
  const pr = Object.values(state.github!.pullRequests).find(item => item.checks?.run?.id === Number(reference[0]));
  const run = pr?.checks?.run;
  if (!pr || !run) return { success: false, message: '指定したrunがありません。gh pr checksでrun番号を確かめてください。' };
  if (action === 'view') return { success: true, message: `${run.job} / ${run.step}\n${run.log}`, newState: state };
  const latest = state.mockServers.origin?.branches[pr.head];
  if (pr.checks!.commitId !== latest) return { success: false, message: `run ${run.id}は古いコミット${pr.checks!.commitId}のものです。最新のコミットのCIを確かめてください。` };
  if (pr.status !== 'open') return { success: false, message: 'PRは開いていません。' };
  // A flaky failure passes on the same commit; a real one fails again with the same log.
  if (run.flaky) pr.checks = { commitId: latest, status: 'success' };
  return { success: true, message: run.flaky ? `run ${run.id}の失敗したジョブを再実行し、成功しました。` : `run ${run.id}の失敗したジョブを再実行しましたが、同じ箇所で失敗しました。ログを読んで原因を直してください。`, newState: state };
}

// These commands change only the exercise's in-memory mock GitHub repository.
export function githubCommand(state: GitState, args: string[], simulated: boolean): CommandResult {
  const github = state.github;
  const server = state.mockServers.origin;
  const fail = (message: string): CommandResult => ({ success: false, message });
  if (!github || !server) return fail('GitHub模擬演習を選択してください。実際のGitHubには接続しません。');
  const success = (message: string): CommandResult => ({ success: true, message, newState: state });
  if (!simulated && args[0] === 'run') return runCommand(state, args.slice(1));
  if (!simulated && args[0] !== 'pr') return fail('対応コマンド: gh pr create/view/checks/ready/edit/merge/close / gh run view/rerun');
  const action = simulated ? args[0] : args[1];
  const values = new Map<string, string>();
  const targets: string[] = [];
  const methods: ('merge' | 'squash' | 'rebase')[] = [];
  let draft = false;
  let undoReady = false;
  const allowed = !simulated && action === 'create' ? ['--title', '--body', '--base', '--head'] : !simulated && action === 'edit' ? ['--base'] : simulated && action === 'review' ? ['--body', '--as'] : [];
  for (let i = 2; i < args.length; i++) {
    const token = args[i];
    if (allowed.includes(token)) {
      if (args[i + 1] === undefined || values.has(token)) return fail(`${token}には一つの値を指定してください。`);
      values.set(token, args[++i]);
    } else if (!simulated && action === 'merge' && ['--merge', '--squash', '--rebase'].includes(token)) methods.push(token.slice(2) as 'merge' | 'squash' | 'rebase');
    else if (!simulated && action === 'create' && token === '--draft') draft = true;
    else if (!simulated && action === 'ready' && token === '--undo') undoReady = true;
    else if (token.startsWith('-')) return fail(`模擬GitHubでは未対応の引数です: ${token}`);
    else targets.push(token);
  }
  const option = (name: string) => values.get(name);
  // simulate thread resolve <id>: thread ids are unique across pull requests, so no PR number is given.
  if (simulated && action === 'thread') {
    if (args[1] !== 'resolve' || targets.length !== 1 || !/^[1-9]\d*$/.test(targets[0])) return fail('模擬操作: simulate thread resolve <スレッド番号>');
    const id = Number(targets[0]);
    const owner = Object.values(github.pullRequests).find(item => item.threads?.some(thread => thread.id === id));
    const thread = owner?.threads?.find(item => item.id === id);
    if (!owner || !thread) return fail('指定したスレッドがありません。gh pr viewで番号を確認してください。');
    if (owner.status !== 'open') return fail('PRは開いていません。');
    if (thread.resolved) return fail(`スレッド #${id} は既に解決済みです。`);
    thread.resolved = true;
    return success(`スレッド #${id}（${thread.path}:${thread.line}）を解決済みにしました。実GitHubでは画面の「Resolve conversation」で行います。`);
  }
  // simulate review comment [number] <path>:<line>: the location is not a PR number.
  const at = simulated && action === 'review' && args[1] === 'comment' ? targets.findIndex(item => item.includes(':')) : -1;
  const location = at < 0 ? undefined : targets.splice(at, 1)[0].match(/^(.+):(\d+)$/) ?? undefined;
  if (targets.length > (action === 'create' && !simulated ? 0 : 1)) return fail('模擬GitHubでは一つのPR番号を指定してください。createには追加の位置引数を指定しません。');
  if (action === 'create' && !simulated) {
    const head = option('--head') ?? (state.HEAD.type === 'branch' ? state.HEAD.value : '');
    const base = option('--base') ?? 'main';
    const title = option('--title');
    const body = option('--body');
    if (!title || body === undefined) return fail('gh pr create --title "タイトル" --body "説明" --base main');
    if (!server.branches[head] || !server.branches[base] || head === base || server.branches[head] === server.branches[base]) return fail('差分のあるブランチを先にpushしてください。');
    if (Object.values(github.pullRequests).some(pr => pr.status === 'open' && pr.head === head && pr.base === base)) return fail('このブランチのPRは既に作成済みです。');
    const number = Math.max(0, ...Object.keys(github.pullRequests).map(Number)) + 1;
    github.pullRequests[number] = { number, title, body, head, base, headCommit: server.branches[head], status: 'open', ...(draft ? { draft: true } : {}) };
    return success(`模擬PR #${number} を作成しました。${draft ? 'Draft（下書き）です。gh pr readyでレビュー準備完了にできます。' : 'レビューとCI結果を確認してください。'}`);
  }
  const reference = targets[0] ?? '1';
  if (!/^[1-9]\d*$/.test(reference) || !Number.isSafeInteger(Number(reference))) return fail('PR番号には正の整数を指定してください。');
  const number = Number(reference);
  const pr = github.pullRequests[number];
  if (!pr) return fail('指定したPRがありません。');
  const latest = server.branches[pr.head];
  if (!latest) return fail('PRのリモートブランチがありません。');
  if (simulated) {
    if (pr.status !== 'open') return fail('PRは開いていません。');
    if (action === 'ci' && ['pass', 'fail'].includes(args[1])) {
      // A run already recorded for this commit is read and rerun with gh run, not overwritten.
      if (pr.checks?.run && pr.checks.commitId === latest) return fail(`このコミットのCIはrun ${pr.checks.run.id}で実行済みです。gh run view ${pr.checks.run.id} --log-failedでログを読み、必要ならgh run rerun ${pr.checks.run.id} --failedで再実行してください。`);
      pr.checks = { commitId: latest, status: args[1] === 'pass' ? 'success' : 'failure' };
      return success(`模擬CI: ${pr.checks.status} (${latest})`);
    }
    if (action === 'review' && ['approve', 'request-changes'].includes(args[1])) {
      pr.review = { commitId: latest, result: args[1] === 'approve' ? 'approved' : 'changes_requested', body: option('--body') ?? '' };
      const reviewer = option('--as');
      // CODEOWNERS names users and teams as @user or @org/team, or by email address.
      if (reviewer && !/^(@[\w.-]+(\/[\w.-]+)?|[^@\s]+@[^@\s]+\.[^@\s]+)$/.test(reviewer)) return fail('--asには@user・@org/team・メールアドレスのどれかで模擬レビュアーを指定してください。');
      if (reviewer) (pr.reviews ??= {})[reviewer] = { commitId: latest, result: pr.review.result };
      return success(`模擬レビュアー${reviewer ? ` ${reviewer}` : ''}: ${pr.review.result}`);
    }
    if (action === 'review' && args[1] === 'comment') {
      const body = option('--body');
      if (!location || !body) return fail('模擬操作: simulate review comment [番号] <path>:<行> --body "コメント"（行は1以上）');
      const [, path, lineText] = location;
      const content = server.commits[latest]?.tree[path];
      // As on GitHub, comments go on the files the PR changes.
      if (content === undefined || !server.branches[pr.base] || !changedPaths(server, server.branches[pr.base], latest).includes(path)) return fail(`${path}はPRで変更したファイルではありません。PRの差分にあるファイルを指定してください。`);
      const line = Number(lineText), lines = content.split('\n').length;
      if (line < 1 || line > lines) return fail(`${path}は${lines}行です。1〜${lines}行目を指定してください。`);
      const id = Math.max(0, ...Object.values(github.pullRequests).flatMap(item => item.threads ?? []).map(thread => thread.id)) + 1;
      (pr.threads ??= []).push({ id, path, line, body, commitId: latest, resolved: false });
      return success(`模擬レビュアーがスレッド #${id} を作りました（${path}:${line}）。`);
    }
    return fail('模擬操作: simulate ci pass|fail [番号] / simulate review approve|request-changes [番号] [--as <レビュアー>] --body "コメント" / simulate review comment [番号] <path>:<行> --body "コメント" / simulate thread resolve <スレッド番号>');
  }
  // The repository's protection rules, so a learner can see why a merge is allowed or refused.
  const rules = [github.requireReview && 'レビュー必須', github.requireCI && 'CI必須', github.requireReview && (github.keepStaleApprovals ? '新しいpushでも古い承認を残す' : '新しいpushで古い承認を取り消す'), github.requireLinearHistory && '直線の履歴が必須', github.requireConversationResolution && '会話の解決が必須', github.requireCodeOwnerReview && 'コードオーナーのレビューが必須'].filter(Boolean);
  const approvedBy = (owner: string) => pr.reviews?.[owner]?.result === 'approved' && (pr.reviews[owner].commitId === latest || !!github.keepStaleApprovals);
  const ownerGroups = github.requireCodeOwnerReview && server.branches[pr.base] ? requiredOwners(server, server.branches[pr.base], latest) : [];
  const groupLabel = (group: { owners: string[]; paths: string[] }) => `${group.paths.join('・')}: ${group.owners.join('か')}`;
  const threadLines = (pr.threads ?? []).map(thread => `  #${thread.id} ${thread.path}:${thread.line} 「${thread.body}」（${thread.resolved ? '解決済み' : '未解決'}）`);
  if (action === 'view') return success(`#${pr.number} ${pr.title}\n${pr.body}\n${pr.head} → ${pr.base}\n状態: ${pr.status}${pr.mergeMethod && pr.mergeMethod !== 'merge' ? `（${pr.mergeMethod}）` : ''}${pr.draft ? ' (Draft・下書き)' : ''}\nレビュー: ${pr.review?.commitId === latest ? pr.review.result : pr.review && github.keepStaleApprovals ? `${pr.review.result}（古いコミット${pr.review.commitId}へのレビュー）` : '承認待ち'}\nCI: ${pr.checks?.commitId === latest ? pr.checks.status : '実行待ち'}${threadLines.length ? `\nスレッド: 未解決${(pr.threads ?? []).filter(thread => !thread.resolved).length}件\n${threadLines.join('\n')}` : ''}${ownerGroups.length ? `\nコードオーナー:\n${ownerGroups.map(group => `  ${groupLabel(group)}（${group.owners.some(approvedBy) ? '承認済み' : '承認待ち'}）`).join('\n')}` : ''}\n保護ルール: ${rules.join('・') || 'なし'}`);
  if (action === 'checks') {
    const run = pr.checks?.commitId === latest && pr.checks.status === 'failure' ? pr.checks.run : undefined;
    return success(`CI: ${pr.checks?.commitId === latest ? pr.checks.status : 'pending'} (${latest})${run ? `\n  ${run.job} / ${run.step}: fail（run ${run.id}）\n  ログ: gh run view ${run.id} --log-failed` : ''}`);
  }
  if (pr.status !== 'open') return fail('PRは開いていません。');
  if (action === 'edit') {
    const base = option('--base');
    if (!base) return fail('この模擬環境の変更は gh pr edit [番号] --base <branch> に対応します。');
    if (!Object.hasOwn(server.branches, base) || !Object.hasOwn(server.commits, server.branches[base])) return fail('変更先のブランチを先にpushしてください。');
    if (base === pr.base) return fail('PRは既にその統合先です。');
    if (base === pr.head || server.branches[base] === latest) return fail('差分のある別の統合先を指定してください。');
    if (Object.values(github.pullRequests).some(other => other.number !== number && other.status === 'open' && other.head === pr.head && other.base === base)) return fail('その提案元と統合先のPRは既に作成済みです。');
    pr.base = base;
    // Review/CI in this simulator are deliberately renewed when integration context changes.
    delete pr.review;
    delete pr.checks;
    delete pr.reviews;
    return success(`PR #${number} の統合先を${base}へ変更しました。新しい統合先を確認し、レビューとCIを再実行してください。`);
  }
  if (action === 'ready') {
    if (!!pr.draft === undoReady) return fail(undoReady ? 'PRは既にDraftです。' : 'PRは既にレビュー準備完了です。');
    pr.draft = undoReady;
    return success(`PR #${number} を${undoReady ? 'Draft（下書き）へ戻しました。' : 'レビュー準備完了にしました。'}`);
  }
  if (action === 'close') {
    pr.status = 'closed';
    return success(`PR #${number} を閉じました。`);
  }
  if (action !== 'merge') return fail('対応コマンド: gh pr create/view/checks/ready/edit/merge/close');
  if (methods.length !== 1) return fail('gh pr merge [番号] に --merge・--squash・--rebase のどれか1つを指定してください。');
  const method = methods[0];
  if (pr.draft) return fail('Draft PRはマージできません。gh pr ready [番号]でレビュー準備完了にしてください。');
  if (github.requireLinearHistory && method === 'merge') return fail('保護ルールで直線の履歴が必須です。マージコミットを作らない--squashか--rebaseでマージしてください。');
  const approved = pr.review?.result === 'approved' && (pr.review.commitId === latest || !!github.keepStaleApprovals);
  if (github.requireReview && !approved) return fail('最新コミットへの承認が必要です。');
  if (github.requireCI && (pr.checks?.commitId !== latest || pr.checks.status !== 'success')) return fail('最新コミットのCI成功が必要です。');
  const unresolved = (pr.threads ?? []).filter(thread => !thread.resolved);
  if (github.requireConversationResolution && unresolved.length) return fail(`未解決のスレッドが${unresolved.length}件あります（${unresolved.map(thread => `#${thread.id}`).join('、')}）。指摘に対応して解決してからマージしてください。`);
  // A named reviewer's request for changes stands until that reviewer approves, as on GitHub.
  const requesting = Object.entries(pr.reviews ?? {}).filter(([, review]) => review.result === 'changes_requested').map(([name]) => name);
  if (github.requireReview && requesting.length) return fail(`${requesting.join('、')}が修正を依頼しています。対応して承認を得てからマージしてください。`);
  const missingOwners = ownerGroups.filter(group => !group.owners.some(approvedBy));
  if (missingOwners.length) return fail(`変更したファイルのコードオーナーの承認が必要です（各行のオーナーのうち1人）: ${missingOwners.map(groupLabel).join('、')}。統合先のCODEOWNERSで担当を確認できます。`);
  // Find a common ancestor and merge file snapshots; do not drop target changes.
  const baseId = server.branches[pr.base];
  const common = mergeBase(server.commits, baseId, latest);
  if (!common) return fail('共通の祖先がありません。');
  if (common === latest) return fail('PRの変更は既に統合先に含まれています。マージは不要です。gh pr closeで閉じられます。');
  const { tree, conflictedPaths } = mergeTrees(server.commits[common].tree, server.commits[baseId].tree, server.commits[latest].tree);
  if (conflictedPaths.length) return fail('競合があります。ローカルでbaseを統合・解消してpushしてください。');
  const add = (message: string, parents: string[], commitTree: Record<string, string>, author = 'Mock GitHub') => {
    const id = newCommitId(state, 'pr-');
    server.commits[id] = { id, message, parents, timestamp: Date.now(), author, changes: [], tree: commitTree };
    return id;
  };
  let replayed = 0;
  if (method === 'merge') server.branches[pr.base] = add(`Merge PR #${number}: ${pr.title}`, [baseId, latest], tree);
  else if (method === 'squash') server.branches[pr.base] = add(`${pr.title} (#${number})`, [baseId], tree);
  else {
    // Replay each PR commit onto the base, oldest first. Every tree is computed before anything is written,
    // so a conflict part-way leaves the mock server untouched.
    const replay: Commit[] = [];
    for (let id = latest; id !== common; id = server.commits[id].parents[0]) {
      const commit = server.commits[id];
      if (!commit || commit.parents.length !== 1) return fail(`マージコミットを含むPRは、この模擬環境ではrebase mergeできません。${github.requireLinearHistory ? '--squash' : '--mergeか--squash'}を使ってください。`);
      replay.unshift(commit);
    }
    const trees: Record<string, string>[] = [];
    let tip = server.commits[baseId].tree;
    for (const commit of replay) {
      const result = mergeTrees(server.commits[commit.parents[0]].tree, tip, commit.tree);
      if (result.conflictedPaths.length) return fail('rebase mergeで競合します。ローカルでbaseへrebaseして解消し、pushしてください。');
      trees.push(result.tree);
      tip = result.tree;
    }
    let parent = baseId;
    replay.forEach((commit, index) => { parent = add(commit.message, [parent], trees[index], commit.author); });
    server.branches[pr.base] = parent;
    replayed = replay.length;
  }
  pr.headCommit = latest;
  pr.status = 'merged';
  pr.mergeMethod = method;
  const followUp = 'git fetchでローカルへ取得できます。';
  if (method === 'merge') return success(`模擬PR #${number} をマージしました。${followUp}`);
  const rewritten = `元のブランチのコミットは${pr.base}の祖先になりません。git branch -dはupstreamがあればupstreamと、なければHEADと比べるので、upstreamのないブランチは git branch -D で消します。`;
  return success(method === 'squash'
    ? `模擬PR #${number} をsquash mergeしました。変更を1つのコミット「${pr.title} (#${number})」にまとめて${pr.base}へ追加しました。${rewritten}${followUp}`
    : `模擬PR #${number} をrebase mergeしました。${replayed}個のコミットを新しいIDで${pr.base}へ載せ直しました。${rewritten}${followUp}`);
}
