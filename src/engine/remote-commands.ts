import { GitState, CommandResult } from '@/types/git';
import { cleanTrackedFiles, dictionary } from './git-state';
import { copyHistory, isAncestor } from './revisions';
import { commandSyntax } from './command-input';

function remote(state: GitState, args: string[]): CommandResult {
  const [action, name, value] = args;
  if ((action === '-v' && args.length !== 1) || (['add', 'set-url'].includes(action) && args.length !== 3) || (['remove', 'rm'].includes(action) && args.length !== 2)) return { success: false, message: `対応: git remote ${commandSyntax('remote')}。余分な引数は実行しません。` };
  if (!action || action === '-v') return { success: true, message: Object.entries(state.remotes).map(([name, url]) => `${name}\t${url} (fetch)\n${name}\t${url} (push)`).join('\n') };
  if (action === 'add') {
    if (!name || !value || state.remotes[name]) return { success: false, message: 'Specify a new remote name and URL.' };
    state.remotes[name] = value;
    state.mockServers[name] ??= { branches: dictionary(), commits: dictionary() };
  } else if (action === 'set-url') {
    if (!state.remotes[name] || !value) return { success: false, message: 'Remote not found or URL missing.' };
    state.remotes[name] = value;
  } else if (action === 'remove' || action === 'rm') {
    if (!state.remotes[name]) return { success: false, message: 'Remote not found.' };
    delete state.remotes[name];
    for (const branch of Object.keys(state.remoteBranches)) if (branch.startsWith(name + '/')) delete state.remoteBranches[branch];
    for (const branch of Object.keys(state.upstreams ?? {})) if (state.upstreams![branch].startsWith(name + '/')) delete state.upstreams![branch];
  } else return { success: false, message: 'Supported: remote add/remove/set-url/-v' };
  return { success: true, message: '', newState: state };
}

/** One spelling per repository: with or without .git or a trailing slash, and ssh://git@host/ as git@host:. */
const canonical = (url: string) => url.replace(/\/$/, '').replace(/\.git$/, '').replace(/^ssh:\/\/git@([^/]+)\//, 'git@$1:');
type Server = GitState['mockServers'][string];
/** Whether a server with known addresses answers at this URL. */
export const answersAt = (server: Server, url: string) => !!server.connection?.urls.some(known => canonical(known) === canonical(url));

/** Why the server cannot be reached at the URL, in Git's and GitHub's own wording first; null when it can. */
export function connectionError(server: Server | undefined, url: string | undefined): string | null {
  const connection = server?.connection;
  if (!connection || url === undefined) return null;
  const ssh = !/^https?:\/\//.test(url);
  const shown = url.replace(/\/?$/, '/');
  if (!answersAt(server, url)) return ssh
    ? 'ERROR: Repository not found.\nfatal: Could not read from remote repository.\n（説明）URLの打ち間違いか、アクセス権のないリポジトリです。git remote -vでURLを確かめてください。'
    : `remote: Repository not found.\nfatal: repository '${shown}' not found\n（説明）URLの打ち間違いか、アクセス権のないリポジトリです。git remote -vでURLを確かめてください。`;
  if (!ssh && connection.httpsPassword === 'rejected') return `remote: Support for password authentication was removed on August 13, 2021.\nremote: Please see https://docs.github.com/get-started/getting-started-with-git/about-remote-repositories#cloning-with-https-urls for information on currently recommended modes of authentication.\nfatal: Authentication failed for '${shown}'\n（説明）GitHubはHTTPSでのパスワード認証を受け付けません。トークンか資格情報マネージャーを使うか、SSHのURLへ切り替えます。`;
  return null;
}

function push(state: GitState, args: string[]): CommandResult {
  if (args.filter(arg => !arg.startsWith('-')).length > 2 || args.includes('--') || (args.includes('--delete') && args.includes('--tags'))) return { success: false, message: 'このアプリは git push [対応オプション] [接続先] [一つのブランチまたはタグ] に対応しています。複数の対象や削除と全タグ送信の併用は実行しません。' };
  const setUpstream = args.includes('-u') || args.includes('--set-upstream');
  const force = args.includes('--force');
  const lease = args.includes('--force-with-lease');
  const positional = args.filter(arg => !arg.startsWith('-'));
  const current = state.HEAD.type === 'branch' ? state.HEAD.value : undefined;
  const tracking = current ? state.upstreams?.[current]?.split('/') : undefined;
  const remoteName = positional[0] ?? tracking?.[0] ?? 'origin';
  const branch = positional[1] ?? (tracking ? tracking.slice(1).join('/') : current);
  const server = state.mockServers[remoteName];
  if (!server || !state.remotes[remoteName]) return { success: false, message: `Unknown remote: ${remoteName}` };
  const unreachable = connectionError(server, state.remotes[remoteName]);
  if (unreachable) return { success: false, message: unreachable };
  if (args.includes('--tags') || (branch && state.tags?.[branch] && !state.branches[branch])) {
    const tags = args.includes('--tags') ? Object.entries(state.tags ?? {}) : [[branch!, state.tags![branch!]]] as [string, { commitId: string; message?: string }][];
    server.tags ??= dictionary();
    if (tags.some(([name, tag]) => server.tags![name] && server.tags![name].commitId !== tag.commitId && !force)) return { success: false, message: 'Remote tag already exists.' };
    for (const [name, tag] of tags) { copyHistory(state.commits, server.commits, tag.commitId); server.tags[name] = { ...tag }; }
    return { success: true, message: 'Pushed tags to mock remote.', newState: state };
  }
  if (args.includes('--delete')) {
    if (!branch || !server.branches[branch] || (branch === 'main' && state.github)) return { success: false, message: 'Cannot delete this remote branch.' };
    delete server.branches[branch];
    delete state.remoteBranches[`${remoteName}/${branch}`];
    return { success: true, message: 'Deleted mock remote branch.', newState: state };
  }
  if (!branch || !state.branches[branch]) return { success: false, message: 'Specify a valid local branch.' };
  if (state.github && branch === 'main' && (state.github.requireReview || state.github.requireCI)) return { success: false, message: 'Protected branch: use a reviewed PR with passing CI.' };
  const localId = state.branches[branch];
  const remoteId = server.branches[branch];
  if (lease && remoteId !== state.remoteBranches[`${remoteName}/${branch}`]) return { success: false, message: 'Rejected: stale info (force-with-lease). Fetch and inspect teammate changes.' };
  const commits = { ...server.commits, ...state.commits };
  if (remoteId && !isAncestor(commits, remoteId, localId) && !force && !lease) return { success: false, message: 'Rejected (non-fast-forward). Fetch and integrate remote changes first.' };
  copyHistory(state.commits, server.commits, localId);
  server.branches[branch] = localId;
  state.remoteBranches[`${remoteName}/${branch}`] = localId;
  if (setUpstream) state.upstreams = { ...state.upstreams, [branch]: `${remoteName}/${branch}` };
  return { success: true, message: `To ${state.remotes[remoteName]}\n${branch} -> ${branch}`, newState: state };
}

/** Also used by clone, which stays in the engine because it replaces the whole state. */
export function fetchRefs(state: GitState, args: string[]): CommandResult {
  if (args.filter(arg => arg !== '--prune').length > 1 || args.includes('--')) return { success: false, message: 'このアプリは git fetch [--prune] [一つの接続先] に対応しています。refspecや追加引数は実行しません。' };
  const remoteName = args.find(arg => !arg.startsWith('-')) ?? 'origin';
  const server = state.mockServers[remoteName];
  if (!server || !state.remotes[remoteName]) return { success: false, message: `Unknown remote: ${remoteName}` };
  const unreachable = connectionError(server, state.remotes[remoteName]);
  if (unreachable) return { success: false, message: unreachable };
  for (const [branch, id] of Object.entries(server.branches)) {
    copyHistory(server.commits, state.commits, id);
    state.remoteBranches[`${remoteName}/${branch}`] = id;
  }
  for (const [name, tag] of Object.entries(server.tags ?? {})) {
    copyHistory(server.commits, state.commits, tag.commitId);
    state.tags ??= dictionary();
    state.tags[name] ??= { ...tag };
  }
  if (args.includes('--prune')) {
    for (const name of Object.keys(state.remoteBranches)) {
      if (name.startsWith(remoteName + '/') && !server.branches[name.slice(remoteName.length + 1)]) delete state.remoteBranches[name];
    }
  }
  return { success: true, message: 'Fetched remote history; local branches and working files are unchanged.', newState: state };
}

function pull(state: GitState, args: string[], integrate: (ref: string, rebase: boolean) => CommandResult): CommandResult {
  if (args.filter(arg => !arg.startsWith('-')).length > 2 || args.includes('--') || (args.includes('--rebase') && args.includes('--ff-only'))) return { success: false, message: 'このアプリは git pull [--rebase または --ff-only] [接続先] [一つのブランチ] に対応しています。追加引数は実行しません。' };
  if (state.HEAD.type !== 'branch') return { success: false, message: 'Switch to a branch first.' };
  if (!cleanTrackedFiles(state)) return { success: false, message: 'Commit or stash local changes before pulling.' };
  const branch = state.HEAD.value;
  const positional = args.filter(arg => !arg.startsWith('-'));
  const tracking = state.upstreams?.[branch]?.split('/');
  const remote = positional[0] ?? tracking?.[0] ?? 'origin';
  const target = positional[1] ?? (tracking ? tracking.slice(1).join('/') : branch);
  const fetched = fetchRefs(state, [remote]);
  if (!fetched.success) return fetched;
  const ref = `${remote}/${target}`;
  const id = state.remoteBranches[ref];
  if (!id) return { success: false, message: 'Remote branch not found.', newState: state };
  if (args.includes('--ff-only') && !isAncestor(state.commits, state.branches[branch], id) && !isAncestor(state.commits, id, state.branches[branch])) return { success: false, message: 'Not possible to fast-forward.', newState: state };
  const result = integrate(ref, args.includes('--rebase'));
  return { ...result, newState: state };
}

/**
 * remote, push, fetch and pull. They change only remotes, remote-tracking refs, the mock servers and, for pull,
 * whatever the engine's merge or rebase does through `integrate`. Anything else returns undefined.
 */
export function remoteCommand(state: GitState, command: string, args: string[], integrate: (ref: string, rebase: boolean) => CommandResult): CommandResult | undefined {
  switch (command) {
    case 'remote': return remote(state, args);
    case 'push': return push(state, args);
    case 'fetch': return fetchRefs(state, args);
    case 'pull': return pull(state, args, integrate);
  }
  return undefined;
}
