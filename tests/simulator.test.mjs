// Browser tests for agw-routing-simulator.html (zero dependencies). Run: node --test tests/simulator.test.mjs
// They start headless Chrome (set CHROME_PATH if it is not found) and drive the page over the DevTools protocol.
// Without Chrome the tests are skipped.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PAGE = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "agw-routing-simulator.html")).href;

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    const r = spawnSync("which", [name], { encoding: "utf8" });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  return null;
}
const CHROME = findChrome();
// Locally a missing Chrome skips the tests; in CI it fails them, so a broken runner cannot pass silently.
const skip = CHROME || process.env.CI ? false : "Chrome not found (set CHROME_PATH)";

let chrome, profile, ws, gateway, gatewayUrl;
let msgId = 0;
const pending = new Map();
const pageErrors = [];
let received = []; // requests the stand-in gateway got

function cdp(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// In-page helpers: fill the form the way a user does (input / change events) and read the prediction.
const HELPERS = `window.__t = {
  $: (id) => document.getElementById(id),
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  preset(re) { const b = [...document.querySelectorAll("#presets button")].find((x) => new RegExp(re).test(x.textContent)); if (!b) throw new Error("no preset " + re); b.click(); },
  set(id, value) { const e = this.$(id); e.value = value; e.dispatchEvent(new Event("input")); e.dispatchEvent(new Event("change")); },
  addHeader(name, value) { this.$("addHeader").click(); const ins = document.querySelectorAll("#headers input"); const n = ins[ins.length - 2], v = ins[ins.length - 1];
    n.value = name; n.dispatchEvent(new Event("input")); v.value = value; v.dispatchEvent(new Event("input")); },
  removeHeader(name) { for (const n of document.querySelectorAll("#headers input")) if (n.value === name) { n.value = ""; n.dispatchEvent(new Event("input")); } },
  async send() { this.$("sendBtn").click(); await this.wait(200); },
  async testRequests(n) { this.$("testN").value = n; this.$("testBtn").click();
    for (let i = 0; i < 100 && !/完了|Done/.test(this.$("testState").textContent); i++) await this.wait(100); },
  summary() { return this.$("summary").textContent; },
  prediction() { return this.$("simOut").textContent; },
};`;

async function open(lang, { config } = {}) {
  await cdp("Page.navigate", { url: `${PAGE}?lang=${lang}` });
  await sleep(500);
  // Start from the sample settings (or the given ones) so earlier tests do not leak into this one.
  await evaluate(`(() => { localStorage.clear(); ${config ? `localStorage.setItem("agw-routing-simulator:v1", ${JSON.stringify(JSON.stringify({ config }))});` : ""} })()`);
  await cdp("Page.reload");
  await sleep(500);
  await evaluate(HELPERS);
}
const page = (body) => evaluate(`(async () => { const t = window.__t; ${body} })()`);

before(async () => {
  if (skip) return;
  // Stand-in gateway: answers srv-partner when X-Partner-Id is present, else srv-web, and records each request.
  gateway = http.createServer((req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-methods", "GET, HEAD, POST, PUT, DELETE, PATCH, OPTIONS");
    res.setHeader("access-control-allow-headers", "*");
    res.setHeader("access-control-expose-headers", "x-backend-srv");
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
    received.push({ method: req.method, url: req.url, partner: req.headers["x-partner-id"] || null });
    res.setHeader("x-backend-srv", req.headers["x-partner-id"] ? "srv-partner" : "srv-web");
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ headers: { "x-forwarded-for": "192.0.2.41:50000" } }));
  });
  await new Promise((r) => gateway.listen(0, "127.0.0.1", r));
  gatewayUrl = `http://127.0.0.1:${gateway.address().port}`;

  profile = mkdtempSync(path.join(tmpdir(), "agw-sim-test-"));
  if (!CHROME) throw new Error("Chrome not found (set CHROME_PATH)");
  // CI runners (Ubuntu 24.04) can refuse Chrome's sandbox, so it is turned off there only.
  const args = ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profile}`, "--remote-debugging-port=0"];
  if (process.env.CI) args.push("--no-sandbox");
  chrome = spawn(CHROME, [...args, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  // Keep Chrome's stderr and exit status, so a start failure says why.
  let stderr = "", exited = null;
  chrome.stderr.on("data", (d) => { stderr = (stderr + d).slice(-4000); });
  chrome.on("exit", (code, signal) => { exited = signal || code; });
  const portFile = path.join(profile, "DevToolsActivePort");
  for (let i = 0; i < 300 && !existsSync(portFile) && exited === null; i++) await sleep(100);
  if (!existsSync(portFile)) {
    throw new Error(`Chrome did not start (${exited === null ? "no DevTools port after 30 s" : `exited: ${exited}`}). Chrome: ${CHROME}\n${stderr}`);
  }
  const port = readFileSync(portFile, "utf8").split("\n")[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.reject(new Error(d.error.message)) : p.resolve(d.result); }
    if (d.method === "Runtime.exceptionThrown") pageErrors.push(d.params.exceptionDetails.exception?.description || "error");
  };
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  await cdp("Runtime.enable");
  await cdp("Page.enable");
});

after(async () => {
  ws?.close();
  chrome?.kill();
  gateway?.close();
  if (profile) { await sleep(300); rmSync(profile, { recursive: true, force: true }); }
});

test("the prediction stays on the last sent request until a button is pressed", { skip }, async () => {
  await open("en");
  const r = await page(`t.preset("^Default$"); await t.send(); const sent = t.summary();
    t.addHeader("X-Partner-Id", "fabrikam"); t.set("method", "POST"); await t.wait(200);
    return { sent, edited: t.summary() };`);
  assert.match(r.sent, /pool-web/);
  assert.equal(r.edited, r.sent);
});

test("Send request: a header change changes the prediction", { skip }, async () => {
  await open("en");
  const r = await page(`t.preset("^Default$"); await t.send(); const before = t.summary();
    t.addHeader("X-Tenant-Id", "customer-7"); await t.send(); const added = t.summary();
    t.removeHeader("X-Tenant-Id"); await t.send(); return { before, added, removed: t.summary() };`);
  assert.match(r.before, /pool-web/);
  assert.match(r.added, /pool-tenant/);
  assert.match(r.removed, /pool-web/);
});

test("Send request: a path change changes the prediction", { skip }, async () => {
  await open("en");
  const r = await page(`t.preset("^Tenant$"); await t.send(); const before = t.summary();
    t.set("path", "/api/orders"); await t.send(); return { before, after: t.summary() };`);
  assert.match(r.before, /pool-tenant/);
  assert.match(r.after, /pool-web/); // the tenant rule also needs a path under /app
});

test("Send request: a query change changes the prediction", { skip }, async () => {
  await open("en");
  const r = await page(`t.preset("^Default$"); t.set("query", "campaign=spring"); await t.send(); return { s: t.summary(), p: t.prediction() };`);
  assert.match(r.s + r.p, /campaign/i);
  assert.match(r.p, /302/);
});

test("Send request: a method change changes the prediction", { skip }, async () => {
  // The sample has no Method condition, so load saved settings with one rule: POST goes to pool-api-v2.
  const config = {
    defaultPool: "pool-web",
    waf: { enabled: true, blocked: ["198.51.100.0/24"], blockedUA: ["agw-block-demo"] },
    rules: [{ name: "POST only", priority: 5, conditions: [{ type: "Method", values: ["POST"] }], target: { pool: "pool-api-v2" } }],
  };
  await open("en", { config });
  const r = await page(`t.preset("^Default$"); await t.send(); const get = t.summary();
    t.set("method", "POST"); await t.send(); return { get, post: t.summary() };`);
  // With the sample settings the Default request never reaches pool-api-v2, so pool-api-v2 also shows the saved rule was used.
  assert.doesNotMatch(r.get, /pool-api-v2/);
  assert.match(r.post, /pool-api-v2/);
});

test("Send request: client IP and User-Agent changes reach the WAF prediction", { skip }, async () => {
  await open("en");
  const r = await page(`t.preset("^Default$"); t.set("clientIp", "198.51.100.7"); await t.send(); const ip = t.prediction();
    t.set("clientIp", "192.0.2.41"); await t.send(); const ok = t.prediction();
    t.removeHeader("User-Agent"); t.addHeader("User-Agent", "agw-block-demo"); await t.send(); return { ip, ok, ua: t.prediction() };`);
  assert.match(r.ip, /403/);
  assert.doesNotMatch(r.ok, /403/);
  assert.match(r.ua, /403/);
});

test("Send test requests: the prediction and the requests follow the form", { skip }, async () => {
  await open("en");
  await page(`t.set("backendUrl", ${JSON.stringify(gatewayUrl)}); await t.wait(500);`);
  received = [];
  const first = await page(`t.preset("^Default$"); t.addHeader("X-Partner-Id", "fabrikam"); await t.testRequests(6);
    return { s: t.summary(), result: t.$("testResult").textContent };`);
  const firstSent = [...new Set(received.map((x) => `${x.method} ${x.url} ${x.partner}`))];
  received = [];
  const second = await page(`t.set("method", "POST"); t.set("query", "x=1"); await t.testRequests(6); return { s: t.summary() };`);
  const secondSent = [...new Set(received.map((x) => `${x.method} ${x.url} ${x.partner}`))];
  assert.match(first.s, /pool-partner/);
  assert.match(first.result, /pool-partner/);
  assert.deepEqual(firstSent, ["GET /app/home fabrikam"]);
  assert.deepEqual(secondSent, ["POST /app/home?x=1 fabrikam"]);
  assert.match(second.s, /pool-partner/);
});

// The published page is HTTPS and the demo gateway is HTTP, so the browser blocks live requests there.
for (const lang of ["en", "ja"]) {
  test(`over HTTPS the page says live requests need the local file (${lang})`, { skip }, async () => {
    await open(lang);
    const r = await page(`const n = t.$("httpsNote"); const local = n.hidden;
      window.simShowHttpsNote("https:"); return { local, hosted: n.hidden, text: n.textContent };`);
    assert.equal(r.local, true);
    assert.equal(r.hosted, false);
    assert.match(r.text, lang === "ja" ? /HTTP/ : /HTTP/);
    assert.match(r.text, lang === "ja" ? /ダウンロード/ : /download/i);
  });
}

test("Send test requests: the count is capped at 100", { skip }, async () => {
  await open("en");
  await page(`t.set("backendUrl", ${JSON.stringify(gatewayUrl)}); await t.wait(500);`);
  received = [];
  const max = await page(`return t.$("testN").max;`);
  await page(`t.preset("^Default$"); await t.testRequests(250); return 0;`);
  assert.equal(max, "100");
  assert.equal(received.length, 100);
});

for (const lang of ["en", "ja"]) {
  test(`ports that ignore the request say so, and a header change does not change their prediction (${lang})`, { skip }, async () => {
    await open(lang);
    const note = lang === "ja" ? /ヘッダー、メソッド、パス、クエリでは振り分けません/ : /does not route by header, method, path, or query/;
    for (const port of [8080, 8090, 8110, 8120, 8130, 8140]) {
      const r = await page(`t.preset("ポート ${port}|port ${port}"); await t.send(); const before = t.prediction();
        t.addHeader("X-Partner-Id", "fabrikam"); t.set("method", "POST"); await t.send(); return { before, after: t.prediction() };`);
      assert.match(r.before, note, `note on ${port}`);
      assert.equal(r.after, r.before, `prediction on ${port}`);
    }
    const r80 = await page(`t.preset("^(Partner|パートナー)$"); await t.send(); return t.prediction();`);
    assert.doesNotMatch(r80, note);
  });
}

// Saved settings load as they were saved: the page neither adds nor removes rules (#113).
const savedRules = () => page(`t.$("editJson").click(); const names = JSON.parse(t.$("jsonText").value).rules.map((r) => r.name);
  document.querySelector("dialog[open]")?.close(); return names;`);
const BASE = { defaultPool: "pool-web", waf: { enabled: true, blocked: ["198.51.100.0/24"], blockedUA: ["agw-block-demo"] } };

test("saved settings without a port-8100 rule load as saved", { skip }, async () => {
  const rules = [{ name: "POST only", priority: 5, conditions: [{ type: "Method", values: ["POST"] }], target: { pool: "pool-api-v2" } }];
  await open("en", { config: { ...BASE, rules } });
  assert.deepEqual(await savedRules(), ["POST only"]);
});

test("a saved port-8100 rule named A/B test is kept", { skip }, async () => {
  const rules = [{ map: 8100, name: "A/B test (variant B)", priority: 10, conditions: [{ type: "Header", name: "X-Variant", values: ["B"] }], target: { pool: "pool-flag-on" } }];
  await open("en", { config: { ...BASE, rules } });
  assert.deepEqual(await savedRules(), ["A/B test (variant B)"]);
});

// The route diagram in three columns: rule → pool → server. Each box is a <g data-box data-id data-hit>.
const diagramBoxes = () => page(`return [...document.querySelectorAll("#diagram [data-box]")].map((g) => { const b = g.getBBox();
  return { box: g.dataset.box, id: g.dataset.id, hit: g.dataset.hit, x: b.x, w: b.width, text: g.textContent }; });`);
const hitIds = async () => new Set((await diagramBoxes()).filter((b) => b.hit === "true").map((b) => b.id));

// Priority (8090) and the feature flag (8100) have their own processes on 8088 / 8089 (#131).
for (const lang of ["en", "ja"]) {
  test(`the diagram's server boxes show the dedicated ports 8088 and 8089 (${lang})`, { skip }, async () => {
    await open(lang);
    const boxes = await diagramBoxes();
    for (const [id, port] of [["srv-primary", ":8088"], ["srv-standby", ":8088"], ["srv-flag-on", ":8089"], ["srv-flag-off", ":8089"]]) {
      const b = boxes.find((x) => x.box === "server" && x.id === id);
      assert.ok(b, id);
      assert.ok(b.text.includes(port), `${id} ${b.text}`);
    }
  });

  test(`the diagram has 8 rules, 14 pools, 16 servers in three columns (${lang})`, { skip }, async () => {
    await open(lang);
    const boxes = await diagramBoxes();
    const of = (k) => boxes.filter((b) => b.box === k);
    assert.equal(of("rule").length, 8);
    assert.equal(of("pool").length, 14);
    assert.equal(of("server").length, 16);
    assert.equal(of("redirect").length, 1);
    const right = (k) => Math.max(...of(k).map((b) => b.x + b.w)), left = (k) => Math.min(...of(k).map((b) => b.x));
    assert.ok(right("rule") < left("pool"), "rules left of pools");
    assert.ok(right("pool") < left("server"), "pools left of servers");
    const rule = (id) => of("rule").find((b) => b.id === id).text;
    assert.ok(rule("rule1").includes("advancedRoutingMap1"));
    assert.ok(rule("rule-rr-slow").includes("Basic"));
  });

  // Every text of the diagram stays inside its box, and texts on one line of a box do not overlap.
  test(`the diagram's texts fit inside their boxes (${lang})`, { skip }, async () => {
    await open(lang);
    for (const preset of ["port 8120|ポート 8120", "port 8090|ポート 8090", "^(Tenant|テナント)$", "^(Campaign|キャンペーン)$"]) {
      const bad = await page(`t.preset(${JSON.stringify(preset)}); await t.send();
        const out = [];
        for (const g of document.querySelectorAll("#diagram [data-box]")) {
          const r = g.querySelector("rect").getBBox();
          const texts = [...g.querySelectorAll("text")].filter((x) => x.textContent).map((x) => ({ s: x.textContent, b: x.getBBox() }));
          for (const x of texts) if (x.b.x < r.x + 3 || x.b.x + x.b.width > r.x + r.width - 3) out.push(g.dataset.id + ": " + x.s);
          const meet = (a, b) => a.x < b.x + b.width + 4 && b.x < a.x + a.width + 4 && a.y + 2 < b.y + b.height && b.y + 2 < a.y + a.height;
          texts.forEach((a, i) => texts.slice(i + 1).forEach((b) => { if (meet(a.b, b.b)) out.push(g.dataset.id + ": " + a.s + " / " + b.s); }));
        }
        return out;`);
      assert.deepEqual(bad, [], preset);
    }
  });
}

// Port 8140: cookie-based affinity over two servers (#144).
for (const lang of ["en", "ja"]) {
  test(`8140 explains cookie affinity (${lang})`, { skip }, async () => {
    await open(lang);
    const r = await page(`t.preset("port 8140|ポート 8140"); await t.send(); return t.prediction();`);
    assert.match(r, /pool-affinity/);
    assert.match(r, /ApplicationGatewayAffinity/);
    // How the browser's requests behave belongs to the real-response side, not the prediction.
    assert.doesNotMatch(r, /2 台に分かれ|spread over both servers/);
  });

  // The gateway's first answer carries the affinity cookie (confirmed on the real gateway 2026-12-01: no Secure).
  test(`8140 predicts the Set-Cookie response header (${lang})`, { skip }, async () => {
    await open(lang);
    const r = await page(`t.preset("port 8140|ポート 8140"); await t.send(); return t.prediction();`);
    assert.match(r, /Set-Cookie: ApplicationGatewayAffinity=[^;]+; Path=\//);
  });
}

// Under the curl box, 8140 shows how to send the issued cookie back; other ports do not.
for (const lang of ["en", "ja"]) {
  test(`8140 shows a curl command that sends the affinity cookie back (${lang})`, { skip }, async () => {
    await open(lang);
    const r = await page(`t.preset("port 8140|ポート 8140"); await t.send(); const a = { hidden: t.$("curlCookie").hidden, text: t.$("curlCookie").textContent };
      t.preset("port 8110|ポート 8110"); await t.send(); return { ...a, hidden8110: t.$("curlCookie").hidden };`);
    assert.equal(r.hidden, false);
    assert.match(r.text, /curl -vi -H 'Cookie: ApplicationGatewayAffinity=<[^>]+>' 'http:\/\/<AGW_PUBLIC_IP>:8140\/app\/home'/);
    assert.match(r.text, /Set-Cookie/);
    assert.equal(r.hidden8110, true);
  });
}

// With the cookie in the request, the gateway answers from the issuing server and sends no Set-Cookie (real gateway, 2026-12-01).
test("8140 with the affinity cookie predicts the same server and no Set-Cookie", { skip }, async () => {
  await open("en");
  const r = await page(`t.preset("port 8140"); t.addHeader("Cookie", "ApplicationGatewayAffinity=a417de8397dc204ef39a6acf16db4e11"); await t.send(); return { p: t.prediction(), c: t.$("curl").textContent };`);
  assert.doesNotMatch(r.p, /Set-Cookie: ApplicationGatewayAffinity=/);
  assert.match(r.p, /no Set-Cookie/);
  assert.match(r.p, /the server that issued/);
  assert.match(r.c, /-H 'Cookie: ApplicationGatewayAffinity=a417de8397dc204ef39a6acf16db4e11'/);
});

// A browser never exposes Set-Cookie to page scripts, so the live view says so and points to curl -i.
test("a live 8140 answer explains that the browser cannot show Set-Cookie", { skip }, async (t) => {
  const g = await standIn(8140, "srv-aff-a");
  if (!g) { t.skip("port 8140 is in use"); return; }
  try {
    await open("en");
    const live = await page(`t.set("backendUrl", "http://127.0.0.1:8140"); await t.wait(300); t.preset("port 8140"); await t.send();
      for (let i = 0; i < 30 && !/x-backend-srv/.test(t.$("liveOut").textContent); i++) await t.wait(100);
      const n = t.$("liveNote");
      // The note sits at the top of the real-response column, above the test results and the server box.
      return { text: n ? n.textContent : "", first: !!n && n.compareDocumentPosition(t.$("testResult")) === Node.DOCUMENT_POSITION_FOLLOWING && !t.$("liveOut").textContent.includes("cannot send the cookie") };`);
    assert.match(live.text, /Set-Cookie/);
    assert.match(live.text, /curl -i/);
    assert.equal(live.first, true);
  } finally { g.close(); }
});

test("on 8140 the route lights rule-affinity, pool-affinity, srv-aff-a and srv-aff-b", { skip }, async () => {
  await open("en");
  await page(`t.preset("port 8140"); await t.send();`);
  assert.deepEqual([...await hitIds()].sort(), ["pool-affinity", "rule-affinity", "srv-aff-a", "srv-aff-b"]);
});

test("on 8120 the route lights rule-rr-slow, pool-rr-slow, srv-slow and srv-fast, not pool-lc", { skip }, async () => {
  await open("en");
  await page(`t.preset("port 8120"); await t.send();`);
  assert.deepEqual([...await hitIds()].sort(), ["pool-rr-slow", "rule-rr-slow", "srv-fast", "srv-slow"]);
});

test("a redirect lights rule1 and the redirect box, and no pool", { skip }, async () => {
  await open("en");
  await page(`t.preset("^Default$"); t.set("query", "campaign=spring"); await t.send();`);
  assert.deepEqual([...await hitIds()].sort(), ["redirect", "rule1"]);
});

test("a :80 match on pool-tenant lights pool-tenant and srv-tenant", { skip }, async () => {
  await open("en");
  await page(`t.preset("^Tenant$"); await t.send();`);
  assert.deepEqual([...await hitIds()].sort(), ["pool-tenant", "rule1", "srv-tenant"]);
});

test("pool-rr-slow and pool-lc both draw lines to srv-slow and srv-fast", { skip }, async () => {
  await open("en");
  const lines = await page(`return [...document.querySelectorAll("#diagram path[data-from][data-to]")].map((p) => p.dataset.from + ">" + p.dataset.to);`);
  for (const l of ["pool-rr-slow>srv-slow", "pool-rr-slow>srv-fast", "pool-lc>srv-slow", "pool-lc>srv-fast"]) {
    assert.equal(lines.filter((x) => x === l).length, 1, l);
  }
  assert.equal(lines.filter((x) => x.startsWith("pool-lc>")).length, 2);
});

// Stopping the primary for the 8090 check only stops srv-primary, so nothing else fails (#131, replaces #119's note).
for (const [lang, gone] of [["en", "about 10% of requests on port 8080"], ["ja", "ポート 8080 の約 10%"]]) {
  test(`the note on stopping the primary names srv-primary and nothing else fails (${lang})`, { skip }, async () => {
    await open(lang);
    const text = await page(`return document.body.textContent;`);
    assert.ok(text.includes('systemctl stop agw-srv@srv-primary'));
    assert.ok(text.includes('systemctl start agw-srv@srv-primary'));
    assert.ok(!text.includes("agw-pool@"));
    assert.ok(!text.includes("agw-srv@srv-canary"));
    assert.ok(!text.includes(gone));
  });
}

// A stand-in gateway on a fixed local port that always answers with x-backend-srv: `answer`. Resolves to null when the port is in use.
// `headerName` lets a test play an old gateway that only sends x-backend-pool.
async function standIn(port, answer, headerName = "x-backend-srv") {
  const srv = http.createServer((req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "*");
    res.setHeader("access-control-expose-headers", headerName);
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
    res.setHeader(headerName, answer);
    res.setHeader("content-type", "application/json");
    res.end("{}");
  });
  return new Promise((r) => { srv.once("error", () => r(null)); srv.listen(port, "127.0.0.1", () => r(srv)); });
}

// x-backend-srv names the server that answered; the simulator derives the gateway pool and shows "pool › server" (#131).
test("a live response on 8090 shows the pool and the server", { skip }, async (t) => {
  const g8090 = await standIn(8090, "srv-standby");
  if (!g8090) { t.skip("port 8090 is in use"); return; }
  try {
    await open("en");
    const live = await page(`t.set("backendUrl", "http://127.0.0.1:8090"); await t.wait(300); t.preset("port 8090"); await t.send();
      for (let i = 0; i < 30 && !/x-backend-srv/.test(t.$("liveOut").textContent); i++) await t.wait(100);
      return t.$("liveOut").textContent;`);
    assert.ok(live.includes("pool-standby › srv-standby"));
    assert.match(live, /x-backend-srv: srv-standby/);
    assert.doesNotMatch(live, /process on the VM/);
  } finally { g8090.close(); }
});

test("a live JSON body with server marks the answered pool candidate", { skip }, async (t) => {
  const g8090 = http.createServer((req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "*");
    res.setHeader("access-control-expose-headers", "x-backend-srv");
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
    res.setHeader("x-backend-srv", "srv-primary");
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ server: "srv-primary", serverLabel: "Primary (priority 1)" }));
  });
  const listening = await new Promise((r) => { g8090.once("error", () => r(false)); g8090.listen(8090, "127.0.0.1", () => r(true)); });
  if (!listening) { t.skip("port 8090 is in use"); return; }
  try {
    await open("en");
    const r = await page(`t.set("backendUrl", "http://127.0.0.1:8090"); await t.wait(300); t.preset("port 8090"); await t.send();
      for (let i = 0; i < 30 && !t.$("liveOut").querySelector("[data-pool]"); i++) await t.wait(100);
      return { text: t.$("liveOut").textContent, row: t.$("liveOut").querySelector('[data-pool="pool-primary"]')?.getAttribute("data-answered") };`);
    assert.ok(r.text.includes("pool-primary › srv-primary"));
    assert.equal(r.row, "true");
  } finally { g8090.close(); }
});

test("live 8100 srv-flag-on matches the prediction, and 8090 test requests count pool-primary › srv-primary", { skip }, async (t) => {
  const g8100 = await standIn(8100, "srv-flag-on"), g8090 = await standIn(8090, "srv-primary");
  if (!g8100 || !g8090) { g8100?.close(); g8090?.close(); t.skip("port 8100 or 8090 is in use"); return; }
  try {
    await open("en");
    const badge = await page(`t.set("backendUrl", "http://127.0.0.1:8100"); await t.wait(300); t.preset("^Feature flag \\\\(on\\\\)$"); await t.send();
      for (let i = 0; i < 30 && !t.$("matchBadge").textContent; i++) await t.wait(100);
      return t.$("matchBadge").textContent;`);
    assert.equal(badge, "Matches the prediction");
    const result = await page(`t.preset("port 8090"); await t.testRequests(6); return t.$("testResult").textContent;`);
    assert.match(result, /pool-primary › srv-primary: 6 \(100%\)/);
  } finally { g8100.close(); g8090.close(); }
});

test("srv-slow is pool-rr-slow on 8120 and pool-lc on 8130", { skip }, async (t) => {
  const g8120 = await standIn(8120, "srv-slow"), g8130 = await standIn(8130, "srv-slow");
  if (!g8120 || !g8130) { g8120?.close(); g8130?.close(); t.skip("port 8120 or 8130 is in use"); return; }
  try {
    await open("en");
    const r = await page(`t.set("backendUrl", "http://127.0.0.1:8120"); await t.wait(300); t.preset("port 8120"); await t.testRequests(3); const a = t.$("testResult").textContent;
      t.set("backendUrl", "http://127.0.0.1:8130"); await t.wait(300); t.preset("port 8130"); await t.testRequests(3); return { a, b: t.$("testResult").textContent };`);
    assert.match(r.a, /pool-rr-slow › srv-slow: 3/);
    assert.match(r.b, /pool-lc › srv-slow: 3/);
  } finally { g8120.close(); g8130.close(); }
});

test("a live srv-aff-a on 8140 shows pool-affinity › srv-aff-a", { skip }, async (t) => {
  const g = await standIn(8140, "srv-aff-a");
  if (!g) { t.skip("port 8140 is in use"); return; }
  try {
    await open("en");
    const r = await page(`t.set("backendUrl", "http://127.0.0.1:8140"); await t.wait(300); t.preset("port 8140"); await t.testRequests(3); return t.$("testResult").textContent;`);
    assert.match(r, /pool-affinity › srv-aff-a: 3/);
  } finally { g.close(); }
});

// When the real response draws the pool box (the backend's JSON names the server), the note sits inside that box.
test("a live 8140 answer with a backend body puts the cookie note inside the pool-affinity box", { skip }, async (t) => {
  const srv = http.createServer((req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "*");
    res.setHeader("access-control-expose-headers", "x-backend-srv");
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
    res.setHeader("x-backend-srv", "srv-aff-a");
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ server: "srv-aff-a", method: "GET", path: "/app/home", query: {}, instance: "vm1:8084", headers: { "x-forwarded-for": "192.0.2.41:50000" } }));
  });
  const g = await new Promise((r) => { srv.once("error", () => r(null)); srv.listen(8140, "127.0.0.1", () => r(srv)); });
  if (!g) { t.skip("port 8140 is in use"); return; }
  try {
    await open("en");
    const r = await page(`t.set("backendUrl", "http://127.0.0.1:8140"); await t.wait(300); t.preset("port 8140"); await t.send();
      for (let i = 0; i < 30 && !/srv-aff-a/.test(t.$("liveOut").textContent); i++) await t.wait(100);
      const box = [...t.$("liveOut").querySelectorAll(".card")].find((c) => /Backend pool: pool-affinity/.test(c.textContent));
      return { box: box ? box.textContent : "", top: t.$("liveNote").textContent };`);
    assert.match(r.box, /cannot send the cookie/);
    assert.equal(r.top, "");
  } finally { g.close(); }
});

// After test requests on 8140, the real-response side says why they spread over both servers.
test("8140 test requests explain on the real-response side that the browser sends no cookie", { skip }, async (t) => {
  const g = await standIn(8140, "srv-aff-a");
  if (!g) { t.skip("port 8140 is in use"); return; }
  try {
    await open("en");
    const live = await page(`t.set("backendUrl", "http://127.0.0.1:8140"); await t.wait(300); t.preset("port 8140"); await t.testRequests(3); const n = t.$("liveNote"); return n ? n.textContent : "";`);
    assert.match(live, /spread over both servers/);
    assert.match(live, /ApplicationGatewayAffinity/);
  } finally { g.close(); }
});

test("an old gateway that only sends x-backend-pool shows that x-backend-srv is missing", { skip }, async (t) => {
  const g8080 = await standIn(8080, "pool-web", "x-backend-pool");
  if (!g8080) { t.skip("port 8080 is in use"); return; }
  const errorsBefore = pageErrors.length;
  try {
    await open("en");
    const live = await page(`t.set("backendUrl", "http://127.0.0.1:8080"); await t.wait(300); t.preset("^Default$"); await t.send();
      for (let i = 0; i < 30 && !/No x-backend-srv/.test(t.$("liveOut").textContent); i++) await t.wait(100);
      return t.$("liveOut").textContent;`);
    assert.match(live, /No x-backend-srv header/);
    assert.equal(pageErrors.length, errorsBefore);
  } finally { g8080.close(); }
});

test("an unknown server name is shown as it is, without a pool", { skip }, async (t) => {
  const g8080 = await standIn(8080, "foo");
  if (!g8080) { t.skip("port 8080 is in use"); return; }
  try {
    await open("en");
    const live = await page(`t.set("backendUrl", "http://127.0.0.1:8080"); await t.wait(300); t.preset("port 8080"); await t.send();
      for (let i = 0; i < 30 && !/foo/.test(t.$("liveOut").textContent); i++) await t.wait(100);
      return t.$("liveOut").textContent;`);
    assert.ok(live.includes("foo"));
    assert.ok(!live.includes("›"));
  } finally { g8080.close(); }
});

test("with the default pool set to pool-mobile, a live srv-mobile matches the prediction", { skip }, async (t) => {
  const g8080 = await standIn(8080, "srv-mobile");
  if (!g8080) { t.skip("port 8080 is in use"); return; }
  try {
    await open("en");
    await saveRules(`(c) => { c.defaultPool = "pool-mobile"; }`);
    const badge = await page(`t.set("backendUrl", "http://127.0.0.1:8080"); await t.wait(300); t.preset("^Default$"); await t.send();
      for (let i = 0; i < 30 && !t.$("matchBadge").textContent; i++) await t.wait(100);
      return t.$("matchBadge").textContent;`);
    assert.equal(badge, "Matches the prediction");
  } finally { g8080.close(); }
});

// Review checks for the rule editor, the diagram, and the prediction text (#123).
// Opens [Edit rules (JSON)], changes the configuration with `edit` (source of a function), saves, and reports the errors.
const saveRules = (edit) => page(`t.$("editJson").click(); const c = JSON.parse(t.$("jsonText").value); (${edit})(c);
  t.$("jsonText").value = JSON.stringify(c); t.$("jsonSave").click(); await t.wait(150);
  const errors = [...t.$("jsonErr").querySelectorAll("li")].map((x) => x.textContent);
  if (t.$("jsonDlg").open) t.$("jsonDlg").close(); return errors;`);
const headerRules = (map, n) => `Array.from({ length: ${n} }, (_, i) => ({ map: ${map}, name: "r${map}-" + i, priority: i + 1,
  conditions: [{ type: "Header", name: "X-T", values: ["v" + i] }], target: { pool: "pool-web" } }))`;
// The text under "Basic listener" in the route diagram.
const listenerLabel = () => page(`const texts = [...document.querySelectorAll("#diagram text")].map((x) => x.textContent);
  return texts[texts.findIndex((x) => /^Basic (リスナー|listener)$/.test(x)) + 1];`);
// A configuration edit that leaves one rule: Path matches `pattern` → pool-api-v2.
const pathRule = (pattern) => `(c) => { c.rules = [{ name: "p", priority: 1, conditions: [{ type: "Path", pattern: ${JSON.stringify(pattern)} }], target: { pool: "pool-api-v2" } }]; }`;
const setUserAgent = (ua) => `const ins = [...document.querySelectorAll("#headers input")]; const i = ins.findIndex((n) => /^user-agent$/i.test(n.value));
  if (i >= 0) { ins[i + 1].value = ${JSON.stringify(ua)}; ins[i + 1].dispatchEvent(new Event("input")); } else t.addHeader("User-Agent", ${JSON.stringify(ua)});`;

test("saving the rules unchanged gives no error", { skip }, async () => {
  await open("en");
  assert.deepEqual(await saveRules("(c) => {}"), []);
});

test("the 100-rule limit is per map: 60 on :80 and 41 on :8100 save, 101 on :80 does not", { skip }, async () => {
  await open("en");
  assert.deepEqual(await saveRules(`(c) => { c.rules = [...${headerRules(80, 60)}, ...${headerRules(8100, 41)}]; }`), []);
  await open("en");
  const errors = await saveRules(`(c) => { c.rules = ${headerRules(80, 101)}; }`);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /100/);
});

test("the rule count shows each map against its own 100-rule limit", { skip }, async () => {
  await open("en");
  const count = await page(`return t.$("ruleCount").textContent;`);
  assert.match(count, /:80 5\/100/); // the sample has five rules on :80 ...
  assert.match(count, /:8100 1\/100/); // ... and the feature flag rule on :8100
});

for (const [lang, flag, canary] of [["en", "listener-flag :8100", "listener-canary :8080"], ["ja", "listener-flag :8100", "listener-canary :8080"]]) {
  test(`the diagram's listener follows the request's port (${lang})`, { skip }, async () => {
    await open(lang);
    await page(`t.preset("^(Feature flag \\\\(on\\\\)|機能フラグ \\\\(オン\\\\))$"); await t.send();`);
    assert.equal(await listenerLabel(), flag);
    await open(lang);
    const prediction = await page(`t.preset("^(Canary|カナリア)"); ${setUserAgent("agw-block-demo")} await t.send(); return t.prediction();`);
    assert.match(prediction, /403/);
    assert.equal(await listenerLabel(), canary);
    await open(lang);
    const p8140 = await page(`t.preset("port 8140|ポート 8140"); ${setUserAgent("agw-block-demo")} await t.send(); return t.prediction();`);
    assert.match(p8140, /403/);
    assert.equal(await listenerLabel(), "listener-affinity :8140");
  });
}

test("RE2 flags such as (?i) are accepted and matched; lookahead is still rejected", { skip }, async () => {
  await open("en");
  assert.deepEqual(await saveRules(pathRule("(?i)^/APP")), []);
  const summary = await page(`t.preset("^Default$"); t.set("path", "/app/home"); await t.send(); return t.summary();`);
  assert.match(summary, /pool-api-v2/);
  await open("en");
  const errors = await saveRules(pathRule("^/api(?!/v1)"));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /not supported by RE2/);
});

test("the other RE2 flags (?m) and (?s) are accepted too", { skip }, async () => {
  await open("en");
  assert.deepEqual(await saveRules(pathRule("(?m)^/app")), []);
  await open("en");
  assert.deepEqual(await saveRules(pathRule("(?is)^/APP")), []);
});

for (const [lang, text] of [
  ["en", "Round Robin sends requests to each healthy server in turn. It does not look at response time or open connections."],
  ["ja", "Round Robin は、正常なサーバーに順番に配ります。応答時間や接続数は見ません。"],
]) {
  test(`Round Robin is described as taking turns among healthy servers (${lang})`, { skip }, async () => {
    await open(lang);
    const prediction = await page(`t.preset("8120"); await t.send(); return t.prediction();`);
    assert.ok(prediction.includes(text), prediction);
  });
}

// The real gateway matches header values case-sensitively: X-Feature: NEW stays on flag off (checked 2026-11-26, #129).
test("header condition values are case-sensitive, as on the real gateway", { skip }, async () => {
  await open("en");
  const r = await page(`t.preset("^Feature flag \\\\(on\\\\)$"); await t.send(); const on = t.summary();
    for (const n of document.querySelectorAll("#headers input")) if (n.value === "new") { n.value = "NEW"; n.dispatchEvent(new Event("input")); }
    await t.send(); return { on, upper: t.summary() };`);
  assert.match(r.on, /pool-flag-on/);
  assert.match(r.upper, /pool-flag-off/);
});

// Regex conditions ignore case on the real gateway: when the template omits them, the gateway fills in
// ignoreCase: true and negate: false (checked 2026-11-30 with e2e.sh A6d/A6f/A6g, #149). Exact values stay
// case-sensitive (above), and so do query names and values.
const setHeader = (name, value) => `for (const n of document.querySelectorAll("#headers input")) if (n.value === "${name}") { const v = n.parentElement.querySelectorAll("input")[1]; v.value = "${value}"; v.dispatchEvent(new Event("input")); }`;
const regexCases = [
  ["Path regex ^/app(/.*)?$ matches /APP/home", `t.preset("^Default$"); t.set("path", "/APP/home"); t.addHeader("X-Tenant-Id", "customer-1");`, /pool-tenant/],
  ["Path regex ^/app(/.*)?$ matches /App/home", `t.preset("^Default$"); t.set("path", "/App/home"); t.addHeader("X-Tenant-Id", "customer-1");`, /pool-tenant/],
  ["Path regex ^/api/orders(/.*)?$ matches /API/ORDERS/1", `t.preset("^Default$"); t.set("path", "/API/ORDERS/1"); t.addHeader("X-Api-Version", "2");`, /pool-api-v2/],
  ["Header regex ^customer-[0-9]+$ matches CUSTOMER-1", `t.preset("^Default$"); t.set("path", "/app/home"); t.addHeader("X-Tenant-Id", "CUSTOMER-1");`, /pool-tenant/],
  ["User-Agent regex (iPhone|Android) matches (IPHONE)", `t.preset("^Default$"); t.set("path", "/app/home"); ${setHeader("User-Agent", "Mozilla/5.0 (IPHONE)")}`, /pool-mobile/],
  ["User-Agent regex (iPhone|Android) matches (iphone)", `t.preset("^Default$"); t.set("path", "/app/home"); ${setHeader("User-Agent", "Mozilla/5.0 (iphone)")}`, /pool-mobile/],
  ["exact query value campaign=SUMMER does not match summer", `t.preset("^Default$"); t.set("path", "/landing"); t.set("query", "campaign=SUMMER");`, /pool-web/],
  ["exact query name Campaign=summer does not match campaign", `t.preset("^Default$"); t.set("path", "/landing"); t.set("query", "Campaign=summer");`, /pool-web/],
];
for (const [name, setup, want] of regexCases) {
  test(`case handling as on the real gateway: ${name}`, { skip }, async () => {
    await open("en");
    const s = await page(`${setup} await t.send(); return t.summary();`);
    assert.match(s, want);
  });
}

// Regex condition options, as e2e.sh F saw them on the real gateway on 2026-12-01 (#152): ignoreCase: false
// compares case-sensitively; negate: true matches when the pattern does not, and also when the header or the
// query name is missing; negate applies after ignoreCase. The rules mirror F's temporary rules.
const optionRules = `(c) => { const r = (name, priority, cond) => ({ name, priority, conditions: [{ type: "Path", pattern: "^/" + name + "$" }, cond], target: { pool: "pool-api-v2" } });
  c.rules = [
    r("g-case", 1, { type: "Header", name: "X-G", pattern: "^abc$", ignoreCase: false }),
    r("g-neg", 2, { type: "Header", name: "X-G", pattern: "^abc$", negate: true }),
    r("g-negcs", 3, { type: "Header", name: "X-G", pattern: "^abc$", negate: true, ignoreCase: false }),
    r("g-negq", 4, { type: "QueryString", name: "g", pattern: "^abc$", negate: true }),
  ]; }`;
const optionCases = [
  ["F1a", "ignoreCase false: X-G abc matches", "/g-case", "abc", "", true],
  ["F1b", "ignoreCase false: X-G ABC does not match", "/g-case", "ABC", "", false],
  ["F2a", "negate: X-G xyz matches", "/g-neg", "xyz", "", true],
  ["F2b", "negate: X-G abc does not match", "/g-neg", "abc", "", false],
  ["F2c", "negate: X-G ABC does not match (ignoreCase default)", "/g-neg", "ABC", "", false],
  ["F2d", "negate: no X-G header matches", "/g-neg", null, "", true],
  ["F3a", "negate + ignoreCase false: X-G ABC matches", "/g-negcs", "ABC", "", true],
  ["F3b", "negate + ignoreCase false: X-G abc does not match", "/g-negcs", "abc", "", false],
  ["F4a", "negate query: g=xyz matches", "/g-negq", null, "g=xyz", true],
  ["F4b", "negate query: g=abc does not match", "/g-negq", null, "g=abc", false],
  ["F4c", "negate query: no g matches", "/g-negq", null, "", true],
];
for (const [id, name, reqPath, header, query, matched] of optionCases) {
  test(`regex options as on the real gateway (${id}): ${name}`, { skip }, async () => {
    await open("en");
    assert.deepEqual(await saveRules(optionRules), []);
    const s = await page(`t.preset("^Default$"); t.set("path", ${JSON.stringify(reqPath)}); t.set("query", ${JSON.stringify(query)});
      ${header === null ? "" : `t.addHeader("X-G", ${JSON.stringify(header)});`} await t.send(); return t.summary();`);
    assert.match(s, matched ? /pool-api-v2/ : /pool-web/);
  });
}

test("ignoreCase / negate are accepted only as booleans on regex conditions", { skip }, async () => {
  await open("en");
  const onValues = await saveRules(`(c) => { c.rules = [{ name: "v", priority: 1, conditions: [{ type: "Header", name: "X-G", values: ["abc"], negate: true }], target: { pool: "pool-web" } }]; }`);
  assert.equal(onValues.length, 1, onValues.join("\n"));
  assert.match(onValues[0], /negate/);
  await open("en");
  const notBool = await saveRules(`(c) => { c.rules = [{ name: "p", priority: 1, conditions: [{ type: "Header", name: "X-G", pattern: "^abc$", ignoreCase: "no" }], target: { pool: "pool-web" } }]; }`);
  assert.equal(notBool.length, 1, notBool.join("\n"));
  assert.match(notBool[0], /ignoreCase/);
});

test("the rule list shows negate and ignoreCase false", { skip }, async () => {
  await open("en");
  assert.deepEqual(await saveRules(optionRules), []);
  const text = await page(`return t.$("rules").textContent;`);
  assert.match(text, /Header\[X-G\] !~ \/\^abc\$\//);
  assert.match(text, /Header\[X-G\] ~ \/\^abc\$\/ \(case-sensitive\)/);
});

test("ignoreCase / negate survive saving and reopening the rules", { skip }, async () => {
  await open("en");
  assert.deepEqual(await saveRules(optionRules), []);
  const conds = await page(`t.$("editJson").click(); const c = JSON.parse(t.$("jsonText").value); document.querySelector("dialog[open]")?.close();
    return c.rules.find((r) => r.name === "g-negcs").conditions[1];`);
  assert.equal(conds.negate, true);
  assert.equal(conds.ignoreCase, false);
});

// The build guide and the e2e FAQ must fit a phone screen: nothing, not even a table of long error names,
// may be wider than it (#137).
for (const file of ["agw-advanced-routing-demo-guide.html", "agw-advanced-routing-demo-guide_ja.html",
                    "agw-e2e-faq.html", "agw-e2e-faq_ja.html"]) {
  test(`the page fits a phone screen (${file})`, { skip }, async () => {
    const url = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "docs", file)).href;
    await cdp("Emulation.setDeviceMetricsOverride", { width: 320, height: 640, deviceScaleFactor: 1, mobile: true });
    try {
      await cdp("Page.navigate", { url: `${url}?lang=${file.includes("_ja") ? "ja" : "en"}` });
      await sleep(800);
      const wide = await evaluate(`[...document.querySelectorAll("main *")]
        .filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
        .filter((e) => !e.closest("pre, svg")).map((e) => e.closest("section")?.id + " " + e.tagName).slice(0, 5)`);
      assert.deepEqual(wide, []);
    } finally {
      await cdp("Emulation.clearDeviceMetricsOverride");
    }
  });
}

// The e2e FAQ draws its figures (docs/e2e-figures.js): a route in the simulator's style, the checked route colored,
// and a request / expected / actual table under it.
const FAQ = (f) => pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "docs", f)).href;
async function figures(file, lang) {
  await cdp("Page.navigate", { url: `${FAQ(file)}?lang=${lang}` });
  await sleep(800);
  return evaluate(`[...document.querySelectorAll("figure.e2e-fig")].map((f) => ({
    id: f.dataset.fig, title: f.querySelector("svg title")?.textContent || "",
    hit: f.querySelectorAll('[data-hit="true"]').length, temp: f.querySelectorAll("[data-temp]").length,
    removed: f.querySelectorAll("[data-removed]").length, rows: f.querySelectorAll("tbody tr").length,
    fill: f.querySelector('[data-hit="true"][data-kind="srv"] rect')?.getAttribute("fill") }))`);
}
for (const [file, lang] of [["agw-e2e-faq.html", "en"], ["agw-e2e-faq_ja.html", "ja"]]) {
  test(`the FAQ draws the F figure (${lang})`, { skip }, async () => {
    const g = (await figures(file, lang)).find((f) => f.id === "matcher");
    assert.ok(g, "no matcher figure");
    assert.equal(g.temp, 4);
    assert.equal(g.rows, 11);
    assert.equal(g.fill, "#1d4ed8");
    assert.ok(g.hit >= 4);
    assert.match(g.title, lang === "ja" ? /[ぁ-んァ-ン一-龠]/ : /^[\x00-\x7F]+$/);
  });
  test(`the FAQ draws five figures in page order (${lang})`, { skip }, async () => {
    const f = await figures(file, lang);
    assert.deepEqual(f.map((x) => x.id), ["restore", "cli", "inflight", "affinity", "matcher"]);
    for (const x of f) assert.ok(x.title && x.hit > 0 && x.rows > 0, x.id);
    const by = Object.fromEntries(f.map((x) => [x.id, x]));
    assert.equal(by.inflight.temp, 2);
    assert.equal(by.affinity.temp, 1);
    assert.equal(by.cli.removed, 3);
    assert.equal(by.restore.rows, 4);
    assert.equal(by.affinity.rows, 3);
  });
}
test("en and ja figures have the same rows", { skip }, async () => {
  const en = await figures("agw-e2e-faq.html", "en"), ja = await figures("agw-e2e-faq_ja.html", "ja");
  assert.deepEqual(en.map((x) => [x.id, x.rows, x.hit]), ja.map((x) => [x.id, x.rows, x.hit]));
});

for (const [lang, re] of [["en", /pool-web › srv-web 90% \/ pool-canary › srv-canary 10%/], ["ja", /pool-web › srv-web 90% \/ pool-canary › srv-canary 10%/]]) {
  test(`the weighted prediction names pool › server (${lang})`, { skip }, async () => {
    await open(lang);
    const r = await page(`t.preset("port 8080|ポート 8080"); await t.send(); return t.summary();`);
    assert.match(r, re);
  });
}

test("on 8080 the route lights both weighted pools and their servers", { skip }, async () => {
  await open("en");
  await page(`t.preset("port 8080"); await t.send();`);
  assert.deepEqual([...await hitIds()].sort(), ["pool-canary", "pool-web", "rule-canary", "srv-canary", "srv-web"]);
});

test("on 8090 the route lights Primary only", { skip }, async () => {
  await open("en");
  await page(`t.preset("port 8090"); await t.send();`);
  assert.deepEqual([...await hitIds()].sort(), ["pool-primary", "rule-priority", "srv-primary"]);
});

test("a WAF block lights no rule, pool, server, or redirect", { skip }, async () => {
  await open("en");
  const prediction = await page(`t.preset("^WAF block$"); await t.send(); return t.prediction();`);
  assert.match(prediction, /403/);
  assert.deepEqual([...await hitIds()], []);
});

test("the answering-backend heading says pool › server in both languages", { skip }, async () => {
  for (const [lang, want, gone] of [["en", "Pool › server that answered this request", "Backend pool that answered"], ["ja", "この応答を返したプール › サーバー", "バックエンド プール"]]) {
    await open(lang);
    await page(`t.preset("^(Tenant|テナント)$"); await t.send();`);
    const out = await page(`return t.prediction();`);
    assert.ok(out.includes(want), `${lang}: ${out}`);
    assert.ok(!out.includes(gone), `${lang} still has ${gone}`);
  }
});

test("the simulator's guide, FAQ and slide links preserve its language", { skip }, async () => {
  for (const lang of ["en", "ja"]) {
    await open(lang);
    const suffix = lang === "ja" ? "_ja" : "";
    assert.deepEqual(await evaluate(`["guideLink", "faqLink", "slidesLink"].map(id => document.getElementById(id)?.getAttribute("href"))`), [
      `docs/agw-advanced-routing-demo-guide${suffix}.html?lang=${lang}`,
      `docs/agw-e2e-faq${suffix}.html?lang=${lang}`,
      `docs/agw-ignite-2026-slides${suffix}.html?lang=${lang}`,
    ]);
    assert.equal(await evaluate(`document.getElementById("slidesLink").textContent`), lang === "ja" ? "スライド" : "Slides");
  }
});

async function openSlides(lang = "en", hash = "") {
  const file = `agw-ignite-2026-slides${lang === "ja" ? "_ja" : ""}.html`;
  const url = new URL(`docs/${file}`, new URL("../", import.meta.url));
  url.search = `lang=${lang}`;
  url.hash = hash;
  await cdp("Page.navigate", { url: url.href });
  for (let i = 0; i < 50; i++) {
    if (await evaluate(`!!document.querySelector(".slide.is-active")`)) return;
    await sleep(50);
  }
  assert.fail("slides did not initialize");
}

async function slideKey(key, code = key) {
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key, code });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code });
}

for (const lang of ["en", "ja"]) {
  test(`slides: navigation, staged diagrams, language links and history (${lang})`, { skip }, async () => {
    await openSlides(lang, "request-flow");
    const initial = await evaluate(`({
      count: document.querySelectorAll(".slide").length,
      active: document.querySelector(".slide.is-active").id,
      visible: [...document.querySelectorAll(".slide")].filter(s => !s.hidden).length,
      steps: document.querySelectorAll(".slide.is-active .is-pending").length
    })`);
    assert.equal(initial.count, 16);
    assert.equal(initial.active, "request-flow");
    assert.equal(initial.visible, 1);
    assert.ok(initial.steps > 0);
    await slideKey("ArrowRight");
    assert.equal(await evaluate(`document.querySelectorAll(".slide.is-active .is-pending").length`), initial.steps - 1);
    assert.equal(await evaluate(`location.hash`), "#request-flow");
    await slideKey("ArrowLeft");
    assert.equal(await evaluate(`document.querySelectorAll(".slide.is-active .is-pending").length`), initial.steps);
    await evaluate(`document.getElementById("slide-picker").value = "cookie-affinity"; document.getElementById("slide-picker").dispatchEvent(new Event("change"))`);
    assert.equal(await evaluate(`location.hash`), "#cookie-affinity");
    assert.equal(await evaluate(`new URL(document.getElementById("language-link").href).hash`), "#cookie-affinity");
    await evaluate(`history.back()`);
    for (let i = 0; i < 30 && await evaluate(`document.querySelector(".slide.is-active").id`) !== "request-flow"; i++) await sleep(30);
    assert.equal(await evaluate(`document.querySelector(".slide.is-active").id`), "request-flow");
    await slideKey("End");
    assert.equal(await evaluate(`document.querySelector(".slide.is-active").id`), "takeaways");
    assert.equal(await evaluate(`document.getElementById("next-slide").disabled`), true);
    await slideKey("Home");
    assert.equal(await evaluate(`document.querySelector(".slide.is-active").id`), "overview");
    assert.equal(await evaluate(`document.getElementById("previous-slide").disabled`), true);
    await evaluate(`document.getElementById("next-slide").click()`);
    assert.equal(await evaluate(`document.querySelector(".slide.is-active").id`), "announcements");
  });
}

test("slides: print includes every slide and reveal; mobile controls stay within the viewport", { skip }, async () => {
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await openSlides("ja", "cookie-affinity");
  assert.ok(await evaluate(`document.querySelector(".slide.is-active").textContent.includes("0:100")`));
  assert.equal(await evaluate(`getComputedStyle(document.querySelector(".slide.is-active [data-reveal]")).transitionDuration`), "0s");
  await cdp("Emulation.setEmulatedMedia", { media: "print" });
  const printed = await evaluate(`({
    slides: [...document.querySelectorAll(".slide")].filter(s => getComputedStyle(s).display !== "none").length,
    pending: [...document.querySelectorAll(".is-pending")].map(s => ({ slide: s.closest(".slide").id, opacity: getComputedStyle(s).opacity, visibility: getComputedStyle(s).visibility, transition: getComputedStyle(s).transition })).filter(s => s.visibility === "hidden" || s.opacity !== "1"),
    controls: getComputedStyle(document.querySelector(".controls")).display
  })`);
  assert.equal(printed.slides, 16);
  assert.deepEqual(printed.pending, []);
  assert.equal(printed.controls, "none");
  await cdp("Emulation.setEmulatedMedia", { media: "screen" });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 1, mobile: false });
  try {
    assert.ok(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), "mobile page overflows");
    assert.ok(await evaluate(`(() => { const r = document.querySelector(".controls").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()`));
    // Native select arrows change options on Linux; isolate the presentation's shortcut handler.
    const pickerKey = await evaluate(`(() => {
      const picker = document.getElementById("slide-picker");
      picker.focus();
      const event = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
      picker.dispatchEvent(event);
      return { active: document.querySelector(".slide.is-active").id, prevented: event.defaultPrevented };
    })()`);
    assert.deepEqual(pickerKey, { active: "cookie-affinity", prevented: false }, "picker keys must not trigger presentation shortcuts");
  } finally {
    await cdp("Emulation.clearDeviceMetricsOverride");
    await cdp("Emulation.setEmulatedMedia", { media: "", features: [] });
  }
});

test("slides: invalid hashes recover and translated pages have matching anchors and working source links", { skip }, async () => {
  await openSlides("en", "missing-slide");
  assert.equal(await evaluate(`document.querySelector(".slide.is-active").id`), "overview");
  const en = await evaluate(`[...document.querySelectorAll(".slide")].map(s => s.id)`);
  await openSlides("ja");
  assert.deepEqual(await evaluate(`[...document.querySelectorAll(".slide")].map(s => s.id)`), en);
  const links = await evaluate(`[...document.querySelectorAll(".source a, .resource-link")].map(a => a.href)`);
  assert.ok(links.length >= 16);
  for (const link of links) {
    const url = new URL(link);
    if (url.protocol !== "file:") continue;
    const html = readFileSync(fileURLToPath(url), "utf8");
    if (url.hash) assert.ok(html.includes(`id="${url.hash.slice(1)}"`), `missing target: ${link}`);
  }
});

test("slides: every desktop slide fits on screen and keyboard navigation works after a button click", { skip }, async () => {
  for (const lang of ["en", "ja"]) {
    await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    try {
      await openSlides(lang);
      const overflow = await evaluate(`(() => {
        const picker = document.getElementById("slide-picker"), bad = [];
        for (const option of picker.options) {
          picker.value = option.value; picker.dispatchEvent(new Event("change"));
          const slide = document.querySelector(".slide.is-active"), rect = slide.getBoundingClientRect();
          const controls = document.querySelector(".controls").getBoundingClientRect();
          if (slide.scrollHeight > slide.clientHeight + 1 || rect.bottom > controls.top || controls.bottom > innerHeight)
            bad.push({ id: slide.id, height: slide.clientHeight, content: slide.scrollHeight, bottom: rect.bottom, controls: controls.top });
        }
        return bad;
      })()`);
      assert.deepEqual(overflow, [], lang);
      await slideKey("Home");
      await evaluate(`document.getElementById("next-slide").focus(); document.getElementById("next-slide").click()`);
      await slideKey("ArrowRight");
      assert.equal(await evaluate(`document.querySelector(".slide.is-active").id`), "request-flow");
    } finally {
      await cdp("Emulation.clearDeviceMetricsOverride");
    }
  }
});

test("slides: print calls the browser and denied fullscreen requests show a usable fallback", { skip }, async () => {
  await openSlides("en");
  await evaluate(`window.__prints = 0; window.__fullscreenRequests = 0;
    window.print = () => window.__prints++;
    document.documentElement.requestFullscreen = async () => { window.__fullscreenRequests++; throw new TypeError("not granted"); };
    document.getElementById("print-slides").click();
    document.getElementById("fullscreen").click();`);
  assert.equal(await evaluate(`window.__prints`), 1);
  assert.equal(await evaluate(`window.__fullscreenRequests`), 1);
  assert.match(await evaluate(`document.getElementById("position").textContent`), /not allowed.*browser's full-screen command/);
  await slideKey("f", "KeyF");
  assert.equal(await evaluate(`window.__fullscreenRequests`), 2);
});

test("slides: both languages use the guide's paper background, serif headings and note palette", { skip }, async () => {
  const url = new URL("../docs/agw-advanced-routing-demo-guide.html?lang=en", import.meta.url);
  await cdp("Page.navigate", { url: url.href });
  await sleep(300);
  const theme = await evaluate(`({
    background: getComputedStyle(document.body).backgroundColor,
    heading: getComputedStyle(document.querySelector("h1")).fontFamily,
    note: getComputedStyle(document.querySelector(".note")).backgroundColor
  })`);
  for (const lang of ["en", "ja"]) {
    await openSlides(lang);
    assert.deepEqual(await evaluate(`({
      background: getComputedStyle(document.body).backgroundColor,
      heading: getComputedStyle(document.querySelector("h1")).fontFamily,
      note: getComputedStyle(document.querySelector(".takeaway")).backgroundColor
    })`), theme);
    assert.equal(await evaluate(`getComputedStyle(document.documentElement).colorScheme`), "light");
  }
});

test("no JavaScript errors", { skip }, () => {
  assert.deepEqual(pageErrors, []);
});
