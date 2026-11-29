export type FileStatus = 'unmodified' | 'modified' | 'staged' | 'deleted';

export interface File {
  path: string;
  content: string;
}

export interface FileChange {
  path: string;
  status: FileStatus;
  content?: string; // For simplicity, we might just store the new content
}

export interface Commit {
  id: string;
  message: string;
  parents: string[];
  timestamp: number;
  author: string;
  changes: FileChange[];
  tree: Record<string, string>; // Snapshot of files at this commit (path -> content)
}

export interface Branch {
  name: string;
  commitId: string | null; // null if branch exists but has no commits (e.g. after init before first commit? actually usually points to nothing or we handle it specially)
}

export interface GitState {
  /** Paths whose actual merge/replay/stash conflicts still need staging. Not inferred from text. */
  unmergedPaths?: string[];
  patchSession?: { path: string; chunks: { before: string; after: string; changed: boolean; selected?: boolean }[]; cursor: number };
  worktrees?: Record<string, { branch: string; workingDirectory: Record<string, string>; index: Record<string, FileChange> }>;
  activeWorktree?: string;
  submodules?: Record<string, { url: string; commitId: string; initialized: boolean }>;
  lfs?: { installed: boolean; patterns: string[] };
  sparseCheckout?: string[];
  bisect?: { original: GitState; good?: string; bad?: string; found?: string };
  lastBisectFound?: string;
  operation?: {
    kind: 'rebase' | 'cherry-pick' | 'revert';
    original: GitState;
    remaining: string[];
    recordOrigin?: boolean;
    current?: { id: string; message: string; committed?: boolean; amend?: boolean };
    todo?: string;
    awaiting?: 'todo' | 'edit' | 'reword';
    actions?: Record<string, 'pick' | 'reword' | 'edit' | 'squash' | 'fixup' | 'drop'>;
  };
  config?: Record<string, string>;
  /** git rerere: resolutions by conflict preimage, and the preimage of each path still in conflict. */
  rerere?: { resolutions: Record<string, string>; pending: Record<string, string> };
  upstreams?: Record<string, string>;
  tags?: Record<string, { commitId: string; message?: string }>;
  reflog?: { id: string; command: string }[];
  github?: {
    requireReview: boolean;
    requireCI: boolean;
    /** Protection rule "Require linear history": only squash and rebase merges are allowed. */
    requireLinearHistory?: boolean;
    /** Turns off "Dismiss stale approvals when new commits are pushed", so an approval of an older commit still counts. */
    keepStaleApprovals?: boolean;
    /** Protection rule "Require conversation resolution before merging". */
    requireConversationResolution?: boolean;
    /** Protection rule "Require review from Code Owners", read from CODEOWNERS on the base branch. */
    requireCodeOwnerReview?: boolean;
    pullRequests: Record<number, {
      number: number; title: string; body: string; base: string; head: string;
      headCommit: string; status: 'open' | 'merged' | 'closed';
      draft?: boolean;
      /** How the PR was merged; saves from before squash/rebase merge existed have no value and mean merge. */
      mergeMethod?: 'merge' | 'squash' | 'rebase';
      review?: { commitId: string; result: 'approved' | 'changes_requested'; body: string };
      /** run: the failed CI run's job, step and log, for gh run view/rerun; flaky failures pass when rerun. */
      checks?: { commitId: string; status: 'success' | 'failure'; run?: { id: number; job: string; step: string; log: string; flaky?: boolean } };
      /** Review threads on a line; ids are unique across pull requests. */
      threads?: { id: number; path: string; line: number; body: string; commitId: string; resolved: boolean }[];
      /** Reviews by a named reviewer (a code owner, say): the latest result and the commit it was given on. */
      reviews?: Record<string, { commitId: string; result: 'approved' | 'changes_requested' }>;
    }>;
  };
  commits: Record<string, Commit>;
  branches: Record<string, string>; // branch name -> commit id
  HEAD: {
    type: 'branch' | 'commit';
    value: string; // branch name or commit id
  };
  index: Record<string, FileChange>; // Staging area
  workingDirectory: Record<string, string>; // Current file contents
  detachedHead: boolean;
  pendingMerge?: { targetId: string; workingDirectory: Record<string, string>; index: Record<string, FileChange> };
  stash: {
    id: string;
    message: string;
    index: Record<string, FileChange>;
    workingDirectory: Record<string, string>;
    timestamp: number;
    baseTree?: Record<string, string>;
  }[];
  remotes: Record<string, string>; // name -> url
  remoteBranches: Record<string, string>; // 'origin/main' -> commitId
  mockServers: Record<string, { // Simulated remote repositories
    branches: Record<string, string>;
    commits: Record<string, Commit>;
    tags?: Record<string, { commitId: string; message?: string }>;
    /** Addresses the server answers at; without it any URL reaches the server. HTTPS with a password can be refused, as on GitHub. */
    connection?: { urls: string[]; httpsPassword?: 'rejected' };
  }>;
}

export interface Scenario {
  id: string;
  title: string;
  description: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  category?: string;
  practiceMode?: 'independent';
  solution?: string[];
  expectedFailures?: string[];
  initialState?: GitState; // If undefined, start with empty init
  goal: {
    type: 'branch_exists' | 'merge_complete' | 'repo_initialized' | 'file_exists' | 'command_executed' |
          'file_staged' | 'file_modified' | 'file_committed' |
          'state_matches' | 'conflict_present' | 'conflict_resolved' | 'github_state';
    params?: Record<string, unknown>;
  };
  hints: string[];
}

export interface CommandResult {
  success: boolean;
  message: string;
  newState?: GitState;
}
