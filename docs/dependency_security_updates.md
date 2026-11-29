# 依存関係のセキュリティ更新（2026-10-03）

残作業ロードマップのF09を、`fix/dependency-security-updates`で対応した。F01〜F08の修正済みコミット`7766b49`を基点としている。

## 主要な更新

| パッケージ | 更新前のlockfile | 更新後のlockfile |
| --- | --- | --- |
| Next.js | 15.5.8 | 15.5.27 |
| React / React DOM | 19.2.0 | 19.2.7 |
| diff | 8.0.2 | 8.0.4 |
| Vitest | 4.0.12 | 4.1.11 |
| Vite | 7.2.4 | 7.3.6 |
| Rollup | 4.53.3 | 4.64.0 |
| ESLint | 9.39.1 | 9.39.5 |
| eslint-config-next | 16.0.3 | 16.3.8 |
| typescript-eslint | 8.47.0 | 8.71.0 |
| PostCSS（全経路） | 8.5.6 / Next.js内8.4.31 | 8.5.28 |
| sharp | 0.34.5 | 0.35.5 |

Next.jsは[公式の9月セキュリティ更新](https://nextjs.org/blog/september-2026-security-release)の15系修正版を使う。ReactとReact DOMも同じ19.2系のパッチへ揃えた。Vitestは[redirect mockの修正](https://github.com/vitest-dev/vitest/security/advisories/GHSA-82fw-gwwq-j7x9)を含む4.1.11に更新した。

Vitestが使うViteは、既存のTSXテスト設定に対応する7系をdevDependenciesに明示した。Next.jsがPostCSS 8.4.31を固定しているため、`overrides.postcss`で同じ8系の修正版8.5.28を全経路に適用した。Next.jsが修正版を指定するようになった時点で、このoverrideを再検討する。

Babel、humanfs、ajv、baseline-browser-mapping、brace-expansion、browserslist、flatted、js-yaml、minimatch、nanoid、picomatchも互換範囲の修正版へ更新した。既存のESLintのフラット設定とReact Hooksの検査を維持するため、eslint-config-nextは現在使っている16系を更新している。

## npm監査の比較

更新前の`package.json`とlockfileを一時ディレクトリに取り出し、更新後と同じ日にnpmレジストリで監査した。表の件数は、間接依存から伝播する警告を含むパッケージ単位の件数であり、独立した脆弱性の数ではない。

| 対象 | 更新前 | 更新後 |
| --- | --- | --- |
| 本番依存（`npm audit --omit=dev`） | 5（Critical 1 / High 3 / Low 1） | 0 |
| 全依存（`npm audit`） | 30（Critical 2 / High 22 / Moderate 4 / Low 2） | 5（すべてHigh、開発用依存） |

### 残る警告

残る5パッケージは、次の一つの依存経路に由来する。

```text
eslint-config-next → @next/eslint-plugin-next → fast-glob → micromatch → braces
```

`braces@3.0.3`の深くネストしたglobパターンによるスタック枯渇に対して、[公開済みの修正版はまだない](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)。この経路は開発用のESLint設定に含まれる。本番依存の監査対象には入らないが、開発用の警告としては未解決であり、修正版・親ライブラリの対応後に再監査する。

ESLint 9系は[2026-08-06にサポート終了](https://eslint.org/version-support/)している。今回は9系の最終版を採用した。現在のeslint-plugin-react 7.37.5、eslint-plugin-jsx-a11y 6.10.2、eslint-plugin-import 2.32.0のpeerDependenciesはESLint 10を含まないため、10系への移行はこれらの対応と併せて進める必要がある。インストール時のESLintのdeprecated警告は残る。

## 再現と検証

Node.js 22.22.1 / npm 10.9.4で`npm ci`から再インストールした。Viteの要件に合わせ、package.jsonのNode.js要件を20.19以上の20系、22.12以上の22系、または24以上に明示し、READMEも更新した。CIと同じ22系の最新パッチを推奨する。

lockfileの更新には一時的にnpm 11.21.0を使用した。npm 10の依存解決処理がVitestの更新中に内部例外で停止したためで、通常のインストールとCIでは従来どおり`npm ci`を使える。

```bash
# 依存の更新を行う場合
npm exec --yes --package=npm@11.21.0 -- npm install

# lockfileからの再インストールと確認
npm ci
npm audit --omit=dev
npm audit
npm ls --all
npm test
npm run lint
npm run typecheck
npm run build
CI=1 npm run test:e2e -- --workers=2 --retries=0
```

- `npm ci`成功。本番監査は終了コード0、全依存の監査は残る5件により終了コード1。
- `npm ls --all`は終了コード0。invalid・missing・peer依存の不整合はない。Linuxで未使用のSharp WASM用任意依存2件（`@img/sharp-wasm32`、`@emnapi/runtime`）はextraneousとして表示される。
- ユニットテスト325件、lint、型チェック、本番ビルドが成功。
- Chromiumのdesktop・mobile・narrow・tabletのE2E 76件が成功。更新した本番ビルドから新しくサーバーを起動し、再試行なしで確認した。

本番への公開、Firefox・WebKit、実機IMEの確認は今回の範囲に含まれない。


## 学習体験改善時の再監査（2026-10-03 JST）

最新origin/main `ea90e1d` を基点に、ユーザーの依存メタデータ送信許可を得てnpmレジストリへ再監査した。本番は0件（終了コード0）、全依存はHigh 5件（終了コード1）で上記と同じ。`braces`の[告知](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)も再確認し、修正版はNoneだった。深くネストした攻撃者のglobパターンがbracesの再帰解析へ渡るとNodeプロセスのスタックを枯渇させる。ブラウザの演習入力がESLintのglob解析へ渡る経路はなく、この依存経路は開発lintに限られる。開発依存の警告は未解決として残す。

監査のfixAvailableは`eslint-config-next@14.2.35`へのメジャー変更を示すが、検査互換性を崩して件数だけ減らす更新は採用しなかった。lint/型/テスト/buildの無効化は行っていない。bracesまたは親依存の修正と、ESLint 10対応pluginの移行はO04の後回し課題。今回lockfileの依存バージョン変更なし。

今回もユニット494件、lint・型・本番ビルド、Chromium4サイズ/Firefox/WebKitのE2E計192件が成功した。アプリ検証は[学習体験改善の記録](learning_experience.md)を参照する。

## 学習説明・操作性改善時の再確認

2026-10-03 JST、基点 `a94b380` と今回のlockfileを確認。`npm audit`はHigh 5件で終了コード1、`npm audit --omit=dev`は0件で終了コード0。本番/開発の集計を分け、既存の履歴は保持する。

依存経路は引き続き `eslint-config-next → @next/eslint-plugin-next → fast-glob → micromatch → braces`。[bracesの公式告知](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)は修正版なし。深く入れ子になったbrace patternをNodeで解析するとstack overflowによる停止が起きる。アプリの学習コマンド/ファイル内容はこの開発用glob経路へ渡さず、通常のブラウザ学習がこの告知の入力条件を満たすとは確認していない。信頼しないパターンを扱うlint/toolingでは残課題となる。

最新eslint-plugin-react/jsx-a11y/importのpeerDependenciesはESLint 10を含まないことをnpm registryで再確認した。監査の候補 `eslint-config-next@14.2.35` への互換性を崩す変更は採用しない。修正版または親依存/plugin対応が出た時に移行を検証する。

アクセシビリティE2Eの実行依存を明確にするため、既にlockfileに存在するaxe-core 4.11.0を直接devDependencyにも指定した。依存バージョン変更はなく、npm 10の再生成で省かれたplatform libcメタデータを保持した。

CIは [checkout](https://github.com/actions/checkout)、[setup-node](https://github.com/actions/setup-node)、[upload-artifact](https://github.com/actions/upload-artifact) をv7へ更新した。公式のNode 24実行ランタイムとUbuntu 24.04での互換性を確認し、アプリ用Node 22の指定は維持する。最終的な実行結果は今回のPR checksと [改善記録](learning_refinements.md) に記録する。月次Dependabotと手動監査の手順を [runbook](release_runbook.md) に設定し、検査の無効化やaudit --forceは行わない。

CI run [37104472184](https://github.com/jinxin4869/git_study_app/actions/runs/37104472184) はSHA `107e773` で全チェック成功（unit565、E2E252、再試行なし）。ActionsのNode 20非推奨警告は解消し、ESLint 9のdeprecated警告は上記peer制約で残る。ubuntu-latestのUbuntu 26への自動切替予定も通知されたため、検証済みの `ubuntu-24.04` をCIに明示指定した。[公式の移行告知](https://github.com/actions/runner-images/issues/14748) と新しいPlaywrightの対応OSを確認してから、別途OS版を更新する。固定ラベルのOS更新は通常のrunnerイメージ更新を受ける。最終SHAの実行はPR checksを参照する。

## PR #6マージ後の再監査（2026-10-03 JST、基点 `cd3272d`）

この節のPRレビュー待ちは当時の履歴。取込後の再監査は末尾の2026-10-04節を参照する。

公開mainのlockfileを維持して再監査した。npm 10.9.4の全依存監査はHigh 5件・終了コード1。本番監査はbulk endpointの後のquick endpointでHTTP 400（deprecated endpoint）となり、**この失敗から本番0件とは判定しなかった**。監査用CLIのみnpm 11.21.0へ切り替え、以下を再実行した。アプリのpackage.json/lockfileは変更していない。

```bash
npm exec --yes --package=npm@11.21.0 -- npm audit --omit=dev --json
npm exec --yes --package=npm@11.21.0 -- npm audit --json
```

npm 11の結果は本番0件・終了コード0、全依存High 5件・終了コード1。`eslint-config-next → @next/eslint-plugin-next → fast-glob → micromatch → braces` の経路は同じ。[bracesの告知](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)では修正版なし。信頼しない深く入れ子のbrace patternを開発toolingで処理するとスタック枯渇の条件になる。ブラウザの演習入力・保存データ・ファイル内容はこのglob処理へ渡らない。開発依存の警告は解消していない。

npm registryのpeerDependenciesも再確認した。eslint-plugin-react 7.37.5、jsx-a11y 6.10.2、import 2.32.0は引き続きESLint 10を含まない。ESLint 9のdeprecated警告は残る。監査の候補14系へのダウングレード、強制peer無視、検査無効化は行わない。修正版/親依存/plugin対応が出た時に更新と全検証を行う。

既存Dependabot PRは今回の修正へ重複して取り込まない。

| PR | 判断 / 根拠 | 残る作業 |
| --- | --- | --- |
| [#7](https://github.com/jinxin4869/git_study_app/pull/7) | 互換依存8更新。verify [37106430247](https://github.com/jinxin4869/git_study_app/actions/runs/37106430247)成功。通常更新のレビュー候補 | 本PRとの統合後にも検証し、所有者が採用判断する。braces/ESLint警告の解消とは別 |
| [#8](https://github.com/jinxin4869/git_study_app/pull/8) | Vite 7→8のmajor | Node要件とVitest連携を別レビュー |
| [#9](https://github.com/jinxin4869/git_study_app/pull/9) | TypeScript 5→7のmajor | 型/設定/Next.js互換性を別レビュー |
| [#10](https://github.com/jinxin4869/git_study_app/pull/10) | Vitest 4→5のmajor | Vite/Node/API/実Git比較テストを別レビュー |
| [#11](https://github.com/jinxin4869/git_study_app/pull/11) | lucide-react 0.x→1.xのmajor | アイコンAPIとUIの互換性を別レビュー |

新しいmain/採用した依存PRの監査はその対象SHAで再実行する。既存PRのmerge、main直接push、手動deployは行っていない。

## 依存更新PR取込後の再監査（2026-10-04 JST）

対象 `4c119178b2f1df4fffc4382edf409c9abe12e2bb`。既存依存PRはすべてマージ済みであり、上のレビュー待ちは現在の残作業ではない。GitHubのマージ記録で確認した。

| PR | 取込SHA | 現在の対応範囲 |
| --- | --- | --- |
| [#7](https://github.com/jinxin4869/git_study_app/pull/7) | `40dd35f` | 互換依存8更新、axe-core 4.13.0等 |
| [#8](https://github.com/jinxin4869/git_study_app/pull/8) | `e0912cd` | Vite 8.3.1、ESMのVitest設定へ対応 |
| [#11](https://github.com/jinxin4869/git_study_app/pull/11) | `f923cd2` | lucide-react 1.49.0、既存アイコンAPI維持 |
| [#9](https://github.com/jinxin4869/git_study_app/pull/9) | `2b3e814` | TypeScript 7.0.2のnative CLIと互換API 6系を併用 |
| [#10](https://github.com/jinxin4869/git_study_app/pull/10) | `4c11917` | Vitest 5.0.2。Node要件・Oxc JSX変換・競合差分を修正 |

`typescript`名のnpm aliasはAPI用 `@typescript/typescript6`、`@typescript/native`名のaliasはCLI用 `typescript@7`。native CLIへ切り替えても、Next.js・ESLint等が読み込むAPIの互換性は別に確認する。Vitestでは自動JSX変換を設定し、Next.jsのjsx設定は維持した。対象mainの[CI 37134560373](https://github.com/jinxin4869/git_study_app/actions/runs/37134560373)は成功。今回もunit621件、lint・typecheck・buildと[公開smoke18件](post_release_verification.md)が成功した。

### 監査と残る条件

ユーザーの既存送信許可に基づき、npm 11.21.0 CLIで公開npmへ再監査した。JSONにerrorはなく、本番は0件・終了コード0、全依存はHigh 5件・終了コード1。package.json/lockfileの変更なし。全依存の警告は本番依存の警告とは分ける。

`eslint-config-next@16.3.8 → @next/eslint-plugin-next@16.3.8 → fast-glob@3.3.1 → micromatch@4.0.8 → braces@3.0.3` の開発lint経路。[GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)は対象 `<=3.0.3`、修正版None。npm registryの最新bracesも3.0.3。攻撃者が深く入れ子のbrace patternをこの解析へ渡すと、再帰処理がスタックを枯渇させNodeプロセスを停止させる。ブラウザの演習入力・保存データ・ファイル内容はこのlint glob経路へ渡らない。未修正警告は残し、信頼しないglobを開発toolingで処理する用途が加われば適用条件を再評価する。

以下は当日のnpm registryの最新版とpeerDependencies。ESLint 10はまだ必要な3 pluginの対応範囲にないため、ESLint 9のdeprecated警告は残る。

| plugin | 最新版 | ESLint peerDependencies |
| --- | --- | --- |
| eslint-plugin-react | 7.37.5 | `^3 || ^4 || ^5 || ^6 || ^7 || ^8 || ^9.7` |
| eslint-plugin-jsx-a11y | 6.10.2 | `^3 || ^4 || ^5 || ^6 || ^7 || ^8 || ^9` |
| eslint-plugin-import | 2.32.0 | `^2 || ^3 || ^4 || ^5 || ^6 || ^7.2.0 || ^8 || ^9` |

監査のfixAvailableはeslint-config-next 14.2.35へのメジャー変更を示すが、互換性を崩すダウングレードは採用しない。強制peer無視、audit --force、lint/a11y検査の無効化も行わない。F09の既存更新とO04の監査/通知/手順は実施済み、braces修正とESLint 10移行自体は未完了。

### 次回以降の確認

月次Dependabotは既存の `.github/dependabot.yml` で有効。次回月次確認の目安は2026-11、依存PRを取り込んだ時にも以下を実行し、対象SHA・日時・CLI・終了コード・JSON errorの有無・本番/全依存の件数を追記する。監査の通信エラーを0件と扱わない。

```bash
npm ci --no-audit
npm exec --yes --package=npm@11.21.0 -- npm audit --omit=dev --json
npm exec --yes --package=npm@11.21.0 -- npm audit --json
npm view braces@latest version --json
npm view eslint-plugin-react@latest version peerDependencies --json
npm view eslint-plugin-jsx-a11y@latest version peerDependencies --json
npm view eslint-plugin-import@latest version peerDependencies --json
npm ls braces --all
```

bracesの修正版または親依存の修正経路が出た時、ESLint 10を必要なpluginが正式サポートした時に別PRで互換更新を検証する。更新PRはlint・typecheck・unit・build・Chromium4サイズ/Firefox/WebKitのE2Eを通し、公開後に対象SHAを記録して公開smokeを実行する。新たな本番警告や現用途の不具合は月次を待たず対応する。ESLint deprecated警告だけを消すために互換性を壊す更新はしない。

## 互換範囲の更新とNext.js 15.5.29（2026-11-28 JST）

Dependabotの[#37](https://github.com/jinxin4869/git_study_app/pull/37)と同じ6件（lucide-react 1.64.0、react/react-dom 19.3.1、@playwright/test 1.64.1、axe-core 4.14.0、eslint-config-next 16.4.3）を取り込み、Next.jsを15.5.28から15.5.29へ上げました。15.5.29は15系のbackport版で、15.5.28までが対象の3件（画像最適化のSVG拒否の回避、Edge runtimeでのHttpOnly cookieの露出、取得した応答を転送する自前ホスト環境での応答の混入）を修正しています。このアプリは`next/image`・Edge runtime・middlewareを使っていません。Next.js 16への更新（[#41](https://github.com/jinxin4869/git_study_app/pull/41)）は今回は採用しません。

上記の手順（npm 11.21.0）で監査した結果、本番依存は0件、全依存はmoderate 7件です。7件はeslint-config-next経由のtypescript-eslintとminimatchで、開発時だけに使います。

ESLint 10（[#40](https://github.com/jinxin4869/git_study_app/pull/40)）は見送ります。eslint-plugin-react 7.37.5、eslint-plugin-jsx-a11y 6.10.2、eslint-plugin-import 2.32.0の最新版のpeerがESLint 9までのためです。

3環境のライセンス一覧と直接依存の目録は`npm run licenses:refresh`で作り直しました。上流から本文を取得している`@next/*`とeslint-config-nextの8件は、v15.5.29とv16.4.3のタグのコミットへ証跡を更新しました。`license.md`の本文のハッシュは、以前の版と同じです。

## diff 9.0.0（2026-11-28 JST）

[#38](https://github.com/jinxin4869/git_study_app/pull/38)と同じく、diffを8.0.4から9.0.0へ上げました。このアプリは`diffLines`（コミットの差分）、`diffArrays`（行単位の3-way merge）、`createTwoFilesPatch`（画面の差分表示）を使っています。9.0の主な変更は、ES5対応の終了と、パッチの解析・出力（`parsePatch`・`formatPatch`）の修正です。

画面の差分表示では、`--- a/<file>`・`+++ b/<file>`の末尾に付いていたタブが出なくなります。実Gitの`git diff`と同じ形です。行単位のmergeと実Gitの比較テストを含む単体テストに変化はありません。

diff 9は型定義を同梱しているので、使われていなかった`@types/diff`を依存とライセンスの目録から外しました。あわせて、公開する一覧表（`public/licenses/README.md`）の直接依存の版が[#47](https://github.com/jinxin4869/git_study_app/pull/47)の更新前のままだったので、目録の更新で表もそろえ、`licenses:check`でずれを検出するようにしました。

## framer-motion 14.7.1（2026-11-28 JST）

[#39](https://github.com/jinxin4869/git_study_app/pull/39)と同じく、framer-motionを12.23.24から14.7.1へ上げました。このアプリが使うのは`motion`と`useReducedMotion`だけです（トップページ、学習画面、コミットグラフ）。13.0は任意依存の`@emotion/is-prop-valid`を外し、14.0は13.0〜13.4との互換のために残していた内部APIを外しました。どちらもこのアプリでは使っていません。React 19はpeerの範囲内です。

## 互換範囲の11件（2026-11-29 JST）

Dependabotの[#64](https://github.com/jinxin4869/git_study_app/pull/64)で、framer-motion 14.14.0、lucide-react 1.77.0、tailwind-merge 3.7.1、@playwright/test 1.65.1、@tailwindcss/postcss・tailwindcss 4.3.5、vitest・@vitest/coverage-v8 5.1.1、axe-core 4.14.1、eslint-config-next 16.4.6、vite 8.3.8を取り込みました。公開から7日経つまで提案しない設定（[#62](https://github.com/jinxin4869/git_study_app/pull/62)）の後に作られたまとめです。

`npm run licenses:refresh`で3環境の一覧と目録を作り直し、参照されなくなった本文4件を削除しました。上流の証跡は、eslint-config-next・@next/eslint-plugin-nextをv16.4.6、@rolldown/binding-*（5件）をv1.2.19のタグのコミットへ更新しました。本文のハッシュは以前と同じです。

監査（npm 11.21.0）は、本番依存が0件、全依存がmoderate 7件（eslint-config-next経由のtypescript-eslintとminimatch）で、変わりません。

## Next.js 16.4.6（2026-11-29 JST）

Next.jsを15.5.29から16.4.6へ上げました（[#51](https://github.com/jinxin4869/git_study_app/issues/51)で判断）。16.4.6は公開から20日経っていて、すでに入っているeslint-config-next 16.4.6と版がそろいます。

[公式の移行ガイド](https://nextjs.org/docs/app/guides/upgrading/version-16)の破壊的変更のうち、このアプリに当てはまるのは次の2つです。

- `next build`がTurbopackで行われるようになった。ビルドの成果物が変わるので、全E2Eと公開版のsmokeで確かめる
- 対応ブラウザの下限がChrome・Edge・Firefox 111、Safari 16.4になった。READMEの動作環境に書いた

非同期になったRequest API（`params`・`searchParams`・`cookies()`・`headers()`）、middleware、`next/image`、`next lint`、AMP、runtime configは使っていません。ビルドのときにNext.jsが`tsconfig.json`の`jsx`を`react-jsx`に書き換えたので、その変更も含めています。

ライセンス記録は`npm run licenses:refresh`で作り直しました。Next.js 16が同梱する依存の本文が増え、参照されなくなった本文3件を削除しました。上流の証跡は、`@next/env`と`@next/swc-*`（5件）をv16.4.6のタグのコミットへ更新しました。`license.md`のハッシュは以前と同じです。

監査（npm 11.21.0）は、本番依存が0件、全依存がmoderate 7件で、変わりません。
