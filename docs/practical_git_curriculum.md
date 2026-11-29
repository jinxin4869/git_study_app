# 実務向けGit学習カリキュラム

READMEとアプリの演習・対応コマンドを拡充し、Git操作、チーム開発、復旧、GitHubのPR・レビュー・CIを練習できる構成です。アプリの一覧は操作別の18コース、この文書では学習の流れに沿った12章に整理します。

難易度と未計測の所要時間の扱いは[難易度の編集基準](lesson_difficulty.md)を参照してください。

## 現在の状態

初期の7章・39演習と実務向け追加100演習に、誤操作からの復旧3課題・ヒントなし総合2課題・PR統合先変更1課題・PRのsquash/rebase merge 2課題・fixupとautosquash・rebase --ontoの2課題・範囲のcherry-pickとgit grepの2課題・PRの保護ルール2課題・レビューのスレッドとCODEOWNERSの2課題・CIの失敗ログと再実行の2課題・Forkとupstreamの3課題・接続先の問題の2課題・rerereの2課題・range-diffの1課題を加え、現在は165演習です。演習の一覧はREADMEに掲載しています。各演習には実行可能な解答手順を持たせています。

リモートでは、他メンバーの更新を用意した仮想サーバーを使い、pushの拒否からfetch・統合・再pushまでを練習できます。履歴操作では、rebase、cherry-pick、revert、reflog、タグを扱います。競合時には、解消して--continueする方法と--abortで元へ戻す方法を個別に学びます。

GitHub模擬環境では、PR作成からレビュー修正・CI失敗対応・再承認・マージまでを扱います。保護ルールは、レビューとCIの必須に加え、直線の履歴の必須、新しいpushで承認を取り消すかどうか、会話の解決の必須、コードオーナーのレビューの必須を再現します。CIは指定した結果を再現し、実際のジョブを実行しません。失敗したrunのログを`gh run view --log-failed`で読み、`gh run rerun --failed`で再実行できます（一時的な失敗だけが再実行で通ります）。

実装済みコマンドも、実際のGitと同じ全オプション・挙動を保証していません。行単位3-way mergeを使いますが、rename/binary等の全戦略を再現するものではありません。

土台の修正状況は次のとおりです。

- 実装済み：確認コマンドでも達成判定を実行する。競合発生時の状態を画面へ反映する。
- 修正済み：「差分の確認」をdiffに変更し、touchについての誤った説明を更新する。
- 実装済み：HEAD、ファイル内容、親コミット、直近のメッセージ列、GitHubの状態に基づく判定。soft／hard resetの課題の誤判定を修正する。
- 検証済み：既存39演習と新規100演習の解答手順。新規演習の初期状態の独立性・再実行も検証する。

## 演習の単位

各演習は「実務での状況」「開始時の状態」「一つの学習目標」「操作後に確認する結果」「段階的なヒント」を持ちます。

最初は一操作ずつ学び、章末で複数の操作を組み合わせます。確認コマンドは実行と出力を、変更コマンドは状態の変化を検証します。別の方法でも目的を満たせる課題は、特定コマンドの使用だけで合否を決めません。

## 学習順序

以下は学習する操作の一覧です。複数の項目を一演習に含む場合もあります。GitHubの12演習でPRの作成・確認、レビューの修正依頼、CI失敗と修正、最新コミットへの承認・再チェック、3つの方式でのマージ（merge・squash・rebase）とその後のブランチの整理、クローズを練習し、機能開発の総合演習で組み合わせます。

| 章 | 実務の場面 | 分割する演習 |
| --- | --- | --- |
| 1. 作業開始 | 新しいプロジェクトに参加する | init／clone／configで作者設定／設定の確認／statusで未追跡・変更済み・ステージ済みを区別／.gitignoreで生成物を除外／既に追跡したファイルとignoreの違い |
| 2. 変更を記録 | レビューしやすい変更を作る | ファイル作成／内容編集／diffで未ステージ差分確認／一ファイルをadd／複数ファイルをadd／diff --stagedで記録対象確認／commit／変更の一部だけをadd -p／ステージ後に再編集／rmで削除／mvで名前変更／変更を目的別に分けてコミット |
| 3. 履歴を読む | 変更理由を調べる | log／log --oneline／log --graph --all／showで一コミット確認／二コミット間のdiff／ファイル単位の履歴／メッセージ検索／blameで行の由来を確認 |
| 4. ブランチ | 機能開発を並行する | branchで作成／switchで移動／switch -cで作成と移動／一覧と現在位置の確認／名前変更／統合済みブランチ削除／未統合削除の拒否／未コミット変更がある切り替え／Detached HEADで過去を調査／Detached HEADのコミットをブランチに保存 |
| 5. マージ | 完了した機能を統合する | 統合先への移動／fast-forward／分岐後のマージコミット／--no-ff／--ff-onlyの拒否／同じファイルの競合を発生／競合ファイルの確認／双方の変更を残して解消／解消をaddして完了／merge --abortで開始前へ戻る／ファイル削除と編集の競合／rerereで解決を記録して再利用 |
| 6. リモート | 他のメンバーと変更を共有する | remote一覧／remote add／URL変更／fetch／ローカルとリモート追跡ブランチの違い／初回pushとupstream／通常push／pullでfast-forward／リモート側の更新でpush拒否／取得して統合後に再push／pull --rebase／リモートブランチの取得と追跡／削除済み追跡ブランチのprune／Fork元をupstreamとして登録・forkの同期・Fork元の最新から修正ブランチ／Repository not foundとHTTPSの認証失敗の切り分け |
| 7. 作業を退避 | 機能開発中に緊急対応する | stash push／stash list／stash show／stash apply／stash pop／applyとpopの保存件数の違い／複数のstashから選択／未追跡ファイルも退避／stash drop／復元時の競合を解消 |
| 8. 取り消し | 間違った編集・コミットを直す | restoreで未ステージ変更を戻す／restore --stagedでステージ解除／ファイル単位の取り消し／reset --soft／reset --mixed／reset --hard／三方式のHEAD・index・作業ツリーを比較／commit --amendでメッセージ修正／amendで追加漏れを修正／共有済み変更をrevert／revertの競合を解消・中断 |
| 9. 履歴を整理 | レビュー前にコミットを整える | 最新mainへrebase／mergeとの履歴比較／rebaseの競合解消／rebase --continue／rebase --abort／対話的rebaseでreword／squash／fixup／並び替え／一コミットを分割／commit --fixupとrebase -i --autosquash／rebase --ontoで分岐元を付け替え／共有ブランチを書き換える影響を確認／force-with-leaseで想定外の更新を拒否／range-diffでrebaseの前後を比較 |
| 10. 修正を移植・復旧 | 修正を別系統へ適用する | cherry-pickで一コミット移植／複数コミット移植／範囲（A..B）で連続したコミットを移植／移植時の競合解消／cherry-pick --abort／reflogでHEAD移動を確認／resetで外れたコミットを救出／削除したブランチを復元／コミット済みの変更を参照から救出 |
| 11. 調査・リリース | 不具合の導入箇所とリリースを管理する | git grepで作業ツリーを検索／bisect start／good・badの指定／候補を検証／原因特定／bisect reset／軽量tag／注釈付きtag／タグ一覧・内容確認／タグのpush／タグから保守ブランチ作成 |
| 12. 並行作業・特殊構成 | 大きなプロジェクトで作業する | worktree追加／別worktreeで緊急修正／一覧・削除／sparse-checkoutで対象を限定／submodule取得・初期化／submodule更新と親リポジトリへの記録／Git LFSの対象設定とポインタの理解 |

## 手順付き総合演習（7演習すべて実装済み）

1. **初めての機能開発**：取得 → ブランチ作成 → 変更確認 → 目的別コミット → push → PR → レビュー承認・CI → マージ。mainに直接変更を記録しないこと、対象ファイルがリモートへ届いたことを確認する。
2. **他メンバーとの競合**：push拒否 → fetch → 履歴確認 → mergeまたはrebase → 競合解消 → 再push。双方の変更が残ることを確認する。
3. **緊急バグ修正**：作業をstashまたはworktreeで分離 → 修正ブランチでコミット → 必要な保守ブランチへcherry-pick → 元の機能開発を再開する。
4. **レビュー前の整理**：差分を確認 → 不要な変更を取り消す → コミットをまとめる・分割する → 最新mainに追従する。最終ファイル内容とコミット構成を確認する。
5. **誤操作からの復旧**：誤ったresetまたはブランチ削除 → reflogで履歴を調べる → ブランチを作成して救出する。
6. **共有済みの不具合を取り消す**：問題のコミットを特定 → revert → 後続の正常な変更が残ることを確認する。
7. **リリース後の修正**：タグから保守ブランチを作成 → 修正 → 開発ブランチにも移植 → 新しいタグを付ける。

## ブラウザでの再現範囲

すべての演習はブラウザ内で動きます。仮想リモートと他メンバーのコミットを用意しており、ネットワーク・認証・実GitHubアカウントなしで繰り返せます。`simulate review` と `simulate ci` はアプリ専用です。実GitやGitHub CLIのコマンドではありません。

- **通常操作・履歴**：演習で使うオプションを実装しています。外部エディタや任意のシェルは起動しません。対話的rebaseは画面のtodo編集欄、部分ステージングは端末へのy／n／q入力を使います。
- **競合**：三方向の行比較で離れた行の編集を自動統合します。同一・隣接範囲の変更、削除対変更、別内容の追加は競合として扱います。rename検出・binary・実Gitの全merge戦略や全競合パターンは保証しません。
- **bisect**：good／badを手動で判定します。第一親の直線履歴を基本にし、実際のプログラムやbisect runを実行しません。
- **worktree**：仮想パスへのcdで独立した作業状態を切り替え、コミットとブランチを共有します。OS上にディレクトリは作りません。
- **sparse-checkout**：基本的なcone形式の対象ディレクトリを指定します。全パターンやsparse-indexには対応しません。
- **submodule**：登録済みの仮想依存リポジトリを使い、初期化・更新・親でのコミット参照を練習します。実ファイルやネットワーク取得は行いません。
- **Git LFS**：install／track、対象パターンと.gitattributesを記録する2演習です。バイナリの変換・アップロードは再現しません。
- **GitHub**：PR・レビュー・保護ブランチ・最新コミットへのCI結果を状態として再現します。Actionsのジョブ、ワークフローYAML、実際のテスト実行は対象外です。

### Git LFSポインタの読み方

実際のGit LFSでは大きなファイルの代わりにGitへポインタを記録します。次は形式を示す例です。oidは内容のSHA-256、sizeは元ファイルのバイト数です。[公式のポインタ仕様](https://github.com/git-lfs/git-lfs/blob/main/docs/spec.md)を参照してください。

```text
version https://git-lfs.github.com/spec/v1
oid sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
size 12345
```

実Gitで確かめる場合はGit LFSを導入した環境の**新しい練習用ディレクトリ**で、`git init` → `git lfs install --local` → `git lfs track "*.bin"` → sample.binを作成 → `git add .gitattributes sample.bin` → `git show :sample.bin` の順で操作します。最後の出力がポインタ、作業ツリーのsample.binが元の内容です。この手順はブラウザ演習の採点対象には含みません。

## 実装と検証

| 順序 | 対象 | 確認する結果 |
| --- | --- | --- |
| 1 | 既存演習の説明と達成判定を修正 | 現在の39演習を解答手順でクリアでき、失敗コマンド・目的と違う操作ではクリアしない |
| 2 | 日常操作・リモート・取り消しを拡充 | 作業ツリー、index、HEAD、リモートの期待状態を自動検証できる |
| 3 | rebase・移植・復旧・タグ・調査を拡充 | 親コミット、履歴、参照、競合の開始・完了・中断を検証できる |
| 4 | 総合演習と特殊構成を追加 | 最初から最後まで実行でき、必要な変更が失われず、リセットして繰り返せる |
| 5 | 学習画面とREADMEを整理 | コース・キーワードから演習を探せ、未実装項目が実装済みと誤解されない |

コマンドごとの検証に加え、全165演習の初期状態から解答を実行して達成を確認する自動テストがあります。新規演習は繰り返し実行・初期状態の独立性も検証します。誤った操作による達成、承認・CIの期限切れ、競合の中断、未追跡ファイルの保持なども確認します。

## 合意した範囲

- READMEと学習計画に加え、アプリの対応コマンド・演習まで拡充する。
- Git操作・チーム開発・復旧に加え、GitHubのPR・レビュー・CIも含める。
- GitHubと特殊構成は実アカウント不要の模擬演習として実装する。実Gitと異なる再現範囲を明記する。

12章の主要操作、GitHubの12演習、手順付き7つとヒントなし2つの総合課題を実装しました。Gitの全フラグや外部サービスの完全な再現を目標にはせず、上記の範囲で試せる内容を掲載しています。

## 挙動確認に参照する公式資料

- [git push](https://git-scm.com/docs/git-push)：fast-forwardとforce-with-leaseの条件。
- [git fetch](https://git-scm.com/docs/git-fetch)：リモート追跡参照の取得とprune。
- [git stash](https://git-scm.com/docs/git-stash)：未追跡ファイル、applyとpop、競合時の保存。
- [git rebase](https://git-scm.com/docs/git-rebase)：履歴の載せ替え、競合時の継続・中断。
- [git worktree](https://git-scm.com/docs/git-worktree)：独立した作業ツリーと共有参照。
- [git bisect](https://git-scm.com/docs/git-bisect)：good／badによる原因調査。
- [git sparse-checkout](https://git-scm.com/docs/git-sparse-checkout)：作業対象の絞り込み。
- [git submodule](https://git-scm.com/docs/git-submodule)：依存リポジトリの参照管理。
- [Git LFS pointer specification](https://github.com/git-lfs/git-lfs/blob/main/docs/spec.md)：ポインタの形式。
