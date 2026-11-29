import type { CommandResult } from '@/types/git';

export interface CommandToken { text: string; redirect?: boolean }

/** Small literal tokenizer, not a shell: no expansion, pipelines, or process execution. */
export function tokenizeCommand(command: string): { tokens: CommandToken[]; error?: string } {
  const tokens: CommandToken[] = [];
  let word = '';
  let started = false;
  let quote = '';
  const flush = () => { if (started) tokens.push({ text: word }); word = ''; started = false; };
  for (let i = 0; i < command.length; i++) {
    const char = command[i];
    if (quote) {
      if (char === quote) quote = '';
      else if (quote === '"' && char === '\\' && ['"', '\\'].includes(command[i + 1])) word += command[++i];
      else word += char;
    } else if (char === '"' || char === "'") { quote = char; started = true; }
    else if (/\s/.test(char)) flush();
    else if (char === '\\') {
      if (i + 1 === command.length) return { tokens: [], error: '末尾のバックスラッシュが不完全です。引用符や入力を確認してください。' };
      word += command[++i]; started = true;
    } else if (char === '>') {
      flush();
      if (command[i + 1] === '>') return { tokens: [], error: 'このアプリは追記（>>）に未対応です。echo "内容" > ファイルで上書きしてください。' };
      tokens.push({ text: '>', redirect: true });
    } else if ([';', '|', '&', '<'].includes(char)) return { tokens: [], error: 'このアプリは複数コマンドの連結・パイプ・入力リダイレクトに未対応です。一つずつ実行してください。' };
    else { word += char; started = true; }
  }
  if (quote) return { tokens: [], error: '引用符が閉じていません。対応する引用符を追加してから実行してください。' };
  flush();
  return { tokens };
}

/** Flags actually read by the simulator. Status/commit/switch/rm retain their detailed validators. */
const options: Record<string, { flags: string[]; values?: string[]; assignments?: string[] }> = {
  init: { flags: [] }, clone: { flags: [] }, add: { flags: ['-A', '-f', '-p', '--patch'] },
  clean: { flags: ['-n', '--dry-run', '-d', '-nd', '-dn'] },
  log: { flags: ['--oneline', '--graph', '--all'], values: ['--grep'] },
  diff: { flags: ['--cached', '--staged', '--name-only'] }, show: { flags: [] }, reflog: { flags: [] }, blame: { flags: [] },
  branch: { flags: ['-a', '-m', '-d', '-D'] }, checkout: { flags: ['-b', '--detach'] },
  reset: { flags: ['--hard', '--soft', '--mixed'] }, stash: { flags: ['-u', '--include-untracked', '--index'], values: ['-m'] },
  remote: { flags: ['-v'] }, fetch: { flags: ['--prune'] },
  push: { flags: ['-u', '--set-upstream', '--force', '--force-with-lease', '--tags', '--delete'] },
  pull: { flags: ['--rebase', '--ff-only'] }, merge: { flags: ['--abort', '--no-ff', '--ff-only'] },
  rebase: { flags: ['-i', '--interactive', '--autosquash', '--continue', '--abort', '--skip'], values: ['--onto'], assignments: ['--onto='] },
  'cherry-pick': { flags: ['-x', '--continue', '--abort', '--skip'] }, revert: { flags: ['--continue', '--abort', '--skip'] },
  grep: { flags: ['-n', '-i', '-l'] }, 'range-diff': { flags: [] },
  restore: { flags: ['--staged', '-S', '--worktree', '-W'], values: ['-s', '--source'], assignments: ['--source='] }, mv: { flags: [] },
  config: { flags: ['--local', '--global', '--list'] }, tag: { flags: ['-a', '-d'], values: ['-m'] },
  worktree: { flags: [], values: ['-b'] }, bisect: { flags: [] }, 'sparse-checkout': { flags: ['--cone'] },
  submodule: { flags: ['--init', '--remote'] }, lfs: { flags: [] },
  'gh pr create': { flags: ['--draft'], values: ['--title', '--body', '--base', '--head'] },
  'gh pr edit': { flags: [], values: ['--base'] },
  'gh pr ready': { flags: ['--undo'] },
  'gh run view': { flags: ['--log-failed'] }, 'gh run rerun': { flags: ['--failed'] },
  'gh pr view': { flags: [] }, 'gh pr checks': { flags: [] }, 'gh pr close': { flags: [] }, 'gh pr merge': { flags: ['--merge', '--squash', '--rebase'] },
  'simulate ci pass': { flags: [] }, 'simulate ci fail': { flags: [] },
  'simulate review approve': { flags: [], values: ['--body', '--as'] }, 'simulate review request-changes': { flags: [], values: ['--body', '--as'] },
  'simulate review comment': { flags: [], values: ['--body'] }, 'simulate thread resolve': { flags: [] },
};

export function validateCommandOptions(command: string, args: string[]): string | null {
  const syntax = Object.hasOwn(options, command) ? options[command] : undefined;
  if (!syntax) return null;
  for (let i = 0; i < args.length; i++) {
    const argument = args[i];
    if (argument === '--') break;
    if (!argument.startsWith('-') || syntax.flags.includes(argument)) continue;
    const assignment = syntax.assignments?.find(prefix => argument.startsWith(prefix));
    if (assignment) {
      if (argument.length === assignment.length) return `${command.includes(' ') ? command : `git ${command}`}: ${assignment} の値が必要です。`;
      continue;
    }
    if (syntax.values?.includes(argument)) {
      if (args[i + 1] === undefined) return `${command.includes(' ') ? command : `git ${command}`}: ${argument} の値が必要です。`;
      i++;
      continue;
    }
    return `${command.includes(' ') ? command : `git ${command}`}: 不明またはこのアプリでは未対応のオプション: ${argument}\n対応オプション: ${[...syntax.flags, ...syntax.values ?? []].join('、') || 'なし'}。対象名がハイフンで始まる場合は、対応するコマンドで -- を使ってください。`;
  }
  return null;
}

const specialHelp: Record<string, string> = {
  status: 'git status [--ignored] — 作業ツリー・ステージ・未解消パスを確認',
  commit: 'git commit -m "説明" [-m "本文"] [--amend [--no-edit]] / --fixup[=]<commit> — ステージを記録（対話エディタなし）',
  switch: 'git switch <branch> / -c <new> [start] / --detach [commit] / --track <remote/branch>',
  rm: 'git rm [-f] [--cached] [--] <file> — 追跡ファイルの削除・追跡解除',
};
const syntaxHelp: Record<string, string> = {
  clean: '-n [-d] / --dry-run [-d]（確認のみ。実削除・パス指定には未対応）',
  add: '<file...> / . / -A / -p [file]', branch: '[name [start]] / -a / -m [old] new / -d|-D name',
  stash: '[push [-u] [-m "説明"]] / save [説明] / list / show|drop [stash@{番号}] / apply|pop [--index] [stash@{番号}]',
  remote: '[-v] / add <名前> <URL> / set-url <名前> <URL> / remove|rm <名前>', fetch: '[remote] [branch] [--prune]',
  pull: '[--rebase|--ff-only] [remote] [branch]', push: '[remote] [branch] [-u] [--tags|--delete|--force|--force-with-lease]',
  log: '[--oneline] [--graph] [--all] [--grep <文字列>] [-- <path>]',
  diff: '[--cached|--staged] [--name-only] [<commit> [<commit>]] [-- <path>]',
  show: '[<rev>] / <rev>:<path>',
  restore: '[--staged|-S] [--worktree|-W] [-s|--source <rev>] <file...|.>',
  rebase: '[-i [--autosquash]] <upstream> / --onto <newbase> <upstream> / --continue / --skip / --abort',
  'cherry-pick': '[-x] <commit...> / <A>..<B> / --continue / --skip / --abort',
  grep: '[-n] [-i] [-l] <文字列> [-- <path...>]',
  'range-diff': '<A>..<B> <C>..<D> / <base> <旧> <新>',
  revert: '<commit...> / <A>..<B> / --continue / --skip / --abort',
  worktree: 'list / add [-b branch] path [start] / remove path',
  bisect: 'start / good [commit] / bad [commit] / reset',
  'sparse-checkout': 'init [--cone] / set directory... / list / disable',
  submodule: 'add URL path / status / update [--init|--remote] [path...]', lfs: 'install / track [pattern]',
};
/** The same syntax line the engine prints when it rejects a malformed subcommand, so help and errors cannot drift. */
export const commandSyntax = (command: string) => syntaxHelp[command];
/** What the simulator deliberately does differently from real Git; shown next to the syntax in every help view. */
const realGitDifferences: Record<string, string> = {
  commit: '--squash <commit>、--fixup=amend:・reword:、--fixupと-mの併用（実Gitは本文として足す）、エディタでのメッセージ入力には未対応です。',
  config: '--global・--localを区別せず、この模擬リポジトリの設定として保存します。コミットの作成者にはuser.nameを使います。',
  clone: '模擬環境に登録されたURLだけを受け付け、保存先のディレクトリは指定できません。',
  log: '--graphは各コミットの先頭に「* [親のID]」を付けるだけで、線のグラフは描きません。--grepは正規表現ではなく部分一致です。',
  merge: '--squash・マージ戦略の指定には未対応です。行単位の3-way mergeで、ファイル名の変更（rename）は検出しません。rerere（git config rerere.enabled true）は、競合を解消したコミット（--continueを含む）で解決を記録し、同じ競合のmerge・rebase・cherry-pick・revertで当てます。当てるのはファイル全体が同じ競合のときだけです（実Gitは競合した部分ごとに当てます）。git rerereのサブコマンドとrerere.autoUpdateには未対応です。',
  rebase: 'このアプリでは--autosquashを-iと一緒に使います（実Git 2.44以降は-iなしでも使えます）。fixup!・squash!の後の件名が一致するコミットへまとめます。--ontoは一つの古い土台に対応します。対話的rebaseのtodoは、画面の編集欄か simulate rebase todo "pick c2;squash c3" で変更します。',
  'cherry-pick': 'マージコミットは選べません（-mには未対応）。A..Bは、Bから第一親をたどり、Aから届くコミットに当たる手前までの範囲です。範囲は1つだけ指定でき、A...Bには未対応です。すでに含まれる変更は、実Gitのように止まらず飛ばします。',
  'range-diff': '同じ変更のコミットを「=」、件名が同じで変更が違うコミットを「!」で対応付けます（実Gitは差の小ささで対応付けます）。範囲は第一親をたどり、マージコミットは比べません。A...Bの形には未対応です。',
  grep: '正規表現ではなく部分一致で探します。対象は作業ツリーの追跡ファイルだけです（--cachedや履歴の検索には未対応）。',
  revert: 'マージコミットは選べません（-mには未対応）。A..Bはcherry-pickと同じ範囲で、新しい順に取り消します。',
  push: 'GitHub演習では、mainの削除を常に拒否し、レビューやCIが必要な間はmainへの直接のpushも拒否します（保護ブランチの再現）。',
  remote: '接続先は名前ごとに模擬サーバーへつながります。URLを確かめるのは、接続の問題を扱う演習だけです（URLの誤りとHTTPSのパスワード認証の拒否を再現し、SSH鍵は登録済みとして扱います）。',
  bisect: '主に第一親をたどる直線の履歴を扱います。',
  'sparse-checkout': '基本的なcone形式だけを扱います。',
  worktree: '追加した作業ツリーは仮想のファイル状態で再現し、cdで切り替えます。',
  submodule: '仮想のファイル状態で再現し、実際の取得は行いません。',
  lfs: '.gitattributesの設定を練習する範囲で、ポインタへの変換や転送は行いません。',
};
const differenceLine = (command: string) => Object.hasOwn(realGitDifferences, command) ? `\n実Gitとの違い: ${realGitDifferences[command]}` : '';
export const supportedCommands = [...Object.keys(options).filter(name => !name.includes(' ')), ...Object.keys(specialHelp)].sort();
export function commandHelp(command?: string): string | null {
  if (!command) return `このアプリの対応コマンド: ${supportedCommands.join('、')}\n詳しくは git help <command> または git <command> --help。\n模擬GitHub: gh pr create --title "…" --body "…" [--base <branch>] [--head <branch>] [--draft] / view / checks / ready [--undo] / edit --base <branch> / merge --merge|--squash|--rebase / close。番号を省くと#1を対象にします。simulate review approve|request-changes [--body "内容"] [--as <レビュアー>] / simulate review comment <path>:<行> --body "内容" / simulate thread resolve <スレッド番号> / simulate ci pass|fail。CIの失敗: gh run view <run番号> --log-failed / gh run rerun <run番号> --failed（run番号はgh pr checksに出ます）。CODEOWNERSは統合先の.github/・直下・docs/の順に探し、*・**・末尾の/・先頭の/のパターンに対応します。保護ルールは演習ごとに決まり、gh pr viewに表示します。古い承認を取り消す設定では、差分が変わらないpushでも取り消します（実GitHubは差分が変わったときだけ）。\n対話的rebaseのtodo: simulate rebase todo "pick c2;squash c3"（;で行を区切り、全体を引用符で囲む）。\nリビジョン: HEAD~n、HEAD^n、HEAD@{n}、コミットIDの先頭部分、ブランチ・タグ・remote参照の名前。\nファイル操作: touch <file>、echo "内容" > <file>、rm <file>、ls。cd <仮想worktree>、clear。\n任意のシェル・実GitHub・実ネットワークは実行しません。`;
  if (Object.hasOwn(specialHelp, command)) return specialHelp[command] + differenceLine(command);
  if (!Object.hasOwn(options, command) || command.includes(' ')) return null;
  const spec = options[command];
  return `git ${command} ${syntaxHelp[command] ?? '[対象]'}\n対応オプション: ${[...spec.flags, ...spec.values ?? [], ...spec.assignments ?? []].join('、') || 'なし'}${differenceLine(command)}\n実Gitの全構文には対応していません。引用符で空白を含む値を指定できます。パイプ・コマンド連結・追記は未対応です。`;
}

/** The same option names used by validation, plus commands with dedicated validators. */
export function completionFlags(command: string): string[] {
  const syntax = Object.hasOwn(options, command) ? options[command] : undefined;
  if (syntax) return [...syntax.flags, ...syntax.values ?? [], ...syntax.assignments ?? []];
  const dedicated: Record<string,string[]> = {status:['--ignored'],commit:['-m','--amend','--no-edit','--fixup'],switch:['-c','--create','-d','--detach','-t','--track'],rm:['-f','--cached']};
  return Object.hasOwn(dedicated,command) ? dedicated[command] : [];
}

/** The rejection message for an argument that a command parser does not accept. */
export function unsupportedArgument(command: string, arg: string, supported: string, knownOptions: string[]): CommandResult {
  const known = knownOptions.includes(arg.split('=')[0]) ||
    knownOptions.some(option => !option.startsWith('--') && arg.startsWith(option) && arg !== option);
  const reason = !arg.startsWith('-') || known ? 'このアプリでは未対応の引数' : '不明または未対応のオプション';
  return { success: false, message: `git ${command}: ${reason}: ${arg}\n対応: ${supported}` };
}
