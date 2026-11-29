# 軽量改善の対応と残件（2026-11-29 JST更新）

この更新をmainへ取り込んだ状態を対象に、PR#16〜#35と#43〜#88の対応範囲を記録します。公開カタログは165演習です。以前の調査表より、このページと[ロードマップ冒頭の最新状況](remaining_work_roadmap.md)を優先します。全98候補を再評価した集計ではありません。

## ステータスの扱い

- **完了**：表に記載した対応範囲を実装・検証し、mainへマージ済み。完了日はマージ日のJSTです。履歴を残し、残作業一覧から外します。
- **一部完了**：実装済みの範囲と、元の候補に残る範囲を分けます。PR内の作業が完了していても、候補全体の完了とはしません。
- **未着手**：この更新で追加対応を確認していない候補です。新しい実装依頼が決まったことは意味しません。
- **保留／対象外**：理由・再検討条件を残します。未実施の確認を成功扱いにはしません。

## 完了した対応の記録

以下の対応はすべて**完了**です。ID全体の残件がある場合は次の表で「一部完了」として追跡します。

| 完了日（JST） | 関連PR | 完了した対応範囲 | ロードマップID |
| --- | --- | --- | --- |
| 2026-10-25 | [#16](https://github.com/jinxin4869/git_study_app/pull/16) | 明示checkpoint保存・再開、JSON持ち出し、3領域比較、競合結果編集、演習URLと探索、確認問題・比較表・実Gitラボ、help、行単位merge。[一括改善記録](batch_improvements.md) | P03/P05、L06/L09/L11、U01/U03/U05/U11、G01/G14、E01 |
| 2026-10-25 | [#17](https://github.com/jinxin4869/git_study_app/pull/17) | 端末出力コピー、拒否時の手動選択・再試行 | U07 |
| 2026-10-25 | [#18](https://github.com/jinxin4869/git_study_app/pull/18) | 入力補完・Tab・履歴検索。選択だけでは実行しない | U07 |
| 2026-10-25 | [#19](https://github.com/jinxin4869/git_study_app/pull/19) | グラフのズーム・全体/HEAD表示・コミット詳細 | U06 |
| 2026-10-25 | [#20](https://github.com/jinxin4869/git_study_app/pull/20) | 通常ファイルの作成・複数行編集・確認付き削除 | U02 |
| 2026-10-25 | [#21](https://github.com/jinxin4869/git_study_app/pull/21) | V8カバレッジ測定とHTML/JSON出力 | T09 |
| 2026-10-26 | [#22](https://github.com/jinxin4869/git_study_app/pull/22) | 基本/高度な操作の固定seed列、全139教材の不変条件、保存参照13境界、bisect resetのデータ保持修正。[テスト拡張](test_expansion.md) | E06/T09 |
| 2026-10-26 | [#23](https://github.com/jinxin4869/git_study_app/pull/23) | 100/500/1,000コミットの合成履歴で4操作を測定。[性能計測](performance_baseline.md) | O01/O02 |
| 2026-10-26 | [#24](https://github.com/jinxin4869/git_study_app/pull/24) | cherry-pick -xと競合後・保存再開後の移植元記録。[対応範囲](cherry_pick_origin.md) | G08 |
| 2026-10-26 | [#25](https://github.com/jinxin4869/git_study_app/pull/25) | 模擬Draft PR・ready/undo・Draftのマージ拒否。[対応範囲](mock_pr_draft.md) | G04 |
| 2026-10-26 | [#26](https://github.com/jinxin4869/git_study_app/pull/26) | CONTRIBUTING、不具合/提案フォーム、PRテンプレートと非公開情報の報告方針 | D04 |
| 2026-10-26 | [#27](https://github.com/jinxin4869/git_study_app/pull/27) | 529パッケージ位置を3環境で棚卸し、フォント135個の出典固定・自前配信、独自SVG、CI整合性検査。[確認範囲](dependency_license_audit.md) | D06 |
| 2026-10-26 | [#28](https://github.com/jinxin4869/git_study_app/pull/28) | 模擬commit/stash ID衝突時の履歴保持。[対応範囲](simulation_id_safety.md) | E05 |
| 2026-10-26 | [#29](https://github.com/jinxin4869/git_study_app/pull/29) | git cleanのdry-runによる候補表示。実削除なし。[対応範囲](clean_dry_run.md) | G09 |
| 2026-10-26 | [#30](https://github.com/jinxin4869/git_study_app/pull/30) | 最新ステータス・完了日・関連PR・残件の整理 | D01 |
| 2026-10-26 | [#31](https://github.com/jinxin4869/git_study_app/pull/31) | 古いindex・誤った作業ブランチ・古い承認/CIを診断する3課題。[対応範囲](mistake_recovery_lessons.md) | L08 |
| 2026-10-26 | [#32](https://github.com/jinxin4869/git_study_app/pull/32) | 復旧対象の比較・3問・既存救出課題への案内。[対応範囲](recovery_boundaries.md) | G09 |
| 2026-10-26 | [#33](https://github.com/jinxin4869/git_study_app/pull/33) | ヒントなし総合2課題、達成後の解答例。[対応範囲](independent_capstones.md) | L10 |
| 2026-10-26 | [#34](https://github.com/jinxin4869/git_study_app/pull/34) | 49課題の難易度分類と未計測時間の明示。[対応範囲](lesson_difficulty.md) | L06 |
| 2026-10-26 | [#35](https://github.com/jinxin4869/git_study_app/pull/35) | 模擬PRのbase変更・再確認・保存再開と1課題。[対応範囲](mock_pr_base_change.md) | G04 |
| 2026-11-29 | [#43](https://github.com/jinxin4869/git_study_app/pull/43)・[#58](https://github.com/jinxin4869/git_study_app/pull/58) | E2EをPlaywright公式コンテナで実行、ライセンス検査を別ジョブに、`licenses:refresh`で3環境を再生成、mainのコミットごとにCIを完走 | T11/O04/D06 |
| 2026-11-29 | [#47](https://github.com/jinxin4869/git_study_app/pull/47)・[#48](https://github.com/jinxin4869/git_study_app/pull/48)・[#49](https://github.com/jinxin4869/git_study_app/pull/49)・[#64](https://github.com/jinxin4869/git_study_app/pull/64) | Next.js 15.5.29（脆弱性の修正版）、diff 9、framer-motion 14、互換範囲の更新。参照されない本文の削除と公開する一覧表の整合 | O04/D06 |
| 2026-11-29 | [#62](https://github.com/jinxin4869/git_study_app/pull/62) | 公開から7日経つまでDependabotがnpmの更新を提案しない | O04 |
| 2026-11-29 | [#44](https://github.com/jinxin4869/git_study_app/pull/44) | helpと演習・エンジンの書き方の一致、実Gitとの違いの表示、READMEの食い違いの修正 | E01/D01 |
| 2026-11-29 | [#45](https://github.com/jinxin4869/git_study_app/pull/45)・[#59](https://github.com/jinxin4869/git_study_app/pull/59)・[#60](https://github.com/jinxin4869/git_study_app/pull/60) | 達成済みの途中保存の再開で完了記録を書く、途中保存の上限・容量の案内、自由練習の途中保存だけの削除 | ―（不具合の修正） |
| 2026-11-29 | [#46](https://github.com/jinxin4869/git_study_app/pull/46) | 前回の完了のヒント段階による復習の絞り込み、各ブラウザでの所要時間の記録 | L06 |
| 2026-11-29 | [#57](https://github.com/jinxin4869/git_study_app/pull/57)・[#66](https://github.com/jinxin4869/git_study_app/pull/66) | 端末出力のブラウザ計測と判断、端末の行の一覧のメモ化。[結果](browser_performance_baseline.md) | O03/O01 |
| 2026-11-29 | [#63](https://github.com/jinxin4869/git_study_app/pull/63)・[#65](https://github.com/jinxin4869/git_study_app/pull/65) | 使われていないコードの削除、状態を読むだけのコマンドの切り出し | E08 |
| 2026-11-29 | [#68](https://github.com/jinxin4869/git_study_app/pull/68) | 公開済みの演習IDを消さない決まりとテスト（削除済みの演習の記録で書き出せない問題[#53](https://github.com/jinxin4869/git_study_app/issues/53)を予防） | ―（保存の互換性） |
| 2026-11-29 | [#69](https://github.com/jinxin4869/git_study_app/pull/69) | 3-way mergeとmerge-baseの探索の共通化 | E08 |
| 2026-11-29 | [#70](https://github.com/jinxin4869/git_study_app/pull/70) | Next.js 16.4.6への移行（ビルドはTurbopack） | O04 |
| 2026-11-29 | [#71](https://github.com/jinxin4869/git_study_app/pull/71)・[#72](https://github.com/jinxin4869/git_study_app/pull/72) | 模擬PRのsquash/rebase merge、`commit --fixup`・`rebase -i --autosquash`・`rebase --onto`と4演習（149演習） | G02/G07 |
| 2026-11-29 | [#74](https://github.com/jinxin4869/git_study_app/pull/74)・[#75](https://github.com/jinxin4869/git_study_app/pull/75)・[#76](https://github.com/jinxin4869/git_study_app/pull/76) | remote・push・fetch・pullとstashの切り出し、状態を読むだけのコマンドで状態を複製しない・`execute`内の使われない複製をやめる | E08 |
| 2026-11-29 | [#77](https://github.com/jinxin4869/git_study_app/pull/77) | 同じ時刻のコミットで、グラフの親を子より左に描く | E05 |
| 2026-11-29 | [#80](https://github.com/jinxin4869/git_study_app/pull/80) | コミットの多い履歴でのグラフのブラウザ計測、状態が変わらないときは描き直さない。[結果](browser_performance_baseline.md) | O02 |
| 2026-11-29 | [#81](https://github.com/jinxin4869/git_study_app/pull/81) | 範囲を指定したcherry-pick・revert、`git grep`と2演習（151演習） | G08 |
| 2026-11-29 | [#82](https://github.com/jinxin4869/git_study_app/pull/82) | 模擬PRの保護ルール（直線の履歴の必須・古い承認の扱い）と2演習（153演習） | G04 |
| 2026-11-29 | [#84](https://github.com/jinxin4869/git_study_app/pull/84) | 実機確認のM01〜M06を、ブラウザで再現できる範囲でE2Eに（IMEの変換はChromiumの入力の経路で再現）。[自動で確かめる範囲](manual_device_checks.md) | A01〜A05・A09・T07・T08 |
| 2026-11-29 | [#85](https://github.com/jinxin4869/git_study_app/pull/85) | 古い承認を取り消すのは演習のリポジトリの設定だと説明し、`gh pr view`に保護ルールを表示 | G04 |
| 2026-11-29 | [#86](https://github.com/jinxin4869/git_study_app/pull/86) | 模擬PRのレビューのスレッド（会話の解決の必須）とCODEOWNERS（コードオーナーのレビューの必須）と2演習（155演習） | G04 |
| 2026-11-29 | [#87](https://github.com/jinxin4869/git_study_app/pull/87) | CIの失敗ログ（`gh run view --log-failed`）と失敗したジョブの再実行（`gh run rerun --failed`）と2演習（157演習） | G05 |
| 2026-11-29 | [#88](https://github.com/jinxin4869/git_study_app/pull/88) | Forkとupstreamの3演習、接続先の誤りとHTTPSの認証失敗の2演習、rerereの2演習、range-diffの1演習（165演習） | G03/G06/G10/G08 |

## 一部完了の項目と残件

| ID / ステータス | 完了した範囲 | 残る範囲 |
| --- | --- | --- |
| L06 / 一部完了 | 難易度・完了/未完了等の探索、49課題の再分類、所要時間の目安、各ブラウザでの自分の所要時間と復習の絞り込み（[#46](https://github.com/jinxin4869/git_study_app/pull/46)） | 利用者全体の所要時間の集計による目安の見直し（外部へ送らないため未実施） |
| G04 / 一部完了 | Draftと準備完了・マージ拒否、base変更・再確認、保護ルール（直線の履歴・古い承認の扱い・会話の解決・コードオーナーのレビュー。[#82](https://github.com/jinxin4869/git_study_app/pull/82)・[#85](https://github.com/jinxin4869/git_study_app/pull/85)・[#86](https://github.com/jinxin4869/git_study_app/pull/86)）、レビューのスレッド、CODEOWNERS | 実ユーザーへのレビュー依頼、ほかの保護ルール（署名の必須・デプロイの成功の必須など）、スレッドを差分の行に限ること |
| E06/T09 / 一部完了 | 計測、基本/高度な操作列、保存境界、全公開教材の整合性検査 | 未検証分岐を評価し、具体的な不具合・新操作に応じて追加。今回追加済みのworktree/bisect/sparse/部分stage/todo検証を未着手には戻さない |
| O01/O02 / 一部完了 | Node上の合成履歴の計測基盤、ブラウザでの端末出力の計測（[#57](https://github.com/jinxin4869/git_study_app/pull/57)）、グラフの描画のブラウザ計測と描き直しの省略（[#80](https://github.com/jinxin4869/git_study_app/pull/80)） | 実機・長時間の利用、1,000コミットを超える履歴 |
| D06 / 一部完了 | 名義確認、資産/依存の棚卸しと出典・本文・hash記録 | 9種の固定版の独立したライセンス本文は確保しない（[#78](https://github.com/jinxin4869/git_study_app/issues/78)で判断。8種は開発時だけで配布物に入らず、残る`client-only`がブラウザに届けるのは空のファイルのため）。native binaryを再配布する場合の条件確認。全配布形態の許諾確認完了ではない |
| O03 / 一部完了 | ブラウザでの計測と判断（[#57](https://github.com/jinxin4869/git_study_app/pull/57)）、端末の行の一覧のメモ化（[#66](https://github.com/jinxin4869/git_study_app/pull/66)）、上限を超えたときの途中保存の案内（[#59](https://github.com/jinxin4869/git_study_app/pull/59)）、上限で切らない判断（[#56](https://github.com/jinxin4869/git_study_app/issues/56)） | 10,000行を超える長さは未計測（途中保存で再現できない） |

## 未着手・保留／対象外の主な候補

| ID / ステータス | 残る作業・理由 |
| --- | --- |
| G11/G12/G13 / 未着手 | チーム運用、OS差、特定GUIの一連教材 |
| G05 / 一部完了 | CIの失敗ログと再実行（[#87](https://github.com/jinxin4869/git_study_app/pull/87)）。YAML・ジョブの構成・required checksの設定は未着手 |
| E04 / 保留 | index表現の全面統一。E08/O03の前提にせず、具体的な不具合・保守上の必要性が見つかった部分を検討 |
| A02/A09等の実機確認 / 一部を自動化 | ブラウザで再現できる範囲はE2Eで確かめる（[#84](https://github.com/jinxin4869/git_study_app/pull/84)）。実際のIME・ソフトキーボードの重なり方・読み上げソフト・実機のSafariは未確認で、手順と結果票だけがある |
| P08/O08/O09等 / 保留 | アカウント・クラウド同期・外部計測・PWA等は利用目的が具体化した時に再検討 |
| 判断済み（Issue） | ライセンス本文がない9種は今の記録のままにする（[#78](https://github.com/jinxin4869/git_study_app/issues/78)）。途中保存と端末出力は上限で切らない（[#56](https://github.com/jinxin4869/git_study_app/issues/56)） |

上記は主な残件です。全候補と過去の対応根拠は[ロードマップ](remaining_work_roadmap.md)に保持します。

## E08・O03を組み合わせる進め方

2026-10-26 JSTの相談で、保守性と長時間利用の性能の両方を進める方針を合意しました。[計測→小さな責務分割→必要な改善の順序と完了条件](maintainability_and_browser_performance.md)に記録しています。E04は保留を維持します。2026-11-29に、計測（[結果](browser_performance_baseline.md)）・端末のメモ化・最初の分割を行いました。残りは上の「一部完了」の表で追跡します。

## 追加機能の使い方

- 端末の「端末出力をコピー」で、押した時点の出力をコピーします。権限拒否時は表示された欄から手動で選択できます。
- 「入力補完・履歴検索」で候補を選ぶと入力欄へ移ります。末尾の候補が一つならTabでも補完できます。内容を確認してEnterで実行します。
- グラフのボタンで倍率と表示位置を変え、コミットの選択欄でメッセージ・親・第一親との差分ファイルを確認できます。閲覧操作はGitの状態を変えません。
- ファイル一覧の作成ボタンとプレビューの編集ボタンで作業ツリーを変更します。stageは別操作です。古い編集の上書き・同名作成・ファイル/フォルダの衝突を拒否し、削除には確認があります。演習切替や閉じる操作で未保存の下書きは破棄します。
- `npm run test:coverage`は単体テストの実行範囲を測ります。ブラウザE2Eや実Gitラボを合算した率ではありません。
- 計測・移植元記録・Draft・cleanの対応構文と制約は、上の関連文書と各PRを参照してください。

## 今回の追加対応の検証

- PR#31〜#35はL08→G09→L10→L06→G04の順に実装し、関連する変更ごとに分けました。前のPRを取り込んでから、次のPRをmain向けにして順にマージします。
- 145演習の参照解答・採点・学習順・保存境界を含む単体748件＋実Gitラボ7件、lint・型・build・ライセンス整合性検査が成功。
- 関連E2Eはdesktop/mobile/WebKitで、L08が9件、G09が39件、L10が45件、L06が39件、G04と今回全教材の組合せが27件成功（各再試行0）。重複する回帰を含むため合算しません。
- 完了は上表に記載した範囲です。L06の所要時間実測、G04のスレッド/保護ルール等は残し、実機・画面確認は従来どおり対象外です。

## 以前の検証記録（対象版を保持）

- PR#16〜#29のマージと日付はGitHubのmergedAtを確認しJSTへ換算しました。PR完了と候補全体の完了を区別しています。
- 最終統合内容は単体713件＋実Git7件、ライセンス収集器6件、3環境のライセンス整合性検査、lint・型・build、E2E444件が成功（再試行0）。自動E2Eは6構成（ChromiumのPC/390px/320px/タブレット、Firefox、WebKit）です。
- main `61756dc`の[Tests CI](https://github.com/jinxin4869/git_study_app/actions/runs/40256106359)は成功。実画面・実端末確認は今回対象外で、自動E2Eとは区別します。
- 以前の統合検証は#17〜#20で単体649件＋実Git7件・408 E2E、#22〜#25で単体661件＋実Git7件・420 E2Eでした。これらは当時の履歴であり、最新件数ではありません。
