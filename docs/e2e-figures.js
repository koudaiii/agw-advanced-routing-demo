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
      head: [{ en: "Request", ja: "要求" }, { en: "Expected", ja: "予想" }, { en: "Actual (2026-12-01)", ja: "実際 (2026-12-01)" }],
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
    const lines = spec.lines.map(([from, to, hit]) => ({ a: byId[from], b: byId[to], hit: !!hit }));
    for (const l of [...lines.filter((l) => !l.hit), ...lines.filter((l) => l.hit)]) {
      const x1 = l.a.x + l.a.w, y1 = l.a.y + l.a.h / 2, x2 = l.b.x, y2 = l.b.y + l.b.h / 2, mx = (x1 + x2) / 2;
      svg.append(el("path", { d: `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`, fill: "none",
        stroke: l.hit ? spec.color : MUTED, "stroke-width": l.hit ? 3 : 1.2, "data-hit": l.hit ? "line" : null }));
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
      g.append(el("text", { x, y: ax.y + 18, "text-anchor": "middle", "font-size": 11, fill: m.color || "#191919" }, pick(m.label, lang)));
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
      cells.forEach((c, i) => { const td = row.insertCell(); td.textContent = pick(c, lang); if (i === 0) td.className = "req"; });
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
