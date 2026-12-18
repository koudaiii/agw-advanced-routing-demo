(() => {
  "use strict";
  const lang = document.documentElement.lang === "ja" ? "ja" : "en";
  const t = (en, ja) => lang === "ja" ? ja : en;
  const suffix = lang === "ja" ? "_ja" : "";
  const query = new URLSearchParams(location.search).get("lang");
  const wanted = query === "ja" || query === "en" ? query : ((navigator.language || "en").startsWith("ja") ? "ja" : "en");
  if (wanted !== lang) {
    location.replace(`agw-ignite-2026-slides${wanted === "ja" ? "_ja" : ""}.html?lang=${wanted}${location.hash}`);
    return;
  }

  const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const guide = (anchor) => `agw-advanced-routing-demo-guide${suffix}.html?lang=${lang}#${anchor}`;
  const faq = (anchor) => `agw-e2e-faq${suffix}.html?lang=${lang}#${anchor}`;
  const news = (anchor) => `agw-ignite-2026-announcements${suffix}.html?lang=${lang}#${anchor}`;
  const card = (number, title, body) => `<div class="card"><span class="number">${number}</span><strong>${title}</strong><p>${body}</p></div>`;
  const reveal = (html) => `<div data-reveal>${html}</div>`;
  const table = (heads, rows) => `<div class="table-wrap"><table><thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const diagram = (label, body, height = 290) => `<figure class="diagram"><svg viewBox="0 0 1160 ${height}" role="img" aria-label="${escape(label)}">${body}</svg></figure>`;
  const edge = (d, muted = false) => `<path class="edge${muted ? " muted" : ""}" d="${d}"/>`;
  const node = (x, y, w, lines, sub = "", color = "blue", h = 100) => {
    const labels = Array.isArray(lines) ? lines : [lines];
    return `<g><rect class="${color}" x="${x}" y="${y}" width="${w}" height="${h}" rx="7"/>
      <path class="node-top" d="M${x} ${y + 8}l12 -16h${w - 4}l-8 16Z"/>
      <path class="${color}" d="M${x + w} ${y + 8}l8 -16v${h}l-8 8Z"/>
      <path class="node-side" d="M${x + w} ${y + 8}l8 -16v${h}l-8 8Z"/>
      <text class="node-title" x="${x + w / 2}" y="${y + h / 2 - (labels.length - 1) * 13 + 7}">${labels.map((line, i) => `<tspan x="${x + w / 2}" dy="${i ? 26 : 0}">${escape(line)}</tspan>`).join("")}</text>
      ${sub ? `<text class="small" x="${x + w / 2}" y="${y + h + 30}">${escape(sub)}</text>` : ""}</g>`;
  };
  const pipeline = () => diagram(t("Six stages: listener, WAF, routing rule, advanced routing map, pool selection, server selection.", "6 段階：リスナー、WAF、ルーティングルール、マップ、プール選択、サーバー選択。"),
    `<g data-reveal>${node(20, 70, 145, t("Listener", "リスナー"), "01 / Basic", "slate")}${edge("M175 120H207")}${node(210, 70, 145, "WAF", "02 / GW・listener", "red")}</g>
    <g data-reveal>${edge("M365 120H397")}${node(400, 70, 145, t(["Routing", "rule"], ["ルーティング", "ルール"]), "03 / Basic・Advanced")}${edge("M555 120H587")}${node(590, 70, 145, ["Advanced", "routing map"], "04 / first match")}</g>
    <g data-reveal>${edge("M745 120H777")}${node(780, 70, 145, t(["Pool", "selection"], ["プール", "選択"]), "05 / weight・priority", "purple")}${edge("M935 120H967")}${node(970, 70, 165, t(["Server", "selection"], ["サーバー", "選択"]), "06 / RR・LC", "purple")}</g>`);
  const branches = () => diagram(t("A rule first selects a pool, then a server in that pool.", "ルールは最初にプールを選び、そのプールの中のサーバーを選ぶ。"),
    `${node(20, 100, 190, t(["Routing", "rule"], ["ルーティング", "ルール"]), "Basic / Advanced", "slate")}
    <g data-reveal>${edge("M220 150H320V65H395")}${edge("M320 150V245H395")}${node(400, 20, 235, t("Pool A", "プール A"), t("Weight / priority", "重み / 優先度"), "blue", 90)}${node(400, 200, 235, t("Pool B", "プール B"), "", "purple", 90)}</g>
    <g data-reveal>${edge("M645 65H745")}${edge("M645 245H745")}${node(750, 30, 110, "A1", "", "blue", 70)}${node(895, 30, 110, "A2", "", "blue", 70)}${node(1040, 30, 110, "A3", "", "blue", 70)}${node(750, 210, 110, "B1", "", "purple", 70)}${node(895, 210, 110, "B2", "", "purple", 70)}${node(1040, 210, 110, "B3", "", "purple", 70)}<text class="small" x="940" y="160">Round Robin / Weighted RR / Least Connections</text></g>`, 330);
  const weightedDiagram = () => diagram(t("Even an unhealthy canary pool keeps its configured share. A zero weight stops sending to that pool.", "異常なカナリアにも設定した重みの割合で送る。重み 0 にすると、そのプールには送らない。"),
    `${node(25, 110, 220, "canary-split", "90 : 10", "slate")}
    ${edge("M255 160H390V65H550")}${edge("M390 160V255H550")}
    ${node(555, 20, 260, "pool-web", t("Healthy", "正常"), "blue", 90)}
    ${node(555, 210, 260, "pool-canary", t("No healthy servers", "正常なサーバーなし"), "red", 90)}
    <text class="positive" x="995" y="80">90%</text>
    <g data-reveal><text class="warning" x="995" y="245">10% → ${t("failure", "失敗")}</text><text class="small" x="995" y="280">${t("No automatic failover", "自動で逃がさない")}</text></g>`, 340);
  const rule = (priority, name, condition, target, selected = false) => `<div class="rule${selected ? " selected" : ""}"><b>${priority}</b><span>${name}<br><small>${condition}</small></span><code>${target}</code></div>`;
  const bars = (label, a, b, result) => `<div class="bar-row"><span>${label}</span><div class="bar-track"><span style="width:${a}%">${a}%</span><span style="width:${b}%">${b}%</span></div><strong>${result}</strong></div>`;
  const slides = [
    {
      id: "overview", category: "intro", label: t("A field guide / Microsoft Ignite 2026", "Microsoft Ignite 2026 / 実機で学ぶ"),
      title: t("From announcements to real requests.", "発表から、実機の振る舞いへ。"),
      lead: t("Azure Application Gateway · Advanced routing & load balancing", "Azure Application Gateway · 高度なルーティングと負荷分散"),
      body: `<div class="cards">
        ${card("01 / LANDSCAPE", t("What changed?", "何が変わったか"), t("Five announcements. Four areas of responsibility.", "5 つの発表を、4 つの領域で整理する。"))}
        ${card("02 / MECHANICS", t("Where is it decided?", "どこで決まるか"), t("Follow a request from listener to pool to server.", "リスナーからプール、サーバーまでを追う。"))}
        ${card("03 / REALITY", t("What can surprise you?", "どこではまるか"), t("Routing, cookies and updates, checked on a real gateway.", "ルール・Cookie・更新を、実機の結果で確かめる。"))}
      </div>`,
      takeaway: t("Move traffic decisions from application code to the gateway. Verify the details before designing.", "振り分けのロジックを、アプリからゲートウェイへ。設計の前に、実機で確かめる。"),
      source: [faq("checks"), t("Evidence: repository guide and FAQ · checks dated 2026-11-26 to 2026-12-01", "根拠：リポジトリの構築ガイド・FAQ · 確認日 2026-11-26〜2026-12-01")],
    },
    {
      id: "announcements", label: t("Landscape / 5 announcements", "全体像 / 5 つの発表"),
      title: t("Five announcements. Not one feature bundle.", "5 つの発表。すべてを一緒に使うわけではない。"),
      lead: t("All five were announced as public previews on 2026-11-17. This is the repository's recorded snapshot, not a live availability check.", "5 件とも 2026-11-17 公開時はパブリック プレビュー。ここでは既存資料の記録を示し、現在の提供状況は再照会していません。"),
      body: `<div class="cards five">
        ${card("#1 / SCALE", t("Accelerated tier", "Accelerated デプロイ層"), t("Up to 50% faster provisioning; up to 70% faster autoscale.", "プロビジョニング最大 50%、オートスケール最大 70% 短縮。"))}
        ${card("#2 / TRAFFIC", t("Advanced routing", "高度なルーティング"), "Header / QueryString / ClientIP / Method / Path")}
        ${card("#3 / TRAFFIC", t("Advanced balancing", "高度な負荷分散"), t("Choose a pool. Then choose a server.", "プール間は重み・優先度。プール内は RR・最小接続。"))}
        ${card("#4 / IDENTITY", t("User auth + JWT", "ユーザー認証 + JWT"), t("Centralized OIDC sign-in and token validation policies.", "OIDC サインインと JWT 検証を集中管理。"))}
        ${card("#5 / DATA", "Confidential Compute", t("Run the data plane in a trusted execution environment.", "TEE でデータプレーンを動かし、処理中データを保護。"))}
      </div>`,
      takeaway: t("Preview constraint: the Accelerated tier cannot be combined with the other previews or the WAF tier in this snapshot.", "記録時点の制約：Accelerated 層は、ほかのプレビュー機能や WAF 層と併用できない。"),
      source: [news("s8"), t("Announcement summary / combination constraints · snapshot 2026-11-26", "発表まとめ / 組み合わせの制約 · 2026-11-26 時点")],
    },
    {
      id: "request-flow", label: t("Mechanics 01 / Request flow", "仕組み 01 / リクエストの流れ"),
      title: t("A request passes through six stages.", "リクエストは、6 つの段階を順に通る。"),
      lead: t("Separate the gateway boundary, the routing decision, and the two balancing decisions.", "入り口の制御、ルールの照合、プールの選択、サーバーの選択を分けて考えます。"),
      body: pipeline(),
      takeaway: t("A routing condition does not choose a server directly: it determines an action, then balancing takes over.", "条件で直接サーバーを選ぶのではない。ルールの宛先を決め、その後で負荷分散する。"),
      source: [news("s2"), t("Announcement summary / request-processing stages", "発表まとめ / 各機能が関わる処理の段階")],
    },
    {
      id: "routing", label: t("Mechanics 02 / Advanced routing", "仕組み 02 / 高度なルーティング"),
      title: t("Match the request, not just its URL path.", "パスだけでなく、リクエストの属性で分ける。"),
      body: `<div class="cards">
        ${card("HEADER + PATH", t("Tenant routing", "テナント別に分離"), '<code>X-Tenant-Id: customer-7</code><br><code>/app/home</code> → <code>pool-tenant</code>')}
        ${card("HEADER", t("Feature flag", "機能フラグ"), '<code>X-Feature: new</code><br>:8100 → <code>pool-flag-on</code>')}
        ${card("QUERY / IP / METHOD", t("More than headers", "ヘッダー以外も条件に"), t("Campaign redirects, CIDR restrictions, read/write separation.", "キャンペーンのリダイレクト、CIDR、読み書きの分離。"))}
      </div>
      ${reveal(`<div class="takeaway">${t("Inside one condition set: AND between conditions, OR between the values of one condition.", "1 つの条件セット内：条件どうしは AND、1 つの条件の値は OR。")}</div>`)}`,
      takeaway: t("Smaller priority numbers are checked first. If nothing matches, use the default action.", "優先度の小さい順に照合し、どれにも一致しなければ既定の宛先へ。"),
      source: [news("s4"), t("Announcement summary / conditions and limits", "発表まとめ / 条件の種類と制約")],
    },
    {
      id: "pool-selection", label: t("Mechanics 03 / Two decisions", "仕組み 03 / 2 段階の負荷分散"),
      title: t("Choose a pool. Then choose a server.", "まずプールを選び、次にサーバーを選ぶ。"),
      lead: t("Pool selection and server selection are independent. Up to five pools per rule or default action.", "プール間の選択とプール内の選択は独立。1 つのルール・既定アクションにつき最大 5 プールです。"),
      body: branches(),
      takeaway: t("Pool: weight or priority. Server: Round Robin, Weighted Round Robin or Least Connections.", "プール間は重み、または優先度。プール内は RR・重み付き RR・最小接続。"),
      source: [news("s5"), t("Announcement summary / advanced load balancing", "発表まとめ / 高度な負荷分散")],
    },
    {
      id: "first-match", category: "pitfall", label: t("Pitfall 01 / Rule priority", "はまりどころ 01 / ルールの優先度"),
      title: t("The first matching rule wins.", "最初に一致したルールが勝つ。"),
      lead: t("A tenant request can also look like mobile traffic. The rules are not merged.", "テナントのリクエストに iPhone の User-Agent が付いていても、ルールは合成されません。"),
      body: `<div class="split"><pre class="code-block"><code>GET /app/home
X-Tenant-Id: customer-7
User-Agent: …iPhone…</code></pre><div class="rules">
        ${rule(10, "partner", "X-Partner-Id", "pool-partner")}
        ${rule(20, "tenant", "X-Tenant-Id AND Path", "pool-tenant", true)}
        ${rule(60, "mobile", "User-Agent: iPhone", "pool-mobile")}
      </div></div>${reveal(`<p class="good">${t("Priority 20 matches first → pool-tenant → srv-tenant. Priority 60 is not used.", "優先度 20 が先に一致 → pool-tenant → srv-tenant。60 のルールは使われません。")}</p>`)}`,
      takeaway: t("The most specific-looking rule does not automatically win. Design priorities deliberately.", "「より具体的な条件」が自動で勝つわけではない。優先度を設計する。"),
      source: [faq("checks-a"), t("FAQ / A: overlapping rules · verified 2026-11-30", "FAQ / A：ルールの重なり · 2026-11-30 確認")],
    },
    {
      id: "matching", category: "pitfall", label: t("Pitfall 02 / Matching semantics", "はまりどころ 02 / 条件の照合"),
      title: t("Exact match and regex do not behave alike.", "完全一致と正規表現は、同じではない。"),
      body: table(
        [t("Condition", "条件"), t("Observed behavior", "確認した挙動"), t("Implication", "気を付ける点")],
        [
          [t("Exact header value", "ヘッダー値の完全一致"), '<code>new ≠ NEW</code>', t("Case-sensitive values", "値の大文字・小文字を区別")],
          [t("Regex defaults", "正規表現の既定値"), '<code>ignoreCase: true</code>', t("Set false if case matters", "区別したければ false を明示")],
          ['<code>negate: true</code>', t("Inverts the match; a missing header also matches", "結果を反転。ヘッダーが無くても成立"), t("Not a header-presence check", "「ヘッダーが存在する」の判定ではない")],
          [t("Encoded path", "エンコード済みのパス"), '<code>/api%2Forders → /api/orders</code>', t("Match after decoding", "デコード後に照合")],
        ]),
      takeaway: t("Regex uses RE2-compatible syntax: no lookahead or backreferences. Test the gateway, not just browser JavaScript.", "正規表現は RE2 互換。先読み・後方参照は使えない。ブラウザーだけでなく実機で確かめる。"),
      source: [faq("checks-a"), t("FAQ / A and F · verified 2026-11-30 / 2026-12-01", "FAQ / A・F · 2026-11-30 / 2026-12-01 確認")],
    },
    {
      id: "waf-boundary", category: "pitfall", label: t("Pitfall 03 / Configuration boundaries", "はまりどころ 03 / 設定の境界"),
      title: t("WAF and listener settings live outside the map.", "WAF とリスナーは、マップの外側にある。"),
      body: `<div class="cards two">
        ${card("OUTSIDE THE MAP", t("Listener → WAF", "リスナー → WAF"), t("Advanced rules require a Basic listener. WAF is evaluated before routing; attach its policy to the gateway or listener.", "Advanced ルールは Basic リスナーで使用。WAF はルーティング前に評価し、GW / リスナー単位でポリシーを設定。"))}
        ${card("INSIDE THE ROUTE", t("Map → pool → server", "マップ → プール → サーバー"), t("Matching a different rule does not bypass WAF or attach a per-rule WAF policy.", "別のルールに一致しても WAF を迂回しない。ルールごとの WAF ポリシーでもない。"))}
      </div>${reveal(`<pre class="code-block"><code>curl -A agw-block-demo http://&lt;gateway&gt;/
→ 403 / BlockDemoUA</code></pre>`)}`,
      takeaway: t("A WAF-blocked request never reaches a routing destination.", "WAF で止まったリクエストは、ルーティング先に届かない。"),
      source: [faq("checks"), t("FAQ / WAF on every listener · verified 2026-11-30", "FAQ / 全リスナーの WAF · 2026-11-30 確認")],
    },
    {
      id: "weighted-health", category: "pitfall", label: t("Pitfall 04 / Weight is not failover", "はまりどころ 04 / 重みと正常性"),
      title: t("Pool weights do not track pool health.", "重み付けは、プールの正常性を見ない。"),
      body: weightedDiagram(),
      takeaway: t("A zero weight sends no traffic to that pool. For health-based switching, use priority selection.", "重み 0 のプールには送らない。正常性で切り替えたいなら、優先度を使う。"),
      source: [guide("notes"), t("Build guide / limits; pool weighting versus priority", "構築ガイド / 制約・注意事項：重み付けと優先度")],
    },
    {
      id: "priority", category: "pitfall", label: t("Pitfall 05 / Health threshold", "はまりどころ 05 / 正常率のしきい値"),
      title: t("Fail over before every primary server fails.", "全滅する前でも、スタンバイに切り替わる。"),
      lead: t("Illustration: minimum healthy percentage 60%; five servers in the primary pool.", "説明例：最小正常割合 60%、プライマリのサーバーは 5 台。"),
      body: table(
        [t("Primary health", "プライマリの正常率"), t("Threshold", "60% を満たすか"), t("Selected pool", "選ばれるプール")],
        [
          [`<span class="good">4 / 5 = 80%</span>`, t("Yes", "満たす"), "pool-primary / priority 1"],
          [`<span class="warn">2 / 5 = 40%</span>`, t("No", "満たさない"), "pool-standby / priority 2"],
        ]) + reveal(`<p class="muted">${t("If no pool meets the threshold, send to the highest-priority pool. New requests return when the primary qualifies again.", "どのプールも基準を満たさなければ最上位のプールへ。プライマリが基準に戻ると、新しいリクエストも戻ります。")}</p>`),
      takeaway: t("The demo observed a 2–3 minute failover after stopping the primary. Do not promise instant detection.", "デモでの停止後の切替は約 2〜3 分。障害の検出が即時だとは約束しない。"),
      source: [guide("agw-3"), t("Build guide / priority failover · demo observation 2026-11-26; five-server example in announcement summary", "構築ガイド / 優先度フェイルオーバー · 2026-11-26 の記録。5 台の例は発表まとめより")],
    },
    {
      id: "least-connections", label: t("Mechanics / Concurrent requests", "仕組み / 同時に送って比較する"),
      title: t("Least Connections needs overlapping work.", "最小接続の差は、処理が重なると見える。"),
      lead: t("Recorded demo: 100 requests, concurrency 6; one fast server and one server delayed by 3 seconds.", "デモの記録：100 件、同時 6 件。速いサーバー 1 台と、3 秒遅れるサーバー 1 台。"),
      body: `<div class="cards two">
        ${card("ROUND ROBIN / :8120", t("Roughly half go to the slow server", "およそ半分が、遅いサーバーへ"), t("Rotate between servers regardless of their outstanding work.", "進行中の処理にかかわらず、サーバーを順番に選ぶ。"))}
        ${card("LEAST CONNECTIONS / :8130", t("At most 10 reached the slow server", "遅いサーバーへの到達は 10 件以下"), t("In this run, new work favored the server with fewer connections. Not a fixed ratio or latency guarantee.", "この実測では接続数の少ない側に寄った。固定の比率や応答時間の保証ではない。"))}
      </div>${reveal(`<pre class="code-block"><code>./lb-check.sh rr-slow / 100
./lb-check.sh lc / 100</code></pre>`)}`,
      takeaway: t("Serial requests can hide the difference. Cookie affinity also disables Least Connections.", "1 件ずつ送ると差が見えにくい。Cookie アフィニティが有効な場合も最小接続は使われない。"),
      source: [guide("agw-5"), t("Build guide / server selection · recorded demo 2026-11-26", "構築ガイド / サーバー選択 · 2026-11-26 のデモ記録")],
    },
    {
      id: "cookie-affinity", category: "pitfall", label: t("Pitfall 06 / Two cookies", "はまりどころ 06 / 2 つの Cookie"),
      title: t("Changing weights does not move pinned sessions.", "重みを変えても、Cookie を持つクライアントは動かない。"),
      lead: '<code>ApplicationGatewayPoolAffinity</code> → pool · <code>ApplicationGatewayAffinity</code> → server',
      body: `<div class="split affinity-layout"><div>
        <div class="legend"><span>pool-web</span><span>pool-canary</span></div>
        ${bars(t("Initial weights", "最初の重み"), 90, 10, "90:10")}
        ${bars(t("Changed weights", "変更後の重み"), 10, 90, "10:90")}
      </div>
      <div class="cards two">
        ${card("2026-12-01 / 100 REQUESTS", t("With the existing web cookie", "既存の web の Cookie あり"), t("100 / 100 still reached srv-web at 10:90.", "10:90 でも 100 / 100 件が srv-web のまま。"))}
        ${card("2026-12-01 / 100 REQUESTS", t("Without cookies", "Cookie なし"), t("90 reached srv-canary; 10 reached srv-web.", "srv-canary に 90 件、srv-web に 10 件。"))}
      </div></div>
      ${reveal(`<p class="warn">${t("Exception: 0:100 invalidates the web pool cookie. The pinned client moved to srv-canary for 100 / 100 requests.", "例外：0:100 では web プールの Cookie が無効になり、固定されていたクライアントも 100 / 100 件が srv-canary へ。")}</p>`)}`,
      takeaway: t("Weights control new sessions. A zero pool weight is the important exception for existing sessions.", "重みは新しいセッションに効く。既存セッションでは「重み 0」が重要な例外。"),
      source: [faq("checks-e"), t("FAQ / E: weighting and affinity · verified 2026-12-01", "FAQ / E：重み付けと Cookie アフィニティ · 2026-12-01 確認")],
    },
    {
      id: "weight-updates", category: "pitfall", label: t("Pitfall / Connections during updates", "はまりどころ / 更新中の接続"),
      title: t("No failed new requests ≠ no closed connections.", "新しいリクエストが落ちない ≠ 接続が切れない。"),
      body: `<div class="cards">
        ${card("NEW REQUESTS", t("0 failures observed", "新規リクエストの失敗 0 件"), t("2,240 requests each to ports 8080 and 80 during weight updates.", "重みの更新中、8080 番と 80 番にそれぞれ 2,240 件。"))}
        ${card("IN FLIGHT", t("Responses completed", "処理中の応答は完了"), t("Even 15-second responses completed with 200, then Connection: close.", "15 秒の応答も最後まで 200。その後 Connection: close。"))}
        ${card("IDLE KEEP-ALIVE", t("Idle connections closed", "待機中の接続は閉じる"), t("A client that reused a closed connection without retrying saw the next request fail.", "閉じた接続を再利用し、再送しないクライアントでは次の 1 件が失敗。"))}
      </div>${reveal(`<p class="muted">${t("Observed with Python http.client. Requests exceeding the demo's 20-second request timeout were outside the check.", "Python http.client で確認。デモのリクエストタイムアウト 20 秒を超える処理は対象外です。")}</p>`)}`,
      takeaway: t("Separate in-flight work from idle connections; verify client reconnection and retry behavior.", "処理中と待機中を分けて考える。クライアントの再接続・再送も確かめる。"),
      source: [faq("inflight"), t("FAQ / D: requests and connections during updates · verified 2026-11-30", "FAQ / D：更新中のリクエストと接続 · 2026-11-30 確認")],
    },
    {
      id: "cli-updates", category: "pitfall", label: t("Pitfall 07 / Configuration updates", "はまりどころ 07 / 設定の更新"),
      title: t("An update can drop fields the CLI does not know.", "CLI が知らない設定は、更新で消えることがある。"),
      lead: t("Observed with Azure CLI 2.93.0 on 2026-11-30: updating one rule dropped multi-pool settings and Least Connections across the gateway.", "2026-11-30、Azure CLI 2.93.0 で確認。1 ルールの更新で、GW 全体の複数プール設定と Least Connections が消えました。"),
      body: `<div class="steps">
        ${card("01 / GET", t("Read the entire gateway", "GW 全体を取得"), '<code>az rest</code><br><code>api-version=2026-03-01</code>')}
        ${card("02 / EDIT", t("Preserve other fields", "ほかの設定を保持"), t("Change only the intended weights. Remove single-pool forms from multi-pool rules.", "対象の重みだけ編集。複数プールのルールから単一プール形式を除く。"))}
        ${card("03 / PUT", t("Guard with the ETag", "ETag で競合を防ぐ"), t("Use If-Match. A concurrent change is rejected with 412.", "If-Match を指定。別の更新と競合したら 412 で拒否。"))}
        ${card("04 / WAIT", t("Wait for completion", "完了まで待つ"), t("Wait for Succeeded, then read back the configuration.", "Succeeded を待ち、構成を読み戻す。"))}
      </div>`,
      takeaway: t("This is a dated CLI observation, not a claim about every version. The demo uses Bicep or the full-resource REST path.", "すべての CLI 版への断定ではなく、確認日付きの記録。デモは Bicep または GW 全体の REST 更新を使う。"),
      source: [faq("restore"), t("FAQ / D: safe update and restore procedure · verified 2026-11-30", "FAQ / D：更新・復元の手順 · 2026-11-30 確認")],
    },
    {
      id: "demo", label: t("Try it / From a diagram to evidence", "実践 / 図から、実機の結果へ"),
      title: t("Predict. Send. Compare.", "予測する。送る。比べる。"),
      body: `<div class="cards">
        ${card("01 / BUILD", t("Create the environment", "環境を作る"), t("Bicep, WAF_v2, two backend VMs, eight listeners.", "Bicep、WAF_v2、バックエンド VM 2 台、リスナー 8 つ。") + `<a class="resource-link" href="${guide("prereq")}">${t("Open the build guide →", "構築ガイドを開く →")}</a>`)}
        ${card("02 / PREDICT", t("Trace a request", "経路を予測する"), t("The simulator runs offline. A gateway URL enables live requests from your browser.", "シミュレーターはオフラインでも動作。GW の URL を入れるとブラウザーから実機へ送信。") + `<a class="resource-link" href="${document.getElementById("deck").dataset.simulator}?lang=${lang}">${t("Open the simulator →", "シミュレーターを開く →")}</a>`)}
        ${card("03 / VERIFY", t("Read the evidence", "実際の挙動を読む"), '<code>test.sh / e2e.sh</code><br>PASS / FAIL / OBSERVE' + `<a class="resource-link" href="${faq("run")}">${t("Open the check FAQ →", "実機確認の FAQ を開く →")}</a>`)}
      </div>`,
      takeaway: t("Azure operations cost money. Read each check's prerequisites: optional update tests change and restore gateway settings.", "Azure 操作は有料。確認項目ごとの前提を読み、設定を変更・復元するオプションも把握して実行する。"),
      source: [faq("run"), t("FAQ / running the checks; the slides themselves make no Azure requests", "FAQ / 実行方法。このスライド自体は Azure にリクエストしません")],
    },
    {
      id: "takeaways", category: "summary", label: t("Takeaways / Before you design", "まとめ / 設計する前に"),
      title: t("Design from observed behavior.", "設計の前に、実機で確かめる。"),
      body: `<div class="cards">
        ${card("01 / ORDER", t("Know the decision order", "判断の順序を知る"), t("WAF first. First matching rule. Pool, then server.", "WAF が先。最初の一致で決まる。プールの次にサーバー。"))}
        ${card("02 / STATE", t("Account for state", "状態を織り込む"), t("Health, concurrent work, cookies and idle connections change what you see.", "正常性、同時処理、Cookie、待機中の接続で結果は変わる。"))}
        ${card("03 / EVIDENCE", t("Keep dates and conditions", "条件と確認日を残す"), t("Measured ratios are not guarantees. A version-specific update bug is not a permanent product rule.", "実測の割合は保証ではない。特定版の更新バグを永続的な仕様にしない。"))}
      </div>
      <p class="muted">${t("Source code, Bicep and reproducible checks", "ソースコード・Bicep・再現用の確認スクリプト")}<br><a href="https://github.com/koudaiii/agw-advanced-routing-demo">github.com/koudaiii/agw-advanced-routing-demo</a></p>`,
      takeaway: t("Move routing logic to the gateway — without moving assumptions into production.", "振り分けのロジックはゲートウェイへ。思い込みは、本番へ持ち込まない。"),
      source: [faq("checks"), t("Repository evidence / detailed checks and qualifications", "リポジトリの検証記録 / 詳細な条件と確認結果")],
    },
  ];

  const deck = document.getElementById("deck");
  deck.innerHTML = slides.map((slide, i) => `<section class="slide" id="${slide.id}" data-category="${slide.category || "mechanics"}" aria-labelledby="${slide.id}-title" hidden>
    <header><p class="eyebrow">${slide.label}</p><${i ? "h2" : "h1"} id="${slide.id}-title">${slide.title}</${i ? "h2" : "h1"}>${slide.lead ? `<p class="lead">${slide.lead}</p>` : ""}</header>
    <div class="slide-content">${slide.body}</div>
    <p class="takeaway">${slide.takeaway}</p>
    <footer class="slide-footer"><p class="source"><a href="${slide.source[0]}">${slide.source[1]}</a></p><span class="slide-number">${String(i + 1).padStart(2, "0")} / ${slides.length}</span></footer>
    <div class="progress" aria-hidden="true">${slides.map((_, n) => `<span${n <= i ? ' class="visited"' : ""}></span>`).join("")}</div>
  </section>`).join("");

  const sections = [...deck.querySelectorAll(".slide")];
  const picker = document.getElementById("slide-picker");
  const previous = document.getElementById("previous-slide");
  const next = document.getElementById("next-slide");
  const status = document.getElementById("position");
  const languageLink = document.getElementById("language-link");
  const fullScreen = document.getElementById("fullscreen");
  const fit = () => deck.style.setProperty("--slide-scale", Math.min((innerWidth - 64) / 1280, (innerHeight - 180) / 720, 1.125));
  fit();
  window.addEventListener("resize", fit);
  picker.innerHTML = slides.map((s, i) => `<option value="${s.id}">${String(i + 1).padStart(2, "0")} / ${escape(s.title)}</option>`).join("");
  let index = 0, step = 0;
  const reveals = () => [...sections[index].querySelectorAll("[data-reveal]")];
  const render = () => {
    sections.forEach((s, i) => {
      s.hidden = i !== index;
      s.classList.toggle("is-active", i === index);
    });
    reveals().forEach((el, i) => {
      el.classList.toggle("is-pending", i >= step);
      el.setAttribute("aria-hidden", String(i >= step));
    });
    picker.value = slides[index].id;
    previous.disabled = index === 0 && step === 0;
    next.disabled = index === slides.length - 1 && step === reveals().length;
    status.textContent = `${index + 1} / ${slides.length}${reveals().length ? ` · ${t("step", "段階")} ${step} / ${reveals().length}` : ""}`;
    languageLink.hash = slides[index].id;
  };
  const go = (n, lastStep = false, writeHistory = true) => {
    index = Math.max(0, Math.min(slides.length - 1, n));
    step = lastStep ? reveals().length : 0;
    if (writeHistory && location.hash !== `#${slides[index].id}`) history.pushState(null, "", `#${slides[index].id}`);
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const fromHash = () => {
    const found = slides.findIndex((s) => `#${s.id}` === location.hash);
    go(found < 0 ? 0 : found, false, false);
    if (found < 0) history.replaceState(null, "", "#overview");
  };
  const advance = () => {
    if (step < reveals().length) { step++; render(); }
    else if (index < slides.length - 1) go(index + 1);
  };
  const back = () => {
    if (step > 0) { step--; render(); }
    else if (index > 0) go(index - 1, true);
  };
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else status.textContent = t("Full screen is unavailable in this browser.", "このブラウザーは全画面表示に対応していません。");
    } catch {
      status.textContent = t("Full screen was not allowed. Use your browser's full-screen command.", "全画面表示が許可されませんでした。ブラウザーの全画面操作を使ってください。");
    }
  };
  previous.addEventListener("click", back);
  next.addEventListener("click", advance);
  picker.addEventListener("change", () => go(slides.findIndex((s) => s.id === picker.value)));
  fullScreen.addEventListener("click", toggleFullscreen);
  document.getElementById("print-slides").addEventListener("click", () => window.print());
  document.addEventListener("fullscreenchange", () => {
    fullScreen.textContent = document.fullscreenElement ? t("Exit full screen", "全画面を終了") : t("Full screen", "全画面");
  });
  document.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest("select, input, textarea, [contenteditable]")) return;
    if ((event.key === " " || event.key === "Enter") && event.target.closest("a, button")) return;
    if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(event.key)) { event.preventDefault(); advance(); }
    else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key)) { event.preventDefault(); back(); }
    else if (event.key === "Home") { event.preventDefault(); go(0); }
    else if (event.key === "End") { event.preventDefault(); go(slides.length - 1, true); }
    else if (event.key.toLowerCase() === "f") { event.preventDefault(); toggleFullscreen(); }
  });
  window.addEventListener("hashchange", fromHash);
  fromHash();
  document.querySelector(".controls").hidden = false;
})();
