// Figures for the e2e FAQ (agw-e2e-faq.html / _ja.html). Each <figure class="e2e-fig" data-fig="<id>"> gets a
// route diagram drawn the way the simulator draws it (client → listener → WAF → rules → pools → servers, the
// checked route in the color of the server it reached), then a request / expected / actual table.
// Items the check added for a while are dashed (brown); settings that disappeared are struck through.
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const TEMP = "#a4614f", ERR = "#a4493a", LINE = "rgba(25,25,25,.30)", MUTED = "rgba(25,25,25,.66)";
  const C = { web: "#334155", api: "#1d4ed8", canary: "#a16207", primary: "#b45309", standby: "#475569", slow: "#b91c1c", fast: "#15803d" };
  const tempTag = { en: "temporary", ja: "一時" };

  // ---- the five figures ---------------------------------------------------------------------------------------
  const specs = {};

  // G: four temporary rules on port 80. Colored: /g-neg without X-G, which the docs did not cover.
  const ok = (srv) => ({ en: `${srv} ✔`, ja: `${srv} ✔` });
  const exp = (hit) => hit ? { en: "match → srv-api-v2", ja: "一致 → srv-api-v2" } : { en: "no match → srv-web", ja: "不一致 → srv-web" };
  const unknown = { en: "not stated in the docs", ja: "資料に記載なし" };
  specs.matcher = {
    w: 960, h: 300, color: C.api,
    title: { en: "G: a request without X-G to /g-neg reaches srv-api-v2", ja: "G: X-G なしで /g-neg に送った要求は srv-api-v2 に届いた" },
    caption: {
      en: "G adds four temporary rules (dashed) to port 80. The colored route is the case the docs did not answer: a request without the header matched the negated condition.",
      ja: "G はポート 80 に一時的なルールを 4 つ足します (破線)。色を付けた経路は資料に答えがなかった場合で、ヘッダーが無い要求も否定の条件に一致しました。",
    },
    groups: [{ x: 800, y: 50, w: 150, h: 242, label: "VM 1 (192.168.1.10)" }],
    boxes: [
      { id: "client", kind: "stage", x: 10, y: 128, w: 130, h: 44, label: { en: "Client", ja: "クライアント" }, sub: { en: "GET /g-neg, no X-G", ja: "GET /g-neg、X-G なし" }, hit: true },
      { id: "listener", kind: "stage", x: 165, y: 128, w: 90, h: 44, label: { en: "Listener", ja: "リスナー" }, sub: ":80", hit: true },
      { id: "waf", kind: "stage", x: 280, y: 128, w: 70, h: 44, label: "WAF", hit: true },
      { id: "g-case", kind: "rule", x: 385, y: 24, w: 220, h: 30, label: "g-case", sub: "ignoreCase: false", temp: true },
      { id: "g-neg", kind: "rule", x: 385, y: 70, w: 220, h: 30, label: "g-neg", sub: "negate: true", temp: true, hit: true },
      { id: "g-negcs", kind: "rule", x: 385, y: 116, w: 220, h: 30, label: "g-negcs", sub: "negate + ignoreCase: false", temp: true },
      { id: "g-negq", kind: "rule", x: 385, y: 162, w: 220, h: 30, label: "g-negq", sub: "negate (query g)", temp: true },
      { id: "existing", kind: "rule", x: 385, y: 208, w: 220, h: 30, label: { en: "existing rules…", ja: "既存のルール…" } },
      { id: "default", kind: "rule", x: 385, y: 250, w: 220, h: 30, label: { en: "default", ja: "既定" } },
      { id: "pool-api-v2", kind: "pool", x: 650, y: 70, w: 120, h: 30, label: "pool-api-v2", hit: true },
      { id: "pool-web", kind: "pool", x: 650, y: 250, w: 120, h: 30, label: "pool-web" },
      { id: "srv-api-v2", kind: "srv", x: 810, y: 73, w: 130, h: 24, label: "srv-api-v2", color: C.api, hit: true },
      { id: "srv-web", kind: "srv", x: 810, y: 253, w: 130, h: 24, label: "srv-web", color: C.web },
    ],
    lines: [
      ["client", "listener", 1], ["listener", "waf", 1],
      ["waf", "g-case"], ["waf", "g-neg", 1], ["waf", "g-negcs"], ["waf", "g-negq"], ["waf", "existing"], ["waf", "default"],
      ["g-case", "pool-api-v2"], ["g-neg", "pool-api-v2", 1], ["g-negcs", "pool-api-v2"], ["g-negq", "pool-api-v2"],
      ["default", "pool-web"], ["pool-api-v2", "srv-api-v2", 1], ["pool-web", "srv-web"],
    ],
    table: {
      mono: true, head: [{ en: "Request", ja: "要求" }, { en: "Expected", ja: "予想" }, { en: "Actual (2026-12-01)", ja: "実際 (2026-12-01)" }],
      rows: [
        ["/g-case  X-G: abc", exp(true), ok("srv-api-v2")],
        ["/g-case  X-G: ABC", exp(false), ok("srv-web")],
        ["/g-neg  X-G: xyz", exp(true), ok("srv-api-v2")],
        ["/g-neg  X-G: abc", exp(false), ok("srv-web")],
        ["/g-neg  X-G: ABC", exp(false), ok("srv-web")],
        { cells: [{ en: "/g-neg  (no X-G)", ja: "/g-neg  (X-G なし)" }, unknown, { en: "srv-api-v2 (matched)", ja: "srv-api-v2 (一致)" }], mark: true },
        ["/g-negcs  X-G: ABC", exp(true), ok("srv-api-v2")],
        ["/g-negcs  X-G: abc", exp(false), ok("srv-web")],
        ["/g-negq?g=xyz", exp(true), ok("srv-api-v2")],
        ["/g-negq?g=abc", exp(false), ok("srv-web")],
        { cells: [{ en: "/g-negq  (no g)", ja: "/g-negq  (g なし)" }, unknown, { en: "srv-api-v2 (matched)", ja: "srv-api-v2 (一致)" }], mark: true },
      ],
    },
  };

  // Shared stages: a client, a listener on `port`, and WAF, at the left of every route.
  const front = (port, client, sub, y, hit = true) => [
    { id: "client", kind: "stage", x: 10, y, w: 130, h: 44, label: client || { en: "Client", ja: "クライアント" }, sub, hit },
    { id: "listener", kind: "stage", x: 165, y, w: 90, h: 44, label: { en: "Listener", ja: "リスナー" }, sub: port, hit },
    { id: "waf", kind: "stage", x: 280, y, w: 70, h: 44, label: "WAF", hit },
  ];
  const frontLines = [["client", "listener", 1], ["listener", "waf", 1]];
  const head = (a, b, c) => [a, b, c];
  const H = {
    step: { en: "Weights (pool-web : pool-canary)", ja: "重み (pool-web : pool-canary)" },
    exp: { en: "Expected", ja: "予想" },
  };

  // D: the canary weights change step by step while requests keep coming.
  specs.restore = {
    w: 960, h: 200, color: C.canary,
    title: { en: "D: the canary weights change step by step; no request fails", ja: "D: カナリアの重みを段階的に変えても、要求は 1 件も失敗しない" },
    caption: {
      en: "D changes only the weights of canary-split (dashed) and sets 90:10 again at the end. During the four changes, a monitor on VM 1 sent 2,240 requests each to ports 8080 and 80; none failed (2026-11-30).",
      ja: "D は canary-split の重みだけを一時的に変え (破線)、最後に 90:10 に戻します。4 回の変更の間に VM 1 から 8080 番と 80 番へそれぞれ 2,240 件を送り、失敗は 0 件でした (2026-11-30)。",
    },
    groups: [{ x: 780, y: 8, w: 170, h: 82, label: "VM 1" }, { x: 780, y: 104, w: 170, h: 82, label: "VM 2" }],
    boxes: [
      ...front(":8080", null, { en: "a request every moment", ja: "要求を送り続ける" }, 78),
      { id: "canary-split", kind: "rule", x: 385, y: 78, w: 210, h: 44, label: "canary-split", sub: "70:30 → 50:50 → 0:100 → 90:10", temp: true, hit: true },
      { id: "pool-web", kind: "pool", x: 630, y: 40, w: 120, h: 30, label: "pool-web", hit: true, color: C.web },
      { id: "pool-canary", kind: "pool", x: 630, y: 132, w: 120, h: 30, label: "pool-canary", hit: true },
      { id: "srv-web", kind: "srv", x: 790, y: 43, w: 150, h: 24, label: "srv-web", color: C.web, hit: true },
      { id: "srv-canary", kind: "srv", x: 790, y: 135, w: 150, h: 24, label: "srv-canary", color: C.canary, hit: true },
    ],
    lines: [...frontLines, ["waf", "canary-split", 1], ["canary-split", "pool-web", 1, C.web], ["canary-split", "pool-canary", 1],
      ["pool-web", "srv-web", 1, C.web], ["pool-canary", "srv-canary", 1]],
    table: {
      head: head(H.step, H.exp, { en: "Actual (2026-11-30)", ja: "実際 (2026-11-30)" }),
      rows: [
        ["70:30", { en: "srv-web about 70% (±10 points), no failure", ja: "srv-web が約 70% (±10 ポイント)、失敗なし" }, { en: "PASS, 0 failed", ja: "PASS、失敗 0 件" }],
        ["50:50", { en: "srv-web about 50% (±10 points), no failure", ja: "srv-web が約 50% (±10 ポイント)、失敗なし" }, { en: "PASS, 0 failed", ja: "PASS、失敗 0 件" }],
        ["0:100", { en: "srv-canary only, no failure", ja: "srv-canary だけ、失敗なし" }, { en: "PASS, 0 failed", ja: "PASS、失敗 0 件" }],
        ["90:10", { en: "back to the template (D3)", ja: "テンプレートの値に戻る (D3)" }, { en: "PASS", ja: "PASS" }],
      ],
    },
  };

  // E: slow servers added to both canary pools so that responses are in flight during the weight change.
  specs.inflight = {
    w: 960, h: 340, color: C.slow,
    title: { en: "E: a request in flight during the update finishes; idle connections are closed", ja: "E: 更新中に処理中の要求は最後まで返り、待機中の接続は閉じられる" },
    caption: {
      en: "E adds a slow server to each canary pool for a while (dashed; a second IP on each VM, port 8095) and changes the weights 70:30 → 90:10 while 10 keep-alive connections send 100 requests. On the time axis, the idle connections closed about 12 s after the PUT started in runs 1 and 2; the last in-flight response came about 18 s after it in run 3 (15-second responses; 2026-11-30).",
      ja: "E は、カナリアの 2 つのプールに遅いサーバーを一時的に足し (破線。各 VM の 2 つめの IP、8095 番)、張りっぱなしの接続 10 本で 100 件を送りながら重みを 70:30 → 90:10 と変えます。時間軸の 12 秒は、待機中の接続が閉じられた時点 (1 回目と 2 回目)、18 秒は、応答に 15 秒かけた 3 回目で処理中の最後の応答が返った時点です (2026-11-30)。",
    },
    groups: [{ x: 780, y: 20, w: 170, h: 100, label: "VM 1" }, { x: 780, y: 135, w: 170, h: 100, label: "VM 2" }],
    boxes: [
      ...front(":8080", null, { en: "10 keep-alive connections", ja: "keep-alive 接続 10 本" }, 100),
      { id: "canary-split", kind: "rule", x: 385, y: 100, w: 210, h: 44, label: "canary-split", sub: "70:30 → 90:10", hit: true },
      { id: "pool-web", kind: "pool", x: 630, y: 62, w: 120, h: 30, label: "pool-web", hit: true },
      { id: "pool-canary", kind: "pool", x: 630, y: 168, w: 120, h: 30, label: "pool-canary" },
      { id: "srv-web", kind: "srv", x: 790, y: 44, w: 150, h: 24, label: "srv-web", color: C.web },
      { id: "srv-slow-web", kind: "srv", x: 790, y: 84, w: 150, h: 24, label: "srv-slow-web", color: C.slow, temp: true, hit: true },
      { id: "srv-canary", kind: "srv", x: 790, y: 159, w: 150, h: 24, label: "srv-canary", color: C.canary },
      { id: "srv-slow-canary", kind: "srv", x: 790, y: 199, w: 150, h: 24, label: "srv-slow-canary", color: C.slow, temp: true },
    ],
    lines: [...frontLines, ["waf", "canary-split", 1], ["canary-split", "pool-web", 1], ["canary-split", "pool-canary"],
      ["pool-web", "srv-web"], ["pool-web", "srv-slow-web", 1], ["pool-canary", "srv-canary"], ["pool-canary", "srv-slow-canary"]],
    axis: { x: 120, y: 285, w: 720, max: 20, marks: [
      { t: 0, label: { en: "PUT starts", ja: "PUT 開始" } },
      { t: 12, label: { en: "idle connections closed", ja: "待機中の接続を閉じる" }, color: ERR },
      { t: 18, label: { en: "last in-flight response", ja: "処理中の最後の応答" }, color: C.slow },
      { t: 20, label: { en: "request timeout", ja: "要求タイムアウト" }, color: MUTED, row: 1 },
    ] },
    table: {
      head: head({ en: "Connection at the update", ja: "更新の時点での接続" }, H.exp, { en: "Actual (2026-11-30, three runs)", ja: "実際 (2026-11-30、3 回)" }),
      rows: [
        { cells: [{ en: "Idle (between requests)", ja: "待機中 (要求の合間)" }, { en: "not known (E3 observes it)", ja: "不明 (E3 で観察)" },
          { en: "closed without notice ~12 s after the PUT; the next request on it fails (RemoteDisconnected)", ja: "PUT の約 12 秒後に予告なく閉じられ、その接続で次に送った要求が失敗 (RemoteDisconnected)" }], mark: true },
        [{ en: "In flight (waiting for a slow response)", ja: "処理中 (遅い応答を待っている)" }, { en: "not cut (E1)", ja: "切られない (E1)" },
          { en: "200 in full, with Connection: close; 15 s responses too", ja: "最後まで 200 で返り、Connection: close が付く。15 秒の応答も同じ" }],
      ],
    },
  };

  // F: cookie affinity turned on for the canary's backend settings; client X keeps its cookies.
  specs.affinity = {
    w: 960, h: 230, color: C.web,
    title: { en: "F: client X with the pool cookie stays on srv-web until its pool's weight is 0", ja: "F: プール用の Cookie を持つクライアント X は、プールの重みが 0 になるまで srv-web のまま" },
    caption: {
      en: "F turns cookie affinity on for hs-pool-web for a while (dashed). X got its cookies at 90:10 on srv-web; the weights then go to 10:90 and 0:100 (2026-12-01).",
      ja: "F は hs-pool-web の Cookie アフィニティを一時的に有効にします (破線)。X は 90:10 のときに srv-web で Cookie を受け取り、その後に重みを 10:90、0:100 と変えます (2026-12-01)。",
    },
    groups: [{ x: 800, y: 10, w: 150, h: 70, label: "VM 1" }, { x: 800, y: 145, w: 150, h: 70, label: "VM 2" }],
    boxes: [
      ...front(":8080", { en: "Client X", ja: "クライアント X" }, { en: "keeps its cookies", ja: "Cookie を保持" }, 90),
      { id: "canary-split", kind: "rule", x: 385, y: 90, w: 210, h: 44, label: "canary-split", sub: "90:10 → 10:90 → 0:100", hit: true },
      { id: "pool-web", kind: "pool", x: 630, y: 30, w: 140, h: 30, label: "pool-web", hit: true },
      { id: "hs-pool-web", kind: "pool", x: 630, y: 90, w: 140, h: 44, label: "hs-pool-web", sub: { en: "affinity on", ja: "アフィニティ有効" }, temp: true },
      { id: "pool-canary", kind: "pool", x: 630, y: 165, w: 140, h: 30, label: "pool-canary" },
      { id: "srv-web", kind: "srv", x: 810, y: 33, w: 130, h: 24, label: "srv-web", color: C.web, hit: true },
      { id: "srv-canary", kind: "srv", x: 810, y: 168, w: 130, h: 24, label: "srv-canary", color: C.canary },
    ],
    lines: [...frontLines, ["waf", "canary-split", 1], ["canary-split", "pool-web", 1], ["canary-split", "pool-canary"],
      ["pool-web", "srv-web", 1], ["pool-canary", "srv-canary"]],
    table: {
      head: head({ en: "Weights and client", ja: "重みとクライアント" }, H.exp, { en: "Actual (2026-12-01)", ja: "実際 (2026-12-01)" }),
      rows: [
        [{ en: "10:90, X (with cookies)", ja: "10:90、X (Cookie あり)" }, { en: "stays on srv-web", ja: "srv-web のまま" }, { en: "srv-web 100 / 100", ja: "srv-web 100 / 100" }],
        [{ en: "10:90, no cookie", ja: "10:90、Cookie なし" }, { en: "about 90% srv-canary", ja: "約 90% が srv-canary" }, { en: "srv-canary 90, srv-web 10", ja: "srv-canary 90、srv-web 10" }],
        { cells: [{ en: "0:100, X (with cookies)", ja: "0:100、X (Cookie あり)" },
          { en: "first version of F: stays (FAIL); Learn: weight 0 invalidates the pool cookie", ja: "最初の版の F: そのまま (FAIL)。Learn: 重み 0 でプール用の Cookie は無効" },
          { en: "srv-canary 100 / 100", ja: "srv-canary 100 / 100" }], mark: true },
      ],
    },
  };

  // The CLI incident: a no-op `advanced-routing-map rule update` removed every multi-pool setting.
  specs.cli = {
    w: 960, h: 230, color: C.canary,
    title: { en: "A no-op Azure CLI rule update removed every multi-pool setting", ja: "値を変えない Azure CLI の rule update で、複数プールの設定がすべて消えた" },
    caption: {
      en: "After az network application-gateway advanced-routing-map rule update … --priority 10 (the same value) with Azure CLI 2.93.0 on 2026-11-30, the struck-through settings were gone, and port 8080 sent everything to srv-canary until deploy.sh ran again.",
      ja: "2026-11-30 に Azure CLI 2.93.0 で az network application-gateway advanced-routing-map rule update … --priority 10 (同じ値) を実行した後、取り消し線の設定が消え、deploy.sh を再実行するまで 8080 番の要求はすべて srv-canary に送られました。",
    },
    groups: [{ x: 820, y: 20, w: 130, h: 70, label: "VM 2" }],
    boxes: [
      { id: "client", kind: "stage", x: 10, y: 103, w: 120, h: 44, label: { en: "Client", ja: "クライアント" }, hit: true },
      { id: "l8080", kind: "stage", x: 160, y: 23, w: 90, h: 44, label: { en: "Listener", ja: "リスナー" }, sub: ":8080", hit: true },
      { id: "l8090", kind: "stage", x: 160, y: 103, w: 90, h: 44, label: { en: "Listener", ja: "リスナー" }, sub: ":8090" },
      { id: "l8130", kind: "stage", x: 160, y: 173, w: 90, h: 44, label: { en: "Listener", ja: "リスナー" }, sub: ":8130" },
      { id: "canary-split", kind: "rule", x: 280, y: 30, w: 170, h: 30, label: "canary-split", hit: true },
      { id: "priority-split", kind: "rule", x: 280, y: 110, w: 170, h: 30, label: "priority-split" },
      { id: "rule-lc", kind: "rule", x: 280, y: 180, w: 170, h: 30, label: "rule-lc" },
      { id: "x-weights", kind: "pool", x: 480, y: 6, w: 210, h: 30, label: { en: "weights 90:10", ja: "重み 90:10" }, removed: true },
      { id: "x-priority", kind: "pool", x: 480, y: 110, w: 210, h: 30, label: { en: "priority 1 / 2, min 60%", ja: "優先度 1 / 2、最小 60%" }, removed: true },
      { id: "x-lc", kind: "pool", x: 480, y: 180, w: 210, h: 30, label: { en: "pool-lc: Least Connections", ja: "pool-lc: Least Connections" }, removed: true },
      { id: "pool-canary", kind: "pool", x: 700, y: 45, w: 110, h: 30, label: "pool-canary", hit: true },
      { id: "srv-canary", kind: "srv", x: 830, y: 48, w: 110, h: 24, label: "srv-canary", color: C.canary, hit: true },
    ],
    lines: [["client", "l8080", 1], ["client", "l8090"], ["client", "l8130"], ["l8080", "canary-split", 1], ["l8090", "priority-split"],
      ["l8130", "rule-lc"], ["priority-split", "x-priority"], ["rule-lc", "x-lc"], ["canary-split", "pool-canary", 1], ["pool-canary", "srv-canary", 1]],
    table: {
      head: head({ en: "Port: setting before", ja: "ポート: 更新前の設定" }, { en: "Expected after the no-op update", ja: "値を変えない更新の後の予想" }, { en: "Actual (2026-11-30)", ja: "実際 (2026-11-30)" }),
      rows: [
        { cells: [{ en: ":8080: weights 90:10", ja: ":8080: 重み 90:10" }, { en: "unchanged", ja: "変わらない" }, { en: "weights gone; every request to srv-canary", ja: "重みが消え、すべての要求が srv-canary へ" }], mark: true },
        [{ en: ":8090: pool-primary, then pool-standby below 60%", ja: ":8090: pool-primary、60% を下回ると pool-standby" }, { en: "unchanged", ja: "変わらない" }, { en: "priority pools and minimum healthy percentage gone", ja: "優先度のプールと最小正常割合が消えた" }],
        [{ en: ":8130: Least Connections on pool-lc", ja: ":8130: pool-lc の Least Connections" }, { en: "unchanged", ja: "変わらない" }, { en: "gone", ja: "消えた" }],
      ],
    },
  };

  // ---- drawing ------------------------------------------------------------------------------------------------
  const pick = (v, lang) => (v == null ? "" : typeof v === "object" ? v[lang] : String(v));
  function el(name, attrs = {}, text) {
    const e = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    return e;
  }

  function draw(spec, lang) {
    const svg = el("svg", { viewBox: `0 0 ${spec.w} ${spec.h}`, role: "img", class: "fig-svg" });
    svg.append(el("title", {}, pick(spec.title, lang)), el("desc", {}, pick(spec.caption, lang)));
    const byId = Object.fromEntries(spec.boxes.map((b) => [b.id, b]));
    for (const g of spec.groups || []) {
      svg.append(el("rect", { x: g.x, y: g.y, width: g.w, height: g.h, rx: 10, fill: "none", stroke: LINE, "stroke-width": 1.5, "stroke-dasharray": "5 4" }));
      svg.append(el("text", { x: g.x + 8, y: g.y + 15, "font-size": 11, "font-weight": 700 }, pick(g.label, lang)));
    }
    const lines = spec.lines.map(([from, to, hit, color]) => ({ a: byId[from], b: byId[to], hit: !!hit, color: color || spec.color }));
    for (const l of [...lines.filter((l) => !l.hit), ...lines.filter((l) => l.hit)]) {
      const x1 = l.a.x + l.a.w, y1 = l.a.y + l.a.h / 2, x2 = l.b.x, y2 = l.b.y + l.b.h / 2, mx = (x1 + x2) / 2;
      svg.append(el("path", { d: `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`, fill: "none",
        stroke: l.hit ? l.color : MUTED, "stroke-width": l.hit ? 3 : 1.2, "data-hit": l.hit ? "line" : null }));
    }
    for (const b of spec.boxes) svg.append(box(b, spec, lang));
    if (spec.axis) svg.append(axis(spec.axis, lang));
    return svg;
  }

  function box(b, spec, lang) {
    const g = el("g", { "data-id": b.id, "data-kind": b.kind, "data-hit": b.hit ? "true" : "false",
      "data-temp": b.temp ? "" : null, "data-removed": b.removed ? "" : null });
    const filled = b.kind === "srv" && b.hit;
    const stroke = b.removed ? ERR : b.hit ? (b.color || spec.color) : b.temp ? TEMP : LINE;
    g.append(el("rect", { x: b.x, y: b.y, width: b.w, height: b.h, rx: b.kind === "srv" ? 6 : 8,
      fill: filled ? b.color : "#fffdf8", stroke, "stroke-width": b.hit ? 2.5 : 1.5,
      "stroke-dasharray": b.temp || b.removed ? "5 4" : null }));
    const center = b.kind === "stage", fg = filled ? "#ffffff" : "#191919";
    const x = center ? b.x + b.w / 2 : b.x + 8, anchor = center ? "middle" : "start";
    const mono = b.kind !== "stage" && typeof b.label === "string" ?"ui-monospace,Menlo,Consolas,monospace" : null;
    const sub = pick(b.sub, lang);
    const y = sub && b.h >= 40 ? b.y + b.h / 2 - 3 : b.y + b.h / 2 + 4;
    const label = el("text", { x, y, "text-anchor": anchor, "font-size": 12, "font-weight": center ? 700 : null, "font-family": mono, fill: fg,
      "text-decoration": b.removed ? "line-through" : null }, pick(b.label, lang));
    g.append(label);
    if (sub && b.h >= 40) g.append(el("text", { x, y: b.y + b.h / 2 + 13, "text-anchor": anchor, "font-size": 10, fill: MUTED }, sub));
    else if (sub) g.append(el("text", { x: b.x + b.w - 6, y: b.y + b.h / 2 + 4, "text-anchor": "end", "font-size": 10, fill: MUTED }, sub));
    if (b.temp) g.append(el("text", { x: b.x + b.w - 4, y: b.y - 3, "text-anchor": "end", "font-size": 10, fill: TEMP }, pick(tempTag, lang)));
    if (b.removed) g.append(el("text", { x: b.x + b.w - 8, y: b.y + b.h / 2 + 5, "text-anchor": "end", "font-size": 15, "font-weight": 700, fill: ERR }, "×"));
    return g;
  }

  function axis(ax, lang) {
    const g = el("g", { class: "fig-axis" });
    g.append(el("line", { x1: ax.x, y1: ax.y, x2: ax.x + ax.w, y2: ax.y, stroke: "#191919", "stroke-width": 1.2 }));
    for (const m of ax.marks) {
      const x = ax.x + (m.t / ax.max) * ax.w;
      g.append(el("line", { x1: x, y1: ax.y - 5, x2: x, y2: ax.y + 5, stroke: m.color || "#191919", "stroke-width": 2 }));
      g.append(el("text", { x, y: ax.y - 9, "text-anchor": "middle", "font-size": 10, fill: m.color || "#191919" }, `${m.t} s`));
      g.append(el("text", { x, y: ax.y + 18 + (m.row || 0) * 15, "text-anchor": "middle", "font-size": 11, fill: m.color || "#191919" }, pick(m.label, lang)));
    }
    return g;
  }

  function table(spec, lang) {
    const t = document.createElement("table");
    t.className = "fig-table";
    const head = t.createTHead().insertRow();
    for (const h of spec.table.head) { const th = document.createElement("th"); th.scope = "col"; th.textContent = pick(h, lang); head.append(th); }
    const body = t.createTBody();
    for (const r of spec.table.rows) {
      const row = body.insertRow(), cells = Array.isArray(r) ? r : r.cells;
      if (!Array.isArray(r) && r.mark) row.className = "mark";
      cells.forEach((c, i) => { const td = row.insertCell(); td.textContent = pick(c, lang); if (i === 0 && spec.table.mono) td.className = "req"; });
    }
    return t;
  }

  function render(figure, lang) {
    const spec = specs[figure.dataset.fig];
    if (!spec) return;
    const scroll = document.createElement("div");
    scroll.className = "fig-scroll";
    scroll.append(draw(spec, lang));
    const cap = document.createElement("figcaption");
    cap.textContent = pick(spec.caption, lang);
    figure.replaceChildren(scroll, table(spec, lang), cap);
  }

  function renderAll() {
    const lang = (document.documentElement.lang || "en").toLowerCase().startsWith("ja") ? "ja" : "en";
    document.querySelectorAll("figure.e2e-fig[data-fig]").forEach((f) => render(f, lang));
  }

  window.E2EFigures = { specs, render };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderAll);
  else renderAll();
})();
