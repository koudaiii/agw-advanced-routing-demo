# Application Gateway Advanced Routing — 実機デモ キット

[English](README.md) | 日本語

[Azure Application Gateway の高度なルーティング ルール (プレビュー)](https://learn.microsoft.com/ja-jp/azure/application-gateway/advanced-rules) と [高度な負荷分散 (プレビュー)](https://learn.microsoft.com/en-us/azure/application-gateway/advanced-load-balancing) のデモです。Bicep で実際のゲートウェイを作り、ブラウザーで動くシミュレーターで振り分けを予測して、実機の応答と比べます。

発表の内容は、Microsoft Ignite 2026 の Application Gateway の発表まとめを参照してください: [Markdown](docs/agw-ignite-2026-announcements_ja.md) / [Web ページ](https://koudaiii.com/agw-advanced-routing-demo/agw-ignite-2026-announcements_ja.html)。

**シミュレーター** (`agw-routing-simulator.html`。ファイルをブラウザーで開きます): 左で要求を選ぶと、経路図と予測に、どのプールのどのサーバーが応答するかが表示されます。ゲートウェイ URL を入れると実機にも要求を送り、実機の応答を予測と並べて表示します。

![シミュレーター: 左に要求のプリセットと入力欄、中央にクライアントから WAF とルールを経てプールとサーバーに至る経路図、下に予測した応答](docs/images/simulator_ja.png)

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
- **重み付け (Weighted)**: 重みの比率で振り分けます (例: 重み 8 と 2 なら 80% / 20%)。プールが異常でも、設定した割合は変わりません。そのため、正常なサーバーがないプールに送られた要求は失敗します。
- **優先度 (Priority)**: 優先度 1 のプールが最小正常割合を満たす間は、そこに送ります。満たさなければ、優先度 2 のスタンバイに切り替えます。

## このリポジトリの内容

| パス | 内容 |
|---|---|
| `agw-routing-simulator.html` | 単体で動くシミュレーター。ゲートウェイ URL が空ならオフラインで動き、URL を入れると実機に要求を送って予測と比べます。ブラウザーの言語に合わせて日本語か英語で表示します |
| `tests/simulator.test.mjs` | シミュレーターのブラウザー テスト (「テスト」を参照) |
| `docs/agw-advanced-routing-demo-guide_ja.html` | 構築ガイド (日本語)。英語は `docs/agw-advanced-routing-demo-guide.html` |
| `docs/agw-ignite-2026-announcements_ja.md` / `.html` | Microsoft Ignite 2026 の Application Gateway の発表まとめ (日本語)。デモ環境での検証結果を含みます。英語は `docs/agw-ignite-2026-announcements.md` / `.html` |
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
| `.github/workflows/pages.yml` / `.github/pages/build.sh` | 構築ガイドと Ignite 2026 の発表まとめだけを GitHub Pages で公開します。シミュレーターは任意の URL に多数の要求を送れるため公開せず、シミュレーターへのリンクはこのリポジトリ内のファイルを指します。トップ ページ (`index.html`) は英語ガイドのコピーで、日本語のブラウザーでは日本語ガイドを開きます。Settings → Pages → Source を「GitHub Actions」にする必要があります。「Deploy from a branch」にすると、シミュレーターを含むリポジトリ全体が公開されます |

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

ルール `canary-split` が、ポート 8080 のすべての要求を `pool-web` 90% / `pool-canary` 10% に振り分けます (高度なルールの重み付け)。URI では絞りません。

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
- シミュレーターの「テスト要求」は、入力欄の要求 (メソッド、パス、クエリ、ヘッダー。「要求を送信」と同じ) を件数分送り、どのプールのどのサーバーに届いたかを数えます (例: `pool-primary › srv-primary`)。結果は「実機の応答」に表示します。10 秒以内に応答がない要求は、失敗として数えます。

### 機能フラグ (ポート 8100)

クライアントがヘッダーでフラグをオンにします。`X-Feature: new` を付けた要求は `pool-flag-on` (VM 2 の `srv-flag-on`、8089 番) に、それ以外は既定の `pool-flag-off` (VM 1 の `srv-flag-off`、8089 番) に送ります。確認: `curl -H "X-Feature: new" http://<ゲートウェイのパブリック IP>:8100/`。完全一致で書いたヘッダーの値は、大文字と小文字を区別します。`X-Feature: NEW` は `pool-flag-off` に送られます (2026-11-26 に実機で確認)。一方、正規表現の条件は区別しません (「補足」を参照)。

クライアントが選ぶ方式で、ランダムには分けないため、A/B テストではありません。統計的な A/B テストは issue #27 で扱います。

### サーバー選択 (ポート 8110 / 8120 / 8130)

この 3 つのポートでは、1 つのプールの中でゲートウェイがサーバーをどう選ぶか、1 台が詰まったとき (hot spot) に何が起きるかを見せます。各ポートは Basic のルールで、2 台入りのプール 1 つに送ります。

| ポート | ルール / プール | サーバー (`x-backend-srv`) | 見せること |
|---|---|---|---|
| 8110 | `rule-rr` / `pool-rr` | `srv-rr-a` (VM 1 の 8087 番)、`srv-rr-b` (VM 2 の 8087 番)。どちらも速い | Round Robin: 交互に届く |
| 8120 | `rule-rr-slow` / `pool-rr-slow` | `srv-slow` (VM 1 の 8086 番、3 秒待つ)、`srv-fast` (VM 2 の 8086 番) | 遅いサーバーがある Round Robin: 約半分の要求が 3 秒待つ |
| 8130 | `rule-lc` / `pool-lc` | 8120 と同じ 2 台 | Least Connections: 新しい要求は遅いサーバーを避ける |

```bash
AGW_PUBLIC_IP=<IP> ./lb-check.sh rr /app/home 100 6   # 約半分ずつ。所要時間は短い
AGW_PUBLIC_IP=<IP> ./lb-check.sh rr-slow /app/home 100 6   # srv-slow が約半分。所要時間は約 25 秒以上
AGW_PUBLIC_IP=<IP> ./lb-check.sh lc /app/home 100 6   # srv-slow は 10 件以下。所要時間は rr-slow より明らかに短い
```

- `lb-check.sh` は同時に 6 件を保って送り、サーバーごとの件数、割合、平均の時間と、全体の所要時間を表示します。Least Connections と Round Robin の差は、遅いサーバーに前の要求が残っている間にだけ出るため、要求を重ねて送る必要があります。1 件ずつ送る `canary-check.sh` では差が出ません。
- シミュレーターの「テスト要求」も同じ送り方 (同時 6 件) で、全体の所要時間とサーバーごとの平均を表示します。プリセットは「Round Robin (ポート 8110)」「Round Robin 遅いサーバーあり (ポート 8120)」「Least Connections (ポート 8130)」です。
- ポートは 1 つずつ試してください。8120 と 8130 は同じ 2 台を使うため、一方の要求が、もう一方から見える接続数を変えます。
- `srv-slow` は `/healthz` 以外のすべての要求で 3 秒待ちます。プローブのタイムアウト (20 秒) より短いため、遅いサーバーも正常のままです。応答しなくなったサーバーは、どちらのアルゴリズムでもヘルス プローブで外れます。Least Connections が役に立つのは、プローブには合格するが遅いサーバーがあるときです。
- Cookie によるアフィニティが有効だと、Least Connections は使われません。バックエンド設定 `hs-8086` と `hs-8087` では無効にしています。
- アルゴリズムはプールに設定します: `pool-lc` の `serverSelectionAlgorithm: 'LeastConnections'`。このプレビューの項目は、公開 API 仕様にも Bicep の型定義にもありません。ポータルでプールを変更し、前後のゲートウェイを比べて見つけました (`docs/superpowers/specs/2026-11-25-server-selection-demo-design.md`)。
- サーバーは最初の起動時 (cloud-init) に入ります。この変更より前にデプロイした環境は、`./cleanup.sh` の後に `./deploy.sh` で作り直してください。`srv-` への名前変更より前にデプロイした環境も、VM の初期化 (cloud-init) が変わったため同様に作り直してください。

プールの名前は、ポータルに表示されるゲートウェイのバックエンド プールの名前です (`pool-web`)。サーバー (Node.js のプロセス) には別の名前を付け、`srv-` で始めます (`srv-web`)。`x-backend-srv` ヘッダーにはサーバー名が出ます。`pool-primary` / `pool-standby` (8088 番) と `pool-flag-on` / `pool-flag-off` (8089 番) には、それぞれ専用のサーバー (`srv-primary`、`srv-standby`、`srv-flag-on`、`srv-flag-off`) があります。どれかを止めても、ほかのポートには影響しません。

### Cookie アフィニティ (ポート 8140)

ポート 8140 では、Cookie によるアフィニティを見せます。Basic のルール `rule-affinity` は、バックエンドのポート 8084 で動く 2 台 (VM 1 の `srv-aff-a` と VM 2 の `srv-aff-b`) が入った `pool-affinity` に送ります。バックエンド設定 `hs-8084` は `cookieBasedAffinity: 'Enabled'` で、ほかのバックエンド設定はすべてアフィニティを無効にしています。

- Cookie を持たない要求は、Round Robin で 2 台に分かれて届きます。
- 最初の応答で、ゲートウェイがアフィニティの Cookie (`ApplicationGatewayAffinity`) を発行します。それを送り返すクライアントは、毎回同じサーバーに届きます。

```bash
curl -s -o /dev/null -D - http://<IP>:8140/app/home | grep -i x-backend-srv                    # srv-aff-a か srv-aff-b (交互)
curl -s -c jar -b jar -o /dev/null -D - http://<IP>:8140/app/home | grep -i x-backend-srv      # 繰り返すと毎回同じサーバー
```

シミュレーターのプリセット「Cookie アフィニティ (ポート 8140)」でも説明を表示します。ただし、テスト要求はブラウザーから送るため Cookie を送れず、2 台に分かれて届きます。固定されることは、curl か `deploy/e2e.sh` (C3〜C5) で確かめてください。

## テスト

```bash
node --test backend/server.test.js tests/simulator.test.mjs tests/docs.test.mjs tests/pools-conf.test.mjs tests/scripts.test.mjs
```

- `backend/server.test.js`: バックエンドの遅延、正常性の確認、CORS の事前確認。
- `tests/simulator.test.mjs`: headless Chrome でシミュレーターを動かします。「要求を送信」や「テスト要求を送る」を押したときに、予測が入力欄 (ヘッダー、メソッド、パス、クエリ、クライアント IP) に従うこと、テスト要求が入力欄の要求を送ること (ローカルの代役ゲートウェイで確認)、ポート 8080、8090、8110〜8140 では要求で振り分けないと表示すること、ポート 8140 で Cookie アフィニティを説明すること、ルールの編集で 100 件の上限をマップごとに数え、`(?i)` などの RE2 のフラグを受け付けること (先読みは受け付けない)、経路図のリスナーが要求のポートに従うこと (WAF に遮断された場合も)、保存した設定がそのまま読み込まれることを確かめます。Chrome が見つからないときはスキップします。場所は `CHROME_PATH` で指定できます。
- `tests/pools-conf.test.mjs`: バックエンドのサーバーの一覧 (`backend/pools.conf`、`backend/pools-canary.conf`) が 1 行 5 項目でポートが重複しないこと、`srv-aff-a` と `srv-aff-b` が 8084 番であること、`deploy/main.bicep` で Cookie アフィニティが有効なのは `hs-8084` だけであることを確かめます。
- `tests/docs.test.mjs`: ドキュメントの各ページで、h1〜h4 の見出しが自分へのリンクを持つこと、id が重複しないこと、英語版と日本語版が同じアンカーを使うことを確かめます。
- GitHub Actions (`.github/workflows/test.yml`) が、pull request ごとと `main` への push ごとに同じコマンドを実行します。

## 補足

- WAF はルーティングより前に評価されます。User-Agent に `agw-block-demo` を含む要求は、どのクライアントからでも 403 になります。ルールはテンプレートの `BlockDemoUA` (優先度 12) です。
  ```bash
  curl -i -A "agw-block-demo" http://<ゲートウェイのパブリック IP>/app/home   # → 403
  curl -i http://<ゲートウェイのパブリック IP>/app/home                        # → 200
  ```
  送信元 IP による遮断 (`BlockDemoIp`) もあります。送信元 IP は環境で変わるため、デモでは User-Agent のルールを使います。
- 既知の問題: 本文のない POST は、WAF (マネージド ルール DRS 2.1) に遮断されて 403 になります。本文 (JSON) を付けた POST、GET、PUT は通ります。テストとシミュレーターのパートナーのシナリオは GET で送ります。遮断しているルール ID は未特定です。
- `deploy/e2e.sh` での確認 (2026-11-30、36 件すべて PASS):
  - 正規表現の条件 (`propertyValueMatcher`) は、大文字と小文字を区別しません。テンプレートで省略すると、ゲートウェイが `ignoreCase: true` と `negate: false` を補います。`/APP/home`、`X-Tenant-Id: CUSTOMER-1`、`IPHONE` を含む User-Agent も一致します。値のリスト (`propertyValues`) は区別します (`Fabrikam`、`X-Feature: NEW`、`campaign=SUMMER`、`Campaign=summer` は一致しません)。シミュレーターも同じように照合します (#149)。`ignoreCase: false` を指定すると、正規表現の条件も大文字と小文字を区別します。`negate: true` を指定すると、パターンに一致しないときに条件が成り立ち、ヘッダーやクエリの名前が無い要求も一致します。`negate` は `ignoreCase` を適用した結果を反転します (2026-12-01 に `e2e.sh` の G で確認、#152。シミュレーターも同じように照合します)。
  - ヘッダー: 同じヘッダーが複数あるときは、どれか 1 つが一致すれば一致します (順番は関係ありません)。カンマでまとめた値 (`other, fabrikam`) は一致しません。値の前後の空白は取り除かれます。
  - パス: `/app/../api/orders` は WAF に遮断されます (403)。`/api/./orders` は正規化されてから照合され、一致します。
  - クエリ文字列: 同じ名前が複数あるときは、どれかの値が一致すれば一致します。エンコードされた値 (`sum%6Der`) は、デコードしてから照合されます。リダイレクトは、送られたクエリ文字列をそのまま引き継ぎます。
  - WAF の User-Agent のルールは、7 つのリスナーすべてで 403 を返します (後から足した 8140 番も `e2e.sh` で確かめます)。
  - カナリアの割合の変更 (70:30 → 50:50 → 0:100 → 90:10、`CANARY_STEPS`) では、要求は 1 件も落ちませんでした。VM 1 から監視し、8080 番と 80 番にそれぞれ 2,240 件を送って失敗は 0 件でした。更新は 1 回 24〜56 秒で、比率は更新が終わる前に切り替わりました。セクション D は、Azure 内か、信頼できるネットワークから実行してください。ある家庭のネットワークからは、構成を何も変えなくても、どのポートでも接続の約 1 割がタイムアウトしました。同じ Mac をスマートフォンのテザリングにつないだ場合と、Azure 内の VM 1 から送った場合は、どちらもポートごとに 400 件中 0 件でした。接続はその家庭のネットワークの経路 (ルーターか ISP) で落ちていて、ゲートウェイが原因ではありません。テザリングにつないだ同じ Mac からは、D を含めて 44 件すべてが PASS しました。
  - 重みの変更では、処理中の要求は切られません。返している途中の応答は最後まで返り、`Connection: close` が付きます。待機中の keep-alive の接続は予告なく閉じられるので、送り直さないクライアントでは、次の要求が 1 件エラーになります (セクション E、`INFLIGHT=1`、2026-11-30 に 3 回確認)。15 秒かかる応答 (`SLOW_DELAY_MS=15000`) も、最後まで返りました。詳しくは [FAQ](https://koudaiii.com/agw-advanced-routing-demo/agw-e2e-faq_ja.html#inflight) を参照してください。
  - このゲートウェイの構成の変更に、Azure CLI 2.93.0 は使えません。同じ値を書き戻すだけの `advanced-routing-map rule update` (優先度を同じ値で更新) で、複数プールの設定 (カナリアの重み、優先度のプール、Least Connections) がすべて消えました。`deploy.sh` を再実行するまで、8080 番の要求はすべて `srv-canary` に送られました (#148)。`e2e.sh` は、代わりに `az rest` で API 2026-03-01 を使います。
- Cookie アフィニティの確認 (2026-12-01、テザリング経由。`e2e.sh` A〜C: 39 件 PASS、`POOL_AFFINITY=1` 付き: 44 件 PASS):
  - ポート 8140: Cookie なしの 100 件は `srv-aff-a` に 51 件、`srv-aff-b` に 49 件届き、Cookie 用ファイルを使った 100 件はすべて 1 台に届きました。ゲートウェイが発行する Cookie は `ApplicationGatewayAffinity=<32 桁の 16 進数>; Path=/` だけです (HTTP では `Secure` なし)。発行された値を送り返すと、別のゲートウェイ インスタンスを通っても同じサーバーに届き、`Set-Cookie` は付きません。ゲートウェイが発行していない値は Cookie なしと同じに扱われ、新しい Cookie が発行されます。Cookie は、そのままバックエンドにも渡されます。
  - 重み付けのプール選択 (セクション F): `hs-pool-web` でアフィニティを有効にすると、クライアントは `ApplicationGatewayPoolAffinity` も受け取ります。10:90 に変えた後も、そのクライアントは `srv-web` のまま (100 件中 100 件) で、Cookie なしの要求は 90% が `srv-canary` に届きました。0:100 に変えると、`srv-canary` に移りました (100 件中 100 件)。Learn の高度な負荷分散のページのとおり、重み 0 でプール用の Cookie は無効になります。最初の版の F は 0:100 で固定されたままだと期待して FAIL になり、その後に手順を改めました。
  - ブラウザーのページからは、この Cookie を送ることも読むこともできません (スクリプトから `Cookie` は設定できず、`Set-Cookie` は渡されず、ローカル ファイルからの要求はクロスサイトになる)。そのため、シミュレーターから 8140 番に送った要求は、常に 2 台に分かれます。シミュレーターは、確かめるための curl のコマンドを表示します。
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
