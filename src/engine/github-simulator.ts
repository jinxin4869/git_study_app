import { Commit, CommandResult, GitState } from '@/types/git';
import { mergeTrees } from './merge-content';
import { mergeBase } from './revisions';
import { newCommitId } from './simulation-ids';

type Server = NonNullable<GitState['mockServers'][string]>;

/** A CODEOWNERS pattern as a regular expression: a subset of gitignore rules (*, **, a leading or trailing /). */
const ownerPattern = (pattern: string) => {
  const body = pattern.replace(/^\//, '').replace(/\/$/, '');
  const glob = body.split('**').map(part => part.split('*').map(text => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')).join('.*');
  // A pattern with a slash before its end is relative to the root; otherwise it matches at any depth.
  return new RegExp(`${pattern.startsWith('/') || body.includes('/') ? '^' : '(^|/)'}${glob}${pattern.endsWith('/') ? '/' : '(/|$)'}`);
};

/** Code owners of the files the PR changes, from CODEOWNERS on the base branch; the last matching line wins, as on GitHub. */
export function requiredOwners(server: Server, baseId: string, headId: string): string[] {
  const baseTree = server.commits[baseId]?.tree ?? {};
  const file = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'].map(path => baseTree[path]).find(content => content !== undefined);
  const common = mergeBase(server.commits, baseId, headId);
  if (!file || !common) return [];
  const rules = file.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#')).map(line => {
    const [pattern, ...owners] = line.split(/\s+/);
    return { match: ownerPattern(pattern), owners };
  });
  const before = server.commits[common].tree, after = server.commits[headId].tree;
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(path => before[path] !== after[path]);
  const owners = changed.flatMap(path => rules.findLast(rule => rule.match.test(path))?.owners ?? []);
  return [...new Set(owners)];
}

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
  const at = simulated && action === 'review' && args[1] === 'comment' ? targets.findIndex(item => /^[^:]+:[1-9]\d*$/.test(item)) : -1;
  const location = at < 0 ? undefined : targets.splice(at, 1)[0].match(/^(.+):(\d+)$/)!;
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
      const reviewer = option('--as');
      if (reviewer && !/^@[\w.-]+(\/[\w.-]+)?$/.test(reviewer)) return fail('--asには@userか@org/teamの形で模擬レビュアーを指定してください。');
      if (reviewer) {
        pr.approvals ??= {};
        if (args[1] === 'approve') pr.approvals[reviewer] = latest; else delete pr.approvals[reviewer];
      }
      return success(`模擬レビュアー${reviewer ? ` ${reviewer}` : ''}: ${pr.review.result}`);
    }
    if (action === 'review' && args[1] === 'comment') {
      const body = option('--body');
      if (!location || !body) return fail('模擬操作: simulate review comment [番号] <path>:<行> --body "コメント"');
      const [, path, lineText] = location;
      const content = server.commits[latest]?.tree[path];
      if (content === undefined) return fail(`PRの最新コミットに${path}がありません。`);
      const line = Number(lineText), lines = content.split('\n').length;
      if (line > lines) return fail(`${path}は${lines}行です。`);
      const id = Math.max(0, ...Object.values(github.pullRequests).flatMap(item => item.threads ?? []).map(thread => thread.id)) + 1;
      (pr.threads ??= []).push({ id, path, line, body, commitId: latest, resolved: false });
      return success(`模擬レビュアーがスレッド #${id} を作りました（${path}:${line}）。`);
    }
    return fail('模擬操作: simulate ci pass|fail [番号] / simulate review approve|request-changes [番号] [--as <レビュアー>] --body "コメント" / simulate review comment [番号] <path>:<行> --body "コメント" / simulate thread resolve <スレッド番号>');
  }
  // The repository's protection rules, so a learner can see why a merge is allowed or refused.
  const rules = [github.requireReview && 'レビュー必須', github.requireCI && 'CI必須', github.requireReview && (github.keepStaleApprovals ? '新しいpushでも古い承認を残す' : '新しいpushで古い承認を取り消す'), github.requireLinearHistory && '直線の履歴が必須', github.requireConversationResolution && '会話の解決が必須', github.requireCodeOwnerReview && 'コードオーナーのレビューが必須'].filter(Boolean);
  const approvedBy = (owner: string) => pr.approvals?.[owner] !== undefined && (pr.approvals[owner] === latest || !!github.keepStaleApprovals);
  const owners = github.requireCodeOwnerReview && server.branches[pr.base] ? requiredOwners(server, server.branches[pr.base], latest) : [];
  const threadLines = (pr.threads ?? []).map(thread => `  #${thread.id} ${thread.path}:${thread.line} 「${thread.body}」（${thread.resolved ? '解決済み' : '未解決'}）`);
  if (action === 'view') return success(`#${pr.number} ${pr.title}\n${pr.body}\n${pr.head} → ${pr.base}\n状態: ${pr.status}${pr.mergeMethod && pr.mergeMethod !== 'merge' ? `（${pr.mergeMethod}）` : ''}${pr.draft ? ' (Draft・下書き)' : ''}\nレビュー: ${pr.review?.commitId === latest ? pr.review.result : pr.review && github.keepStaleApprovals ? `${pr.review.result}（古いコミット${pr.review.commitId}へのレビュー）` : '承認待ち'}\nCI: ${pr.checks?.commitId === latest ? pr.checks.status : '実行待ち'}${threadLines.length ? `\nスレッド: 未解決${(pr.threads ?? []).filter(thread => !thread.resolved).length}件\n${threadLines.join('\n')}` : ''}${owners.length ? `\nコードオーナー: ${owners.map(owner => `${owner}（${approvedBy(owner) ? '承認済み' : '承認待ち'}）`).join('、')}` : ''}\n保護ルール: ${rules.join('・') || 'なし'}`);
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
    delete pr.approvals;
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
  const missingOwners = owners.filter(owner => !approvedBy(owner));
  if (missingOwners.length) return fail(`変更したファイルのコードオーナーの承認が必要です: ${missingOwners.join('、')}。統合先のCODEOWNERSで担当を確認できます。`);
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
