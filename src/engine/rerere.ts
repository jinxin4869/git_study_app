import type { GitState } from '@/types/git';
import { dictionary } from './git-state';

const enabled = (state: GitState) => state.config?.['rerere.enabled'] === 'true';

/** The conflict without its marker labels and with each hunk's sides in a fixed order, so the same conflict met from a merge, a rebase or a cherry-pick has one key. */
export const preimage = (content: string) => content.replace(/<<<<<<<[^\n]*\n([\s\S]*?)\n?=======\n([\s\S]*?)\n?>>>>>>>[^\n]*/g, (_, ours: string, theirs: string) => `<<<<<<<\n${[ours, theirs].sort().join('\n=======\n')}\n>>>>>>>`);

/**
 * git rerere after a conflict: a path whose conflict was resolved before gets that resolution in the working tree
 * (still to be checked and staged, as without rerere.autoUpdate); any other conflicted path has its preimage remembered.
 */
export function reuseResolutions(state: GitState): string[] {
  if (!enabled(state)) return [];
  const rerere = (state.rerere ??= { resolutions: dictionary(), pending: dictionary() });
  // Each conflict starts a new list of paths awaiting a resolution, like Git's MERGE_RR.
  rerere.pending = dictionary();
  const messages: string[] = [];
  for (const path of state.unmergedPaths ?? []) {
    const content = state.workingDirectory[path];
    if (content === undefined || !content.includes('<<<<<<<')) continue;
    const key = preimage(content);
    if (Object.hasOwn(rerere.resolutions, key)) {
      state.workingDirectory[path] = rerere.resolutions[key];
      delete rerere.pending[path];
      messages.push(`Resolved '${path}' using previous resolution.`);
    } else {
      rerere.pending[path] = key;
      messages.push(`Recorded preimage for '${path}'`);
    }
  }
  return messages;
}

/**
 * Staging a path of the conflict in progress, once its markers are gone, records how it was resolved.
 * Real Git records this when the result is committed; outside a merge or a replay nothing is recorded.
 */
export function recordResolutions(state: GitState, paths: string[]): string[] {
  const pending = state.rerere?.pending;
  if (!pending || !(state.pendingMerge || state.operation)) return [];
  const messages: string[] = [];
  for (const path of paths) {
    const content = state.workingDirectory[path];
    if (!Object.hasOwn(pending, path) || content === undefined || content.includes('<<<<<<<')) continue;
    state.rerere!.resolutions[pending[path]] = content;
    delete pending[path];
    messages.push(`Recorded resolution for '${path}'.`);
  }
  return messages;
}
