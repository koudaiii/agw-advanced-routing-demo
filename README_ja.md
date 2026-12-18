# Application Gateway Advanced Routing — 実機デモ キット

[English](README.md) | 日本語

[Azure Application Gateway の高度なルーティング ルール (プレビュー)](https://learn.microsoft.com/ja-jp/azure/application-gateway/advanced-rules) と [高度な負荷分散 (プレビュー)](https://learn.microsoft.com/en-us/azure/application-gateway/advanced-load-balancing) のデモです。Bicep で実際のゲートウェイを作り、ブラウザーで動くシミュレーターで振り分けを予測して、実機の応答と比べます。

発表の内容は、Microsoft Ignite 2026 の Application Gateway の発表まとめを参照してください: [Markdown](docs/agw-ignite-2026-announcements_ja.md) / [Web ページ](https://koudaiii.com/agw-advanced-routing-demo/agw-ignite-2026-announcements_ja.html)。

**発表用スライド** ([日本語](https://koudaiii.com/agw-advanced-routing-demo/agw-ignite-2026-slides_ja.html?lang=ja) / [English](https://koudaiii.com/agw-advanced-routing-demo/agw-ignite-2026-slides.html?lang=en)): 発表の全体像、リクエストの流れ、実機で確かめたはまりどころを 16 枚で説明します。矢印キー / Space で段階表示とページ送り、F で全画面、「印刷 / PDF」で全スライドを印刷できます。ローカルでは `docs/agw-ignite-2026-slides_ja.html` をブラウザーで開き、日本語を選んでください。同じ場所の `ignite-slides.css` と `ignite-slides.js` も必要です。スライド自体は Azure にリクエストしません。

**シミュレーター** ([Web ページ](https://koudaiii.com/agw-advanced-routing-demo/agw-routing-simulator.html?lang=ja)。`agw-routing-simulator.html` をブラウザーで開いても使えます。Web ページは HTTPS なので、HTTP のゲートウェイへの送信はファイルから行います): 左でリクエストを選ぶと、経路図と予測に、どのプールのどのサーバーが応答するかが表示されます。ゲートウェイ URL を入れると実機にもリクエストを送り、実機の応答を予測と並べて表示します。

![シミュレーター: 左にリクエストのプリセットと入力欄、中央にクライアントから WAF とルールを経てプールとサーバーに至る経路図、下に予測した応答](docs/images/simulator_ja.png)

**構築ガイド** ([Web ページ](https://koudaiii.com/agw-advanced-routing-demo/agw-advanced-routing-demo-guide_ja.html)、`docs/agw-advanced-routing-demo-guide_ja.html`): 構成、バックエンドとゲートウェイの作り方、デモの進め方をまとめています。

![構築ガイドの冒頭。目次と構成図](docs/images/guide_ja.png)

**実機確認の FAQ** ([Web ページ](https://koudaiii.com/agw-advanced-routing-demo/agw-e2e-faq_ja.html)、`docs/agw-e2e-faq_ja.html`): `deploy/e2e.sh` の実行のしかた、結果の読み方、確かめた内容をまとめています。

![e2e.sh の FAQ の冒頭と目次](docs/images/faq_ja.png)

## AI エージェントでワークショップを進める

このリポジトリには、エージェント スキル `agw-advanced-routing-workshop` (`.agents/skills/agw-advanced-routing-workshop/SKILL_ja.md`。英語は `SKILL.md`) が入っています。前提条件の確認、デプロイ、`test.sh` と `e2e.sh`、期待する結果つきのライブ デモ、既知の問題、後片付けまで、ワークショップ全体の手順を AI コーディング エージェントに示します。`.claude/skills` は `.agents/skills` へのリンクなので、このリポジトリで Claude Code を起動すればスキルが見つかります。「Application Gateway の高度なルーティングのワークショップを進めて」「カナリアのデモをリハーサルしたい」のように普通の言葉で頼んでください。Azure の操作は費用と時間がかかるため、スキルはエージェントに、操作のたびに事前に確認するよう指示しています。

## 概念図

図は Microsoft Learn の [Azure Application Gateway の高度なルーティングルール (プレビュー)](https://learn.microsoft.com/ja-jp/azure/application-gateway/advanced-rules) から引用しています。

**階層: リクエスト ルーティング ルール → 高度なルーティング マップ → ルール → 条件セット → ルーティング条件**

![リクエストルーティングルールから高度なルーティングマップ、ルール、条件セット、ルーティング条件までの階層を示す図](https://learn.microsoft.com/azure/application-gateway/media/advanced-rules/advanced-routing-hierarchy.png)

**基本・パスベース・高度なルーティング ルールのリクエストの流れ**

![基本、パスベース、高度なルーティングルールのためのアプリケーションゲートウェイのリクエストフローの図](https://learn.microsoft.com/azure/application-gateway/media/advanced-rules/rule-flows.png)

### 高度な負荷分散 (プレビュー)

図は Microsoft Learn の [Advanced load balancing on Azure Application Gateway (Preview)](https://learn.microsoft.com/en-us/azure/application-gateway/advanced-load-balancing) から引用しています。

**プール選択: 重み付け配分と優先度ベース**

![重み付けプール選択と、プライマリ/スタンバイのプールによる優先度ベース選択を比較する図](https://learn.microsoft.com/azure/application-gateway/media/advanced-load-distribution/pool-selection.png)

**サーバー選択: Round Robin、Weighted Round Robin、Least Connections**

![バックエンドプール内で Round Robin、Weighted Round Robin、Least Connections を比較する図](https://learn.microsoft.com/azure/application-gateway/media/advanced-load-distribution/server-selection.png)

**読み方**: 一致したルールのプールは、次の 2 つの方式のどちらかで選ばれます。
- **重み付け (Weighted)**: 重みの比率で振り分けます (例: 重み 8 と 2 なら 80% / 20%)。プールが異常でも、設定した割合は変わりません。そのため、正常なサーバーがないプールに送られたリクエストは失敗します。
- **優先度 (Priority)**: 優先度 1 のプールが最小正常割合を満たす間は、そこに送ります。満たさなければ、優先度 2 のスタンバイに切り替えます。

## このリポジトリの内容

| パス | 内容 |
|---|---|
| `agw-routing-simulator.html` | 単体で動くシミュレーター。ゲートウェイ URL が空ならオフラインで動き、URL を入れると実機にリクエストを送って予測と比べます。ブラウザーの言語に合わせて日本語か英語で表示します |
| `tests/simulator.test.mjs` | シミュレーターのブラウザー テスト (「テスト」を参照) |
| `docs/agw-advanced-routing-demo-guide_ja.html` | 構築ガイド (日本語)。英語は `docs/agw-advanced-routing-demo-guide.html` |
| `docs/agw-ignite-2026-announcements_ja.md` / `.html` | Microsoft Ignite 2026 の Application Gateway の発表まとめ (日本語)。デモ環境での検証結果を含みます。英語は `docs/agw-ignite-2026-announcements.md` / `.html` |
| `docs/agw-ignite-2026-slides.html` / `_ja.html` | 英語・日本語の発表用ページ。テーマ、SVG 図、スライドの内容、ページ操作は `docs/ignite-slides.css` と `docs/ignite-slides.js` で共有します |
| `backend/server.js` | 依存なしの Node.js バックエンド。1 つのプロセスが 1 台のサーバーです。どのサーバーが応答したかと、受信したリクエスト ヘッダー (Application Gateway が付けた `X-Forwarded-*` などを強調) を HTML か JSON で返します。サーバー名は応答ヘッダー `x-backend-srv` にも入ります。CORS 対応済み (`ALLOW_ORIGIN`、既定は `*`) |
| `backend/pools.conf` | VM 1 のサーバー名・ポート・表示名・色・遅延。10 台 (`srv-web`、`srv-partner`、`srv-tenant`、`srv-api-v2`、`srv-mobile` がポート 8080–8083、8085。サーバー選択用に、3 秒遅れる `srv-slow` 8086 と `srv-rr-a` 8087。優先度用の `srv-standby` 8088 と機能フラグ用の `srv-flag-off` 8089。Cookie アフィニティ用の `srv-aff-a` 8084) |
| `backend/pools-canary.conf` | VM 2 のサーバー (`srv-canary` 8080。サーバー選択用に `srv-fast` 8086 と `srv-rr-b` 8087。優先度用の `srv-primary` 8088 と機能フラグ用の `srv-flag-on` 8089。Cookie アフィニティ用の `srv-aff-b` 8084) |
| `deploy/deploy.sh` | リソース グループを作り、`deploy/main.bicep` をデプロイします。SSH 鍵がなければ生成します |
| `deploy/main.bicep` | VNet、バックエンド VM 1 (10 プロセス: ポート 8080–8089)、VM 2 (6 プロセス: `srv-canary` 8080、`srv-aff-b` 8084、`srv-fast` 8086、`srv-rr-b` 8087、`srv-primary` 8088、`srv-flag-on` 8089)、NAT Gateway、WAF ポリシー、Application Gateway、8 つのリスナー。4 つは高度なルールと専用のマップを持ちます: `rule1` / `advancedRoutingMap1` (ポート 80)、`rule-canary` / `canaryMap` (ポート 8080)、`rule-priority` / `priorityMap` (ポート 8090)、`rule-flag` / `flagMap` (ポート 8100)。3 つはサーバー選択用の Basic のルールです: `rule-rr` (ポート 8110)、`rule-rr-slow` (ポート 8120)、`rule-lc` (ポート 8130)。1 つは Cookie アフィニティを有効にした Basic のルールです: `rule-affinity` (ポート 8140) |
| `deploy/make-cloud-init.sh` / `cloud-init.yaml` | バックエンド VM 1 の初期化データ (`backend/server.js` を埋め込み)。NodeSource から Node.js 26 (現行の LTS) を入れる |
| `deploy/nodesource-repo.gpg.key` | NodeSource の apt リポジトリの署名鍵。両方の初期化データに埋め込む。指紋 `6F71 F525 2828 41EE DAF8 51B4 2F59 B5F9 9B1B E0B4` |
| `deploy/cloud-init-canary.yaml` | カナリア VM 2 の初期化データ (`backend/pools-canary.conf` から生成) |
| `deploy/canary-check.sh` | 指定した URI に 100 回連続で送り、`x-backend-srv` からサーバー別の件数と割合を表示します。最初の引数はリスナー名です。カナリアは `./canary-check.sh canary` |
| `deploy/lb-check.sh` | 指定した URI に件数分 (既定は同時 6 件) 送り、サーバーごとの件数、割合、平均の時間と、全体の所要時間を表示します。サーバー選択は `./lb-check.sh rr` (`rr-slow`、`lc` も同様) |
| `deploy/listeners.sh` | リスナーごとのポートの変数 (`LISTENER_<NAME>_PORT`。既定値は `main.bicep` と同じ)。`e2e.sh`、`test.sh`、`canary-check.sh`、`lb-check.sh` が読み込みます |
| `deploy/test.sh` | シミュレーターのシナリオを curl で実機に送り、応答したサーバーを一覧表示します |
| `deploy/e2e.sh` | シミュレーターが前提としている挙動を実機で確かめる E2E テストです。ルールの重なり、大文字と小文字、重複したヘッダー、パスの正規化、クエリ文字列、全リスナーでの WAF、プール選択の件数を調べ、PASS / FAIL / OBSERVE (未確認の挙動) を表示します。ゲートウェイの構成は変えません: `AGW_PUBLIC_IP=<IP> ./e2e.sh`。実行のしかたと結果の読み方は [FAQ](https://koudaiii.com/agw-advanced-routing-demo/agw-e2e-faq_ja.html) (`docs/agw-e2e-faq_ja.html`) |
| `.agents/skills/agw-advanced-routing-workshop/` | ワークショップを進めるためのエージェント スキル (「AI エージェントでワークショップを進める」を参照)。`.claude/skills` はここへのリンクです |
| `docs/images/` | この README で使うスクリーンショット |
| `.github/workflows/pages.yml` / `.github/pages/build.sh` | 構築ガイド、Ignite 2026 の発表まとめ・スライド、実機確認の FAQ、シミュレーターを GitHub Pages で公開します。シミュレーターのテストリクエストは、読者自身のブラウザーから 1 回につき最大 100 件送ります。トップ ページ (`index.html`) はシミュレーターのコピーで、ブラウザーの言語に合わせて日本語か英語で表示します。Settings → Pages → Source を「GitHub Actions」にする必要があります。「Deploy from a branch」にすると、リポジトリ全体が公開されます |

## 手順

```bash
az login
cd deploy
./deploy.sh
AGW_PUBLIC_IP=<deploy.sh が表示したパブリック IP> ./test.sh
AGW_PUBLIC_IP=<ゲートウェイのパブリック IP> ./canary-check.sh canary /app/home 100   # リスナー canary (ポート 8080) に 100 回送り、サーバー別に数える
```

`AGW_PUBLIC_IP` には、Application Gateway のパブリック IP アドレス (例: `203.0.113.10`) を、ポートを付けずに指定します。`deploy.sh` が最後に表示します。あとから確かめるときは `az network public-ip show -g rg-agw-advrouting-demo -n agwdemo-agw-pip --query ipAddress -o tsv` を実行します。`canary-check.sh` と `lb-check.sh` は、最初の引数で送り先のリスナー名 (`http`、`canary`、`priority`、`flag`、`rr`、`rr-slow`、`lc`、`affinity`) を受け取ります。各リスナーのポートは `deploy/listeners.sh` の `LISTENER_<NAME>_PORT` で、`main.bicep` と同じ値です。ポートが違うゲートウェイでは、環境変数で上書きします (例: `LISTENER_CANARY_PORT=9080`)。

デプロイには 15〜20 分ほどかかります (Application Gateway の作成と更新に時間がかかるため)。ブラウザーで `http://<ゲートウェイのパブリック IP>/app/home` を開くと、応答したサーバーのページが表示されます。ヘッダーを付ける場合は、curl かブラウザー拡張 (ModHeader など) を使います。

デプロイは Bicep (`main.bicep`、ARM API `Microsoft.Network/applicationGateways@2026-03-01`) で行います。Advanced routing の CLI コマンド (`az network application-gateway advanced-routing-set` / `advanced-routing-map`) は、Azure CLI 2.92.0 以降で使えます。デプロイした条件セットとルールの確認に使います (ガイドの 5.1 を参照)。プールの重み、優先度ベースのプール、Least Connections は表示されず、更新コマンドはこのゲートウェイに使えません (「補足」を参照。これらの設定は API 2026-03-01 の `az rest` で読みます。ガイドの 5.1 を参照)。

## リスナー

| ポート | ルール / マップ | 見せること |
|---|---|---|
| 80 | `rule1` / `advancedRoutingMap1` | 条件による振り分け: ヘッダー、パス、クエリ文字列、User-Agent のルール、リダイレクト、既定プール (`pool-web`) |
| 8080 | `rule-canary` / `canaryMap` | カナリア: 重み付け、`pool-web` 90% / `pool-canary` 10% |
| 8090 | `rule-priority` / `priorityMap` | 優先度ベース: まず `pool-primary`、Primary が異常なら `pool-standby` |
| 8100 | `rule-flag` / `flagMap` | 機能フラグ: `X-Feature: new` は `pool-flag-on`、それ以外は `pool-flag-off` |
| 8110 | `rule-rr` / `pool-rr` | サーバー選択: 速い 2 台の Round Robin |
| 8120 | `rule-rr-slow` / `pool-rr-slow` | サーバー選択: 遅いサーバーが 1 台ある Round Robin |
| 8130 | `rule-lc` / `pool-lc` | サーバー選択: 8120 と同じ遅いサーバーと速いサーバーの Least Connections |
| 8140 | `rule-affinity` / `pool-affinity` | Cookie アフィニティ: アフィニティの Cookie を送り返すクライアントは、2 台のうち同じサーバーに届く |

### カナリア (ポート 8080)

ルール `canary-split` が、ポート 8080 のすべてのリクエストを `pool-web` 90% / `pool-canary` 10% に振り分けます (高度なルールの重み付け)。URI では絞りません。

```text
client --:8080--> listener-canary --> rule-canary (Advanced)
                                            |
                                            v   マップ canaryMap
                                  rule: canary-split  (パス ^/ = 全リクエスト)
                                            |   WeightedDistribution
                              +-------------+-------------+
                              |                           |
                        weight 90                   weight 10
                              |                           |
                              v                           v
                     pool-web (VM1 :8080)        pool-canary (VM2 :8080)
                     既存バージョン                新バージョン
```

`pool-canary` のサーバー (`srv-canary`) は VM 2 (192.168.1.11) の 8080 番、`pool-web` のサーバー (`srv-web`) は VM 1 の 8080 番で動きます。同じポートで別の応答を返すため、IP アドレスを分けています。VM 2 を別ポートにできるかは未検証です (高度なルールでは、プールごとにバックエンド設定を持てます)。

### 優先度ベース (ポート 8090)

ルール `rule-priority` (Advanced、優先度 300) がマップ `priorityMap` を使います。マップの中では、全パスに一致するルール `priority-split` が `pool-primary` (VM 2 の `srv-primary`、8088 番、優先度 1) に送ります。`pool-primary` の正常なサーバーが最小正常割合 60% を下回ると、`pool-standby` (VM 1 の `srv-standby`、8088 番、優先度 2) に切り替えます。既定の振り分け先は `pool-standby` です。各プールは 1 台なので、切り替えはプール全体の単位です。

- 確認: `AGW_PUBLIC_IP=<IP> ./canary-check.sh priority /app/home 100`
- 停止と復旧 (手動): `az vm run-command invoke -g rg-agw-advrouting-demo -n agwdemo-backend-canary --command-id RunShellScript --scripts "systemctl stop agw-srv@srv-primary"` で VM 2 のサーバー `srv-primary` を止めます。切り替わるまで約 2〜3 分かかります。`systemctl start agw-srv@srv-primary` で戻すと、また `pool-primary` に送られます。このサーバーは 8090 番だけに使われているため、ほかのポートには影響しません。
- シミュレーターの「テストリクエスト」は、入力欄のリクエスト (メソッド、パス、クエリ、ヘッダー。「リクエストを送信」と同じ) を件数分 (最大 100 件) 送り、どのプールのどのサーバーに届いたかを数えます (例: `pool-primary › srv-primary`)。結果は「実機の応答」に表示します。10 秒以内に応答がないリクエストは、失敗として数えます。

### 機能フラグ (ポート 8100)

クライアントがヘッダーでフラグをオンにします。`X-Feature: new` を付けたリクエストは `pool-flag-on` (VM 2 の `srv-flag-on`、8089 番) に、それ以外は既定の `pool-flag-off` (VM 1 の `srv-flag-off`、8089 番) に送ります。確認: `curl -H "X-Feature: new" http://<ゲートウェイのパブリック IP>:8100/`。完全一致で書いたヘッダーの値は、大文字と小文字を区別します。`X-Feature: NEW` は `pool-flag-off` に送られます (2026-11-26 に実機で確認)。一方、正規表現の条件は区別しません (「補足」を参照)。

クライアントが選ぶ方式で、ランダムには分けないため、A/B テストではありません。統計的な A/B テストは issue #27 で扱います。

### サーバー選択 (ポート 8110 / 8120 / 8130)

この 3 つのポートでは、1 つのプールの中でゲートウェイがサーバーをどう選ぶか、1 台が詰まったとき (hot spot) に何が起きるかを見せます。各ポートは Basic のルールで、2 台入りのプール 1 つに送ります。

| ポート | ルール / プール | サーバー (`x-backend-srv`) | 見せること |
|---|---|---|---|
| 8110 | `rule-rr` / `pool-rr` | `srv-rr-a` (VM 1 の 8087 番)、`srv-rr-b` (VM 2 の 8087 番)。どちらも速い | Round Robin: 交互に届く |
| 8120 | `rule-rr-slow` / `pool-rr-slow` | `srv-slow` (VM 1 の 8086 番、3 秒待つ)、`srv-fast` (VM 2 の 8086 番) | 遅いサーバーがある Round Robin: 約半分のリクエストが 3 秒待つ |
| 8130 | `rule-lc` / `pool-lc` | 8120 と同じ 2 台 | Least Connections: 新しいリクエストは遅いサーバーを避ける |

```bash
AGW_PUBLIC_IP=<IP> ./lb-check.sh rr /app/home 100 6   # 約半分ずつ。所要時間は短い
AGW_PUBLIC_IP=<IP> ./lb-check.sh rr-slow /app/home 100 6   # srv-slow が約半分。所要時間は約 25 秒以上
AGW_PUBLIC_IP=<IP> ./lb-check.sh lc /app/home 100 6   # srv-slow は 10 件以下。所要時間は rr-slow より明らかに短い
```

- `lb-check.sh` は同時に 6 件を保って送り、サーバーごとの件数、割合、平均の時間と、全体の所要時間を表示します。Least Connections と Round Robin の差は、遅いサーバーに前のリクエストが残っている間にだけ出るため、リクエストを重ねて送る必要があります。1 件ずつ送る `canary-check.sh` では差が出ません。
- シミュレーターの「テストリクエスト」も同じ送り方 (同時 6 件) で、全体の所要時間とサーバーごとの平均を表示します。プリセットは「Round Robin (ポート 8110)」「Round Robin 遅いサーバーあり (ポート 8120)」「Least Connections (ポート 8130)」です。
- ポートは 1 つずつ試してください。8120 と 8130 は同じ 2 台を使うため、一方のリクエストが、もう一方から見える接続数を変えます。
- `srv-slow` は `/healthz` 以外のすべてのリクエストで 3 秒待ちます。プローブのタイムアウト (20 秒) より短いため、遅いサーバーも正常のままです。応答しなくなったサーバーは、どちらのアルゴリズムでもヘルス プローブで外れます。Least Connections が役に立つのは、プローブには合格するが遅いサーバーがあるときです。
- Cookie によるアフィニティが有効だと、Least Connections は使われません。バックエンド設定 `hs-8086` と `hs-8087` では無効にしています。
- アルゴリズムはプールに設定します: `pool-lc` の `serverSelectionAlgorithm: 'LeastConnections'`。このプレビューの項目は、公開 API 仕様にも Bicep の型定義にもありません。ポータルでプールを変更し、前後のゲートウェイを比べて見つけました (`docs/superpowers/specs/2026-11-25-server-selection-demo-design.md`)。
- サーバーは最初の起動時 (cloud-init) に入ります。この変更より前にデプロイした環境は、`./cleanup.sh` の後に `./deploy.sh` で作り直してください。`srv-` への名前変更より前にデプロイした環境も、VM の初期化 (cloud-init) が変わったため同様に作り直してください。

プールの名前は、ポータルに表示されるゲートウェイのバックエンド プールの名前です (`pool-web`)。サーバー (Node.js のプロセス) には別の名前を付け、`srv-` で始めます (`srv-web`)。`x-backend-srv` ヘッダーにはサーバー名が出ます。`pool-primary` / `pool-standby` (8088 番) と `pool-flag-on` / `pool-flag-off` (8089 番) には、それぞれ専用のサーバー (`srv-primary`、`srv-standby`、`srv-flag-on`、`srv-flag-off`) があります。どれかを止めても、ほかのポートには影響しません。

### Cookie アフィニティ (ポート 8140)

ポート 8140 では、Cookie によるアフィニティを見せます。Basic のルール `rule-affinity` は、バックエンドのポート 8084 で動く 2 台 (VM 1 の `srv-aff-a` と VM 2 の `srv-aff-b`) が入った `pool-affinity` に送ります。バックエンド設定 `hs-8084` は `cookieBasedAffinity: 'Enabled'` で、ほかのバックエンド設定はすべてアフィニティを無効にしています。

- Cookie を持たないリクエストは、Round Robin で 2 台に分かれて届きます。
- 最初の応答で、ゲートウェイがアフィニティの Cookie (`ApplicationGatewayAffinity`) を発行します。それを送り返すクライアントは、毎回同じサーバーに届きます。

```bash
curl -s -o /dev/null -D - http://<IP>:8140/app/home | grep -i x-backend-srv                    # srv-aff-a か srv-aff-b (交互)
curl -s -c jar -b jar -o /dev/null -D - http://<IP>:8140/app/home | grep -i x-backend-srv      # 繰り返すと毎回同じサーバー
```

シミュレーターのプリセット「Cookie アフィニティ (ポート 8140)」でも説明を表示します。ただし、テストリクエストはブラウザーから送るため Cookie を送れず、2 台に分かれて届きます。固定されることは、curl か `deploy/e2e.sh` (C3〜C5) で確かめてください。

## テスト

```bash
node --test backend/server.test.js tests/simulator.test.mjs tests/docs.test.mjs tests/pools-conf.test.mjs tests/scripts.test.mjs
```

- `backend/server.test.js`: バックエンドの遅延、正常性の確認、CORS の事前確認。
- `tests/simulator.test.mjs`: headless Chrome でシミュレーターを動かします。「リクエストを送信」や「テストリクエストを送る」を押したときに、予測が入力欄 (ヘッダー、メソッド、パス、クエリ、クライアント IP) に従うこと、テストリクエストが入力欄のリクエストを送ること (ローカルの代役ゲートウェイで確認)、ポート 8080、8090、8110〜8140 ではリクエストで振り分けないと表示すること、ポート 8140 で Cookie アフィニティを説明すること、ルールの編集で 100 件の上限をマップごとに数え、`(?i)` などの RE2 のフラグを受け付けること (先読みは受け付けない)、経路図のリスナーがリクエストのポートに従うこと (WAF に遮断された場合も)、保存した設定がそのまま読み込まれることを確かめます。Chrome が見つからないときはスキップします。場所は `CHROME_PATH` で指定できます。
- `tests/pools-conf.test.mjs`: バックエンドのサーバーの一覧 (`backend/pools.conf`、`backend/pools-canary.conf`) が 1 行 5 項目でポートが重複しないこと、`srv-aff-a` と `srv-aff-b` が 8084 番であること、`deploy/main.bicep` で Cookie アフィニティが有効なのは `hs-8084` だけであることを確かめます。
- `tests/docs.test.mjs`: ドキュメントの各ページで、h1〜h4 の見出しが自分へのリンクを持つこと、id が重複しないこと、英語版と日本語版が同じアンカーを使うことを確かめます。
- GitHub Actions (`.github/workflows/test.yml`) が、pull request ごとと `main` への push ごとに同じコマンドを実行します。

## 補足

- WAF はルーティングより前に評価されます。User-Agent に `agw-block-demo` を含むリクエストは、どのクライアントからでも 403 になります。ルールはテンプレートの `BlockDemoUA` (優先度 12) です。
  ```bash
  curl -i -A "agw-block-demo" http://<ゲートウェイのパブリック IP>/app/home   # → 403
  curl -i http://<ゲートウェイのパブリック IP>/app/home                        # → 200
  ```
  送信元 IP による遮断 (`BlockDemoIp`) もあります。送信元 IP は環境で変わるため、デモでは User-Agent のルールを使います。
- 既知の問題: 本文のない POST は、WAF (マネージド ルール DRS 2.1) に遮断されて 403 になります。本文 (JSON) を付けた POST、GET、PUT は通ります。テストとシミュレーターのパートナーのシナリオは GET で送ります。遮断しているルール ID は未特定です。
- `deploy/e2e.sh` で実機を確かめた結果 (2026-11-30、2026-12-01) は、A〜F ごとに [FAQ の「How to」](https://koudaiii.com/agw-advanced-routing-demo/agw-e2e-faq_ja.html#run) にまとめています。
- このゲートウェイの構成の変更に、Azure CLI 2.93.0 は使えません。同じ値を書き戻すだけの `advanced-routing-map rule update` で、複数プールの設定 (カナリアの重み、優先度のプール、Least Connections) がすべて消えました (#148)。`deploy.sh` を再実行すると戻ります。
- ARM API の確認 (2026-11-20): テンプレートは API バージョン 2026-03-01、2026-05-01、2026-07-01 のどれでも検証に成功します。高度なルールは、単一プール (`backendAddressPool`) と複数プール (`backendAddressPoolsAndSettings` + `poolSelectionAlgorithm`) のどちらも指定できます。`loadDistributionPolicy` だけを指定すると、ARM は `ApplicationGatewayAdvancedRoutingRuleMustReference` で拒否します。Bicep 0.49.2 は `loadDistributionPolicy` を BCP037 で指摘します。
- Microsoft Learn には「パブリック プレビュー中は Header 条件のみサポート」とも書かれています。Path、QueryString、ClientIP、Method の条件の作成に失敗した場合は、そのルールを Header 条件だけにしてください。
- 後片付け: `deploy/cleanup.sh` でリソース グループを削除します (先にグループ名の入力を求めます)。`deploy/cleanup.sh --dry-run` は一覧表示だけ行い、`--yes` は確認を省きます。

## 参考文献

このリポジトリの根拠にした Microsoft Learn の公式ページです。内容が違うときは、ページが正しいものとします (プレビューの機能は変わることがあります)。

- [Azure Application Gateway の高度なルーティング規則 (プレビュー)](https://learn.microsoft.com/azure/application-gateway/advanced-rules): 階層 (マップ、ルール、条件セット、条件)、条件の種類、上限、RE2 の正規表現
- [Azure Application Gateway における高度な負荷分散 (プレビュー)](https://learn.microsoft.com/azure/application-gateway/advanced-load-balancing): 重み付けと優先度ベースのプール選択、Round Robin / Weighted Round Robin / Least Connections、制約 (最大 5 プール、v2 SKU、Basic・Advanced ルールとマップの既定アクション)、重み付けはプールの正常性を見ないこと
- [Azure Application Gateway バックエンド設定の構成](https://learn.microsoft.com/azure/application-gateway/configuration-http-settings): Cookie によるアフィニティ (有効だと Least Connections は使われない) と Dedicated Backend Connection
- [Microsoft.Network/applicationGateways (Bicep / ARM テンプレートのリファレンス)](https://learn.microsoft.com/azure/templates/microsoft.network/applicationgateways): `deploy/main.bicep` で使うプロパティ (`cookieBasedAffinity`、`dedicatedBackendConnection` など)
- [チュートリアル: Azure portal でヘッダーベースのルーティングを構成する](https://learn.microsoft.com/azure/application-gateway/configure-advanced-routing-rule): ポータルで高度なルールを手動で作る手順
- [az network application-gateway advanced-routing-map](https://learn.microsoft.com/cli/azure/network/application-gateway/advanced-routing-map?view=azure-cli-latest): 高度なルーティング マップの一覧と管理
- [az network application-gateway advanced-routing-map rule](https://learn.microsoft.com/cli/azure/network/application-gateway/advanced-routing-map/rule?view=azure-cli-latest): マップのルールの一覧と管理
- [az network application-gateway advanced-routing-set](https://learn.microsoft.com/cli/azure/network/application-gateway/advanced-routing-set?view=azure-cli-latest): 条件セットの表示と管理
- [Azure CLI リリース ノート (2026 年 11 月 3 日、バージョン 2.92.0)](https://learn.microsoft.com/cli/azure/release-notes-azure-cli?view=azure-cli-latest#november-03,-2026): Advanced routing のコマンドが Azure CLI 2.92.0 で追加されたこと
- [Azure Application Gateway のバックエンドの正常性に関する問題のトラブルシューティング](https://learn.microsoft.com/troubleshoot/azure/application-gateway/application-gateway-backend-health-troubleshooting#backend-health-status-unhealthy): 502 の応答と異常なバックエンド
