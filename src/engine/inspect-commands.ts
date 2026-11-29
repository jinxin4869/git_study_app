import { GitState, CommandResult, Commit } from '@/types/git';
import { generateDiff } from '@/utils/diff-utils';
import { headId, headTree, indexTree, inSparseScope } from './git-state';
import { isAncestor, resolveRevision } from './revisions';
import { diffLines } from 'diff';
import { fileStates } from './file-states';
import { unsupportedArgument } from './command-input';

/** The commits of A..B, oldest first: from B along first parents until a commit reachable from A. Merges are left out, as range-diff does. */
function rangeCommits(state: GitState, range: string): string[] | null {
  const match = range.match(/^(.+?)\.\.([^.].*)$/);
  const from = match && resolveRevision(state, match[1]), to = match && resolveRevision(state, match[2]);
  if (!from || !to) return null;
  const picked: string[] = [];
  for (let id: string | undefined = to; id && state.commits[id] && !isAncestor(state.commits, id, from); id = state.commits[id].parents[0]) picked.push(id);
  return picked.filter(id => state.commits[id].parents.length < 2).reverse();
}

/** A commit's change against its first parent, as diff lines per file: what range-diff compares. */
function patchOf(state: GitState, id: string): string {
  const commit = state.commits[id];
  const before = state.commits[commit.parents[0]]?.tree ?? {};
  return [...new Set([...Object.keys(before), ...Object.keys(commit.tree)])].sort().filter(path => before[path] !== commit.tree[path])
    .map(path => [`## ${path} ##`, ...diffLines(before[path] ?? '', commit.tree[path] ?? '').flatMap(part => part.added || part.removed
      ? part.value.replace(/\n$/, '').split('\n').map(line => `${part.added ? '+' : '-'}${line}`) : [])].join('\n')).join('\n');
}

/**
 * git range-diff A..B C..D, or <base> <old> <new>: pairs each commit of the old series with the new one whose change
 * is the same (=), or else with the same subject (!, followed by the difference of the two changes). The rest are
 * shown as removed (<) or added (>). Real Git pairs by the smallest difference; this is a simpler rule.
 */
function rangeDiff(state: GitState, args: string[]): CommandResult {
  const ranges = args.length === 3 ? [`${args[0]}..${args[1]}`, `${args[0]}..${args[2]}`] : args.length === 2 && args.every(arg => /^[^.]+(\.[^.]+)*\.\.[^.]/.test(arg) && !arg.includes('...')) ? args : null;
  if (!ranges) return { success: false, message: 'このアプリは git range-diff <A>..<B> <C>..<D> または git range-diff <base> <旧> <新> に対応しています（A...Bの形には未対応）。' };
  const [old, next] = ranges.map(range => rangeCommits(state, range));
  if (!old || !next) return { success: false, message: '範囲の指定を解決できません。コミット・ブランチの名前を確認してください。' };
  const short = (id: string) => id.slice(0, 7).padEnd(7);
  const subject = (id: string) => state.commits[id].message.split('\n')[0];
  const pair = new Map<string, string>();
  const used = new Set<string>();
  for (const rule of [(a: string, b: string) => patchOf(state, a) === patchOf(state, b), (a: string, b: string) => subject(a) === subject(b)]) {
    for (const a of old) {
      if (pair.has(a)) continue;
      const b = next.find(candidate => !used.has(candidate) && rule(a, candidate));
      if (b) { pair.set(a, b); used.add(b); }
    }
  }
  const lines: string[] = [];
  const difference = (before: string, after: string) => diffLines(before + '\n', after + '\n').flatMap(part => part.added || part.removed
    ? part.value.replace(/\n$/, '').split('\n').map(line => `    ${part.added ? '+' : '-'}${line}`) : []);
  next.forEach((b, j) => {
    const a = [...pair].find(([, value]) => value === b)?.[0];
    if (!a) { lines.push(`-:  ------- > ${j + 1}:  ${short(b)} ${subject(b)}`); return; }
    // The message counts too: a reworded commit with the same change is shown as changed.
    const sameMessage = state.commits[a].message === state.commits[b].message, samePatch = patchOf(state, a) === patchOf(state, b);
    lines.push(`${old.indexOf(a) + 1}:  ${short(a)} ${sameMessage && samePatch ? '=' : '!'} ${j + 1}:  ${short(b)} ${subject(b)}`);
    if (!sameMessage) lines.push('    ## Commit message ##', ...difference(state.commits[a].message, state.commits[b].message));
    if (!samePatch) lines.push(...difference(patchOf(state, a), patchOf(state, b)));
  });
  old.forEach((a, i) => { if (!pair.has(a)) lines.push(`${i + 1}:  ${short(a)} < -:  ------- ${subject(a)}`); });
  return { success: true, message: lines.join('\n') || '比べるコミットがありません。' };
}

/** git grep: substring search in tracked working-tree files, optionally limited to paths after --. */
function grep(state: GitState, args: string[]): CommandResult {
  const separator = args.indexOf('--');
  const options = separator < 0 ? args : args.slice(0, separator);
  // `.` and a leading `./` name the repository root, so `-- .` searches everything.
  const paths = (separator < 0 ? [] : args.slice(separator + 1)).map(path => path.replace(/^\.\//, '')).filter(path => path !== '.' && path !== '');
  const words = options.filter(arg => !arg.startsWith('-'));
  if (words.length !== 1) return { success: false, message: 'このアプリは git grep [-n] [-i] [-l] <文字列> [-- <パス...>] に対応しています。' };
  const ignoreCase = options.includes('-i');
  const needle = ignoreCase ? words[0].toLowerCase() : words[0];
  const within = (path: string) => !paths.length || paths.some(prefix => path === prefix || path.startsWith(prefix.replace(/\/?$/, '/')));
  const lines: string[] = [];
  for (const path of Object.keys(indexTree(state)).sort()) {
    const content = state.workingDirectory[path];
    if (content === undefined || !inSparseScope(state, path) || !within(path)) continue;
    const hits = content.split('\n').flatMap((line, index) => (ignoreCase ? line.toLowerCase() : line).includes(needle) ? [{ number: index + 1, line }] : []);
    if (!hits.length) continue;
    if (options.includes('-l')) lines.push(path);
    else lines.push(...hits.map(hit => options.includes('-n') ? `${path}:${hit.number}:${hit.line}` : `${path}:${hit.line}`));
  }
  // Like real Git's exit status 1, no match is reported as an unsuccessful search.
  return lines.length ? { success: true, message: lines.join('\n') } : { success: false, message: '一致する行はありません。' };
}

/** HEAD's commit id, or null for an unborn branch (the engine's own resolveHeadCommitId semantics). */
const headCommitId = (state: GitState): string | null => headId(state) || null;

function status(state: GitState, args: string[] = []): CommandResult {
  for (const arg of args) {
    if (arg !== '--ignored') return unsupportedArgument('status', arg, '--ignored', [
      '-s', '--short', '-b', '--branch', '--porcelain', '-z', '--null', '-u', '--untracked-files',
      '--show-stash', '--ignore-submodules', '--column', '--no-column', '--ahead-behind', '--no-ahead-behind', '--verbose', '-v',
    ]);
  }
  const files = fileStates(state);
  const conflicts = files.filter(file => file.conflict);
  const staged = files.filter(file => file.staged && !file.conflict);
  const modified = files.filter(file => file.unstaged && !file.conflict);
  const untracked = files.filter(file => file.untracked && !file.conflict);
  const ignored = files.filter(file => file.ignored);
  const lines = [state.HEAD.type === 'branch' ? `On branch ${state.HEAD.value}` : `HEAD detached at ${state.HEAD.value}`];
  if (conflicts.length) lines.push('Unmerged paths:', ...conflicts.map(file => `  unmerged: ${file.path}`));
  if (staged.length) lines.push('Changes to be committed:', ...staged.map(file => `  ${file.staged === 'deleted' ? 'deleted' : 'staged'}: ${file.path}`));
  if (modified.length) lines.push('Changes not staged for commit:', ...modified.map(file => `  ${file.unstaged === 'deleted' ? 'deleted' : 'modified'}: ${file.path}`));
  if (untracked.length) lines.push('Untracked files:', ...untracked.map(file => `  ${file.path}`));
  if (args.includes('--ignored') && ignored.length) lines.push('Ignored files:', ...ignored.map(file => `  ${file.path}`));
  if (!staged.length && !modified.length && !untracked.length && !conflicts.length) lines.push('nothing to commit, working tree clean');
  return { success: true, message: lines.join('\n') };
}

function log(state: GitState, args: string[] = []): CommandResult {
  const separatorAt = args.indexOf('--');
  const options = separatorAt < 0 ? args : args.slice(0, separatorAt);
  for (let i = 0; i < options.length; i++) {
    if (options[i] === '--grep') { i++; continue; }
    if (!['--oneline', '--graph', '--all'].includes(options[i])) return { success: false, message: 'このアプリはlogの--oneline、--graph、--all、--grep <文字列>、-- <一つのパス>に対応しています。' };
  }
  if (separatorAt >= 0 && args.length !== separatorAt + 2) return { success: false, message: 'logの -- の後に一つのパスを指定してください。' };
  const currentCommitId = headCommitId(state);
  if (!currentCommitId) {
    return { success: false, message: "fatal: your current branch 'main' does not have any commits yet" };
  }

  const ids: string[] = [];
  const pending = args.includes('--all') ? Object.values(state.branches).concat(Object.values(state.remoteBranches)) : [currentCommitId];
  const seen = new Set<string>();
  while (pending.length) {
    const id = pending.shift()!;
    const commit = state.commits[id];
    if (!commit || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    pending.push(...commit.parents);
  }
  const separator = args.indexOf('--');
  const file = separator >= 0 ? args[separator + 1] : undefined;
  const grep = args.indexOf('--grep');
  const selected = ids.filter(id => {
    const commit = state.commits[id];
    if (grep >= 0 && !commit.message.includes(args[grep + 1] ?? '')) return false;
    if (file) return commit.tree[file] !== state.commits[commit.parents[0]]?.tree[file];
    return true;
  });
  const output = selected.map(id => {
    const commit = state.commits[id];
    const graph = args.includes('--graph') ? `* [${commit.parents.join(', ')}] ` : '';
    return args.includes('--oneline') ? `${graph}${id} ${commit.message}` : `${graph}commit ${id}\nAuthor: ${commit.author}\nDate: ${new Date(commit.timestamp).toISOString()}\n\n    ${commit.message}`;
  });
  return { success: true, message: output.join('\n\n') };
}

function show(state: GitState, args: string[]): CommandResult {
  if (args.length > 1) return { success: false, message: 'このアプリはshow [コミットまたはコミット:パス]に対応しています。' };
  const value = args[0] ?? 'HEAD';
  const [reference, path] = value.split(':');
  const id = resolveRevision(state, reference);
  if (!id) return { success: false, message: 'Commit not found.' };
  const commit = state.commits[id];
  if (path) return commit.tree[path] === undefined ? { success: false, message: 'File not found.' } : { success: true, message: commit.tree[path] };
  const parent = state.commits[commit.parents[0]]?.tree ?? {};
  let message = `commit ${id}\n${commit.message}\n`;
  if (state.tags?.[reference]?.message) message = `tag ${reference}\n${state.tags[reference].message}\n` + message;
  for (const file of new Set([...Object.keys(parent), ...Object.keys(commit.tree)])) if (parent[file] !== commit.tree[file]) message += generateDiff(file, parent[file] ?? '', commit.tree[file] ?? '');
  return { success: true, message };
}

function diff(state: GitState, args: string[]): CommandResult {
  const cached = args.includes('--cached') || args.includes('--staged');
  const separator = args.indexOf('--');
  const revisions = (separator < 0 ? args : args.slice(0, separator)).filter(arg => !arg.startsWith('-'));
  const files = separator < 0 ? [] : args.slice(separator + 1);
  if (revisions.length > 2 || (cached && revisions.length)) return { success: false, message: 'Use diff [commit [commit]] -- [path], or diff --staged.' };
  let left = cached ? headTree(state) : indexTree(state);
  let right = cached ? indexTree(state) : state.workingDirectory;
  if (revisions.length) {
    const ids = revisions.map(value => resolveRevision(state, value));
    if (ids.some(id => !id)) return { success: false, message: 'Revision not found.' };
    left = state.commits[ids[0]!].tree;
    if (ids[1]) right = state.commits[ids[1]].tree;
  }
  const paths = cached || revisions.length ? new Set([...Object.keys(left), ...Object.keys(right)]) : new Set(Object.keys(left));
  let output = '';
  for (const path of paths) {
    if (!cached && !revisions.length && !inSparseScope(state, path)) continue;
    if (files.length && !files.some(file => path === file || path.startsWith(file + '/'))) continue;
    if (left[path] !== right[path]) output += args.includes('--name-only') ? path + '\n' : generateDiff(path, left[path] ?? '', right[path] ?? '');
  }
  return { success: true, message: output };
}

function blame(state: GitState, args: string[]): CommandResult {
  if (args.filter(arg => arg !== '--').length !== 1) return { success: false, message: 'このアプリは git blame [--] <一つの追跡ファイル> に対応しています。' };
  const path = args.filter(arg => arg !== '--').at(-1);
  if (!path || headTree(state)[path] === undefined) return { success: false, message: '追跡されているファイルを指定してください。' };
  const history: Commit[] = [];
  let id = headCommitId(state);
  while (id && state.commits[id]) { history.unshift(state.commits[id]); id = state.commits[id].parents[0]; }
  const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let previous = '';
  let origins: string[] = [];
  for (const commit of history) {
    const content = commit.tree[path] ?? '';
    const next: string[] = [];
    let cursor = 0;
    for (const part of diffLines(previous, content)) {
      const count = lines(part.value).length;
      if (part.added) next.push(...Array<string>(count).fill(commit.id));
      else if (part.removed) cursor += count;
      else { next.push(...origins.slice(cursor, cursor + count)); cursor += count; }
    }
    previous = content;
    origins = next;
  }
  return { success: true, message: lines(previous).map((line, i) => `${origins[i]} (${state.commits[origins[i]]?.author ?? 'User'} ${i + 1}) ${line.trimEnd()}`).join('\n') };
}

export const READ_ONLY_COMMANDS: ReadonlySet<string> = new Set(['status', 'log', 'show', 'diff', 'blame', 'reflog', 'grep', 'range-diff']);

/** Read-only commands. They never change `state`; anything else returns undefined for the engine to handle. */
export function inspectCommand(state: GitState, command: string, args: string[]): CommandResult | undefined {
  switch (command) {
    case 'status': return status(state, args);
    case 'log': return log(state, args);
    case 'show': return show(state, args);
    case 'diff': return diff(state, args);
    case 'blame': return blame(state, args);
    case 'grep': return grep(state, args);
    case 'range-diff': return rangeDiff(state, args);
    case 'reflog':
      if (args.length) return { success: false, message: 'このアプリは引数なしのgit reflogに対応しています。' };
      return { success: true, message: (state.reflog ?? []).map((entry, i) => `${entry.id} HEAD@{${i}}: ${entry.command}`).join('\n') };
  }
  return undefined;
}
