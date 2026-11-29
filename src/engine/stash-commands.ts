import { GitState, CommandResult } from '@/types/git';
import { generateDiff } from '@/utils/diff-utils';
import { headTree, indexTree, cleanTrackedFiles, inSparseScope, dictionary, cloneGitData, sameTree } from './git-state';
import { isIgnored } from './gitignore';
import { mergeTrees } from './merge-content';
import { commandSyntax } from './command-input';
import { hasUnmergedPaths } from './conflicts';
import { uniqueSimulationId } from './simulation-ids';

/** git stash push/save/list/show/drop/apply/pop. Changes only the working tree, index, stash list and unmerged paths. */
export function stashCommand(state: GitState, args: string[]): CommandResult {
  const explicitAction = args[0] && !args[0].startsWith('-');
  const action = explicitAction ? args[0] : 'push';
  const rest = explicitAction ? args.slice(1) : args;
  const flags = new Set<string>();
  const targets: string[] = [];
  let message: string | undefined;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '-m') message = rest[++i];
    else if (['-u', '--include-untracked', '--index'].includes(arg)) flags.add(arg);
    else targets.push(arg);
  }
  const usage = `このアプリのstash: ${commandSyntax('stash')}。未対応のパスや余分な引数は実行しません。`;
  if (!['push', 'save', 'list', 'show', 'drop', 'apply', 'pop'].includes(action)) return { success: false, message: usage };
  if (action === 'push' || action === 'save') {
    if ((action === 'push' && targets.length) || flags.has('--index') || targets.some(arg => arg.startsWith('-'))) return { success: false, message: usage };
    if (hasUnmergedPaths(state)) return { success: false, message: 'stashする前に競合を解消してstageしてください。' };
  } else if ((action === 'list' && targets.length) || targets.length > 1 || message !== undefined || [...flags].some(flag => flag !== '--index' || !['apply', 'pop'].includes(action))) return { success: false, message: usage };
  const head = headTree(state);
  if (action === 'push' || action === 'save') {
    if (state.pendingMerge) return { success: false, message: 'Resolve or abort the merge first.' };
    const includeUntracked = flags.has('-u') || flags.has('--include-untracked');
    const effectiveIndex = indexTree(state);
    const tracked = new Set([...Object.keys(head), ...Object.keys(effectiveIndex)]);
    const hidden = Object.fromEntries(Object.entries(head).filter(([path]) => !inSparseScope(state, path)));
    const shouldSave = (path: string) => tracked.has(path) || (includeUntracked && !isIgnored(state, path));
    const saved = { ...hidden, ...Object.fromEntries(Object.entries(state.workingDirectory).filter(([path]) => shouldSave(path))) };
    const changed = !sameTree(head, effectiveIndex) || !sameTree(head, saved);
    if (!changed) return { success: false, message: 'No local changes to save.' };
    message ??= action === 'save' ? targets.join(' ') : `WIP on ${state.HEAD.value}`;
    state.stash.push({ id: uniqueSimulationId(state.stash.map(item => item.id)), message: message || 'WIP', baseTree: { ...head }, index: cloneGitData(state.index), workingDirectory: saved, timestamp: Date.now() });
    const preserved = Object.fromEntries(Object.entries(state.workingDirectory).filter(([path]) => !shouldSave(path)));
    state.index = dictionary();
    state.workingDirectory = { ...head, ...preserved };
    return { success: true, message: 'Saved changes.', newState: cloneGitData(state) };
  }
  if (action === 'list') return { success: true, message: [...state.stash].reverse().map((entry, i) => `stash@{${i}}: ${entry.message}`).join('\n') || 'stash list is empty' };
  const rawReference = targets[0] ?? 'stash@{0}';
  const reference = /^\d+$/.test(rawReference) ? `stash@{${rawReference}}` : rawReference;
  const match = reference.match(/^stash@\{([0-9]+)\}$/);
  const index = match ? state.stash.length - 1 - Number(match[1]) : -1;
  const entry = state.stash[index];
  if (!entry) return { success: false, message: 'Stash entry not found.' };
  if (action === 'drop') {
    state.stash.splice(index, 1);
    return { success: true, message: 'Dropped stash.', newState: cloneGitData(state) };
  }
  const original = entry.baseTree ?? head;
  if (action === 'show') {
    let message = '';
    for (const path of new Set([...Object.keys(original), ...Object.keys(entry.workingDirectory)])) if (original[path] !== entry.workingDirectory[path]) message += generateDiff(path, original[path] ?? '', entry.workingDirectory[path] ?? '');
    return { success: true, message };
  }
  if (action !== 'pop' && action !== 'apply') return { success: false, message: 'Supported: stash push/list/show/apply/pop/drop' };
  if (!cleanTrackedFiles(state)) return { success: false, message: 'Commit or stash current changes before applying.' };
  
  const hidden = Object.fromEntries(Object.entries(head).filter(([path]) => !inSparseScope(state, path)));
  // 'stash-s' is the conflict label the engine produced before (a 7-character prefix of its snapshot id).
  const merged = mergeTrees(dictionary(original), dictionary({ ...hidden, ...state.workingDirectory }), dictionary(entry.workingDirectory), 'stash-s');
  state.workingDirectory = merged.tree;
  if (merged.conflictedPaths.length) {
    state.unmergedPaths = merged.conflictedPaths;
    return { success: false, message: 'Stash conflict: resolve the files; the stash has been kept.', newState: cloneGitData(state) };
  }
  state.index = flags.has('--index') ? cloneGitData(Object.fromEntries(Object.entries(entry.index).filter(([path, file]) => file.status === 'deleted' || file.content !== original[path]))) : dictionary();
  if (action === 'pop') state.stash.splice(index, 1);
  return { success: true, message: 'Applied stash changes.', newState: cloneGitData(state) };
}
