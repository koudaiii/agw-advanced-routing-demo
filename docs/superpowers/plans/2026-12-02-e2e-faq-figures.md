# Figures in the e2e FAQ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Five figures (D, E, F, G, CLI incident) in the e2e FAQ, en/ja, each a simulator-style route diagram with the checked route colored and a "request / expected / actual" table under it.

**Architecture:** `docs/e2e-figures.js` holds a small SVG renderer and five figure specs; each FAQ page has `<figure class="e2e-fig" data-fig="…">` placeholders that the script fills on load, picking text by `<html lang>`. The Pages build copies the script.

**Tech Stack:** plain browser JS (no dependencies), static HTML, node:test with headless Chrome over CDP (existing helpers in `tests/simulator.test.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-02-e2e-faq-figures-design.md`

## Global Constraints
- No change to `e2e.sh`, the simulator, `main.bicep`; facts only from the FAQ / README as merged on 2026-12-02. No new numbers (D: "PASS, within 10 points; 0 failed").
- Look from the simulator: stages client → listener → WAF → rules → pools → servers; rx 8 boxes; checked route 3 px lines and 2.5 px borders in the reached server's color; that server filled with its color, white text; VMs as dashed boxes. Server colors from `backend/pools.conf` / `pools-canary.conf`.
- Temporary items: dashed border `#a4614f`, label "temporary" / 「一時」. Removed settings (CLI): struck through with × in the error color.
- en and ja pages change together; Japanese follows the repository's existing style.
- Script changes are test-first; whole suite after: `node --test backend/server.test.js tests/simulator.test.mjs tests/docs.test.mjs tests/pools-conf.test.mjs`.
- Pages must still fit 320 px (existing test); the SVG sits in a horizontal scroll wrapper.

## Review Focus
- A figure that contradicts the FAQ text next to it (server names, counts, dates).
- The script loaded before the placeholders exist, or loaded twice: figures missing or duplicated (`defer`; render is idempotent).
- A wide figure making the whole page scroll sideways at 320 px (wrapper, not the page, scrolls).
- A Japanese page showing English figure text, or the reverse (chosen by `document.documentElement.lang`).
- The published site missing `e2e-figures.js` (figures silently absent on Pages).

---

### Task 1: Renderer, the G figure, pages and build

**Files:**
- Create: `docs/e2e-figures.js`
- Modify: `docs/agw-e2e-faq.html`, `docs/agw-e2e-faq_ja.html` (style, `<script src="e2e-figures.js" defer>`, placeholder in `#matcher`, remove the G table that the figure's table replaces), `.github/pages/build.sh` (copy the script)
- Test: `tests/simulator.test.mjs` (after the phone-width tests)

**Interfaces:**
- Produces: `window.E2EFigures = { specs, render(figure: HTMLElement, lang: "en"|"ja") }`; on DOMContentLoaded, `render` runs for each `figure.e2e-fig[data-fig]` (idempotent: replaces previous content). Spec shape: `{ id, title:{en,ja}, caption:{en,ja}, w, h, color, groups:[{x,y,w,h,label}], boxes:[{id,x,y,w,h,label,sub?,kind:"stage"|"rule"|"pool"|"srv",temp?,removed?,hit?}], lines:[{from,to,hit?}], axis?, table:{head:[{en,ja}×3], rows:[[cell,cell,cell]]} }` where a text is a string or `{en,ja}`.
- Rendered DOM: `<div class="fig-scroll"><svg role="img"><title>…</title>…</svg></div><table class="fig-table">…</table><figcaption>`; each box is `<g data-id data-kind data-hit="true|false" data-temp? data-removed?>` whose `<rect>` carries `fill` (the server color when a hit `srv`).

- [ ] **Step 1: Write the failing tests**

```js
const FAQ = (f) => pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "docs", f)).href;
async function figures(file, lang) {
  await cdp("Page.navigate", { url: `${FAQ(file)}?lang=${lang}` }); await sleep(800);
  return evaluate(`[...document.querySelectorAll("figure.e2e-fig")].map((f) => ({
    id: f.dataset.fig, title: f.querySelector("svg title")?.textContent || "",
    hit: f.querySelectorAll('[data-hit="true"]').length, temp: f.querySelectorAll("[data-temp]").length,
    removed: f.querySelectorAll("[data-removed]").length, rows: f.querySelectorAll("tbody tr").length,
    fill: f.querySelector('[data-hit="true"][data-kind="srv"] rect')?.getAttribute("fill") }))`);
}
for (const [file, lang] of [["agw-e2e-faq.html", "en"], ["agw-e2e-faq_ja.html", "ja"]])
  test(`the FAQ draws the G figure (${lang})`, { skip }, async () => {
    const g = (await figures(file, lang)).find((f) => f.id === "matcher");
    assert.ok(g, "no matcher figure");
    assert.equal(g.temp, 4); assert.equal(g.rows, 11); assert.equal(g.fill, "#1d4ed8"); assert.ok(g.hit >= 4);
    assert.match(g.title, lang === "ja" ? /[ぁ-んァ-ン一-龠]/ : /^[\x00-\x7F]+$/);
  });
```

- [ ] **Step 2: Run** `node --test --test-name-pattern="G figure" tests/simulator.test.mjs` — Expected: FAIL ("no matcher figure").

- [ ] **Step 3: Implement** `docs/e2e-figures.js` (renderer + `matcher` spec per the spec table: `:80` → WAF → `advancedRoutingMap1` with temporary `g-case`/`g-neg`/`g-negcs`/`g-negq`, "existing rules…", default → `pool-api-v2`/`pool-web` → `srv-api-v2`/`srv-web` in VM 1; colored route `/g-neg` without `X-G`; table rows G1a–G4c with expected per option meaning, "not stated in the docs" / 「資料に記載なし」 for G2d and G4c, actual = server, 2026-12-01). Add the placeholder and styles (`.fig-scroll{overflow-x:auto}`, svg `min-inline-size:720px`) to both pages; remove the old G table; copy the script in `build.sh`.

- [ ] **Step 4: Run** the same test — Expected: PASS. Then `bash .github/pages/build.sh <scratch>/site && test -f <scratch>/site/e2e-figures.js` — Expected: exit 0.

- [ ] **Step 5: Commit** `git add docs/e2e-figures.js docs/agw-e2e-faq*.html .github/pages/build.sh tests/simulator.test.mjs && git commit -m "e2e FAQ: G figure (route + expected/actual), shared figure script"`

### Task 2: The other four figures

**Files:** Modify `docs/e2e-figures.js`, both FAQ pages (placeholders in `#restore`, `#inflight`, `#affinity`, `#cli`, each after the section's first paragraph), `tests/simulator.test.mjs`.

**Interfaces:** Consumes the renderer and spec shape from Task 1; adds `axis: [{t, label}]` (time axis drawn under the diagram) used by `inflight`.

- [ ] **Step 1: Write the failing tests**

```js
for (const [file, lang] of [["agw-e2e-faq.html", "en"], ["agw-e2e-faq_ja.html", "ja"]])
  test(`the FAQ draws five figures in page order (${lang})`, { skip }, async () => {
    const f = await figures(file, lang);
    assert.deepEqual(f.map((x) => x.id), ["restore", "inflight", "affinity", "matcher", "cli"]);
    for (const x of f) { assert.ok(x.title && x.hit > 0 && x.rows > 0, x.id); }
    const by = Object.fromEntries(f.map((x) => [x.id, x]));
    assert.equal(by.inflight.temp, 2); assert.equal(by.affinity.temp, 1); assert.equal(by.cli.removed, 3);
    assert.equal(by.restore.rows, 4); assert.equal(by.affinity.rows, 3);
  });
test("en and ja figures have the same rows", { skip }, async () => {
  const en = await figures("agw-e2e-faq.html", "en"), ja = await figures("agw-e2e-faq_ja.html", "ja");
  assert.deepEqual(en.map((x) => [x.id, x.rows, x.hit]), ja.map((x) => [x.id, x.rows, x.hit]));
});
```

- [ ] **Step 2: Run** `node --test --test-name-pattern="five figures|same rows" tests/simulator.test.mjs` — Expected: FAIL (ids `["matcher"]`).

- [ ] **Step 3: Implement** the four specs from the spec table: `restore` (rows 70:30, 50:50, 0:100, 90:10; route colored in `srv-canary` color from `pools-canary.conf`), `inflight` (temporary `srv-slow-web` VM 1 / `srv-slow-canary` VM 2; axis: PUT start, ~12 s idle closed, ~18 s last in-flight response; rows idle / in-flight), `affinity` (temporary affinity on `hs-pool-web`; X → `srv-web`; rows 10:90 X, 10:90 no cookie, 0:100 X), `cli` (removed: canary weights, priority pools, Least Connections; :8080 after update → `srv-canary`; rows per port). Add the placeholders.

- [ ] **Step 4: Run** the whole suite — Expected: all pass, including the four phone-width tests.

- [ ] **Step 5: Look at it:** screenshot both FAQ pages at 1280 px (headless Chrome, as in the README screenshots) and show the user in the visual companion before committing.

- [ ] **Step 6: Commit** `git commit -am "e2e FAQ: D, E, F and CLI figures"`; push; PR. Merge only when the user says so.
