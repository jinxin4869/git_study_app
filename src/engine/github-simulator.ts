import { Commit, CommandResult, GitState } from '@/types/git';
import { mergeTrees } from './merge-content';
import { mergeBase } from './revisions';
import { newCommitId } from './simulation-ids';

// These commands change only the exercise's in-memory mock GitHub repository.
export function githubCommand(state: GitState, args: string[], simulated: boolean): CommandResult {
  const github = state.github;
  const server = state.mockServers.origin;
  const fail = (message: string): CommandResult => ({ success: false, message });
  if (!github || !server) return fail('GitHub模擬演習を選択してください。実際のGitHubには接続しません。');
  const success = (message: string): CommandResult => ({ success: true, message, newState: state });
  if (!simulated && args[0] !== 'pr') return fail('対応コマンド: gh pr create/view/checks/ready/edit/merge/close');
  const action = simulated ? args[0] : args[1];
  const values = new Map<string, string>();
  const targets: string[] = [];
  const methods: ('merge' | 'squash' | 'rebase')[] = [];
  let draft = false;
  let undoReady = false;
  const allowed = !simulated && action === 'create' ? ['--title', '--body', '--base', '--head'] : !simulated && action === 'edit' ? ['--base'] : simulated && action === 'review' ? ['--body'] : [];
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
      pr.checks = { commitId: latest, status: args[1] === 'pass' ? 'success' : 'failure' };
      return success(`模擬CI: ${pr.checks.status} (${latest})`);
    }
    if (action === 'review' && ['approve', 'request-changes'].includes(args[1])) {
      pr.review = { commitId: latest, result: args[1] === 'approve' ? 'approved' : 'changes_requested', body: option('--body') ?? '' };
      return success(`模擬レビュアー: ${pr.review.result}`);
    }
    return fail('模擬操作: simulate ci pass|fail [番号] / simulate review approve|request-changes [番号] --body "コメント"');
  }
  // The repository's protection rules, so a learner can see why a merge is allowed or refused.
  const rules = [github.requireReview && 'レビュー必須', github.requireCI && 'CI必須', github.requireReview && (github.keepStaleApprovals ? '新しいpushでも古い承認を残す' : '新しいpushで古い承認を取り消す'), github.requireLinearHistory && '直線の履歴が必須'].filter(Boolean);
  if (action === 'view') return success(`#${pr.number} ${pr.title}\n${pr.body}\n${pr.head} → ${pr.base}\n状態: ${pr.status}${pr.mergeMethod && pr.mergeMethod !== 'merge' ? `（${pr.mergeMethod}）` : ''}${pr.draft ? ' (Draft・下書き)' : ''}\nレビュー: ${pr.review?.commitId === latest ? pr.review.result : pr.review && github.keepStaleApprovals ? `${pr.review.result}（古いコミット${pr.review.commitId}へのレビュー）` : '承認待ち'}\nCI: ${pr.checks?.commitId === latest ? pr.checks.status : '実行待ち'}\n保護ルール: ${rules.join('・') || 'なし'}`);
  if (action === 'checks') return success(`CI: ${pr.checks?.commitId === latest ? pr.checks.status : 'pending'} (${latest})`);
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
