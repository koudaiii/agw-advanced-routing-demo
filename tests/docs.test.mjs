// Checks that every heading in the published docs pages has a self-link, so a reader can copy a URL
// to that heading, and that the English and Japanese pages use the same anchors (the language switch
// keeps location.hash, so a link to #agw-2 must reach the same heading in both languages).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const pairs = [
  ["docs/agw-advanced-routing-demo-guide.html", "docs/agw-advanced-routing-demo-guide_ja.html"],
  ["docs/agw-ignite-2026-announcements.html", "docs/agw-ignite-2026-announcements_ja.html"],
  ["docs/agw-e2e-faq.html", "docs/agw-e2e-faq_ja.html"],
];

function headings(file) {
  const html = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const list = [...html.matchAll(/<h([1-4])([^>]*)>([\s\S]*?)<\/h\1>/g)].map((m) => {
    const link = m[3].match(/<a\s+class="hlink"\s+href="#([^"]+)"[^>]*>/);
    return { level: m[1], text: m[3].replace(/<[^>]+>/g, "").trim(), target: link && link[1] };
  });
  return { ids, list };
}

for (const pair of pairs) {
  for (const file of pair) {
    test(`${file}: every h1-h4 links to an id on the page`, () => {
      const { ids, list } = headings(file);
      assert.ok(list.length > 0);
      for (const h of list) {
        assert.ok(h.target, `h${h.level} "${h.text}" has no self-link`);
        assert.ok(ids.includes(h.target), `h${h.level} "${h.text}" links to missing #${h.target}`);
      }
    });

    test(`${file}: ids are unique`, () => {
      const { ids } = headings(file);
      const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
      assert.deepEqual(dup, []);
    });

    test(`${file}: links to the presentation in the same language`, () => {
      const lang = file.endsWith("_ja.html") ? "ja" : "en";
      const suffix = lang === "ja" ? "_ja" : "";
      const html = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      assert.ok(html.includes(`href="agw-ignite-2026-slides${suffix}.html?lang=${lang}"`));
    });
  }

  test(`${pair[0]} and its Japanese page use the same heading anchors`, () => {
    const en = headings(pair[0]).list.map((h) => `h${h.level}#${h.target}`);
    const ja = headings(pair[1]).list.map((h) => `h${h.level}#${h.target}`);
    assert.deepEqual(ja, en);
  });
}

// Every file the Pages build publishes from docs/ must trigger the Pages workflow, or a change to it never reaches
// the site (the e2e FAQ and its figure script were missing from the filter).
test("the Pages workflow runs when any published docs file changes", () => {
  const build = readFileSync(new URL("../.github/pages/build.sh", import.meta.url), "utf8");
  const workflow = readFileSync(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  const loop = build.match(/for f in ([\s\S]*?); do/)[1].split(/[\s\\]+/).filter(Boolean).map((f) => `docs/${f}`);
  const copied = [...build.matchAll(/^cp (docs\/\S+)/gm)].map((m) => m[1]);
  const paths = [...workflow.matchAll(/^\s+- (\S+)$/gm)].map((m) => m[1]);
  for (const f of [...loop, ...copied]) assert.ok(paths.includes(f), `${f} is published but not in pages.yml paths`);
});

// The site publishes the simulator next to the docs, and every link between them stays inside the site.
test("the Pages build publishes the simulator and links to it within the site", () => {
  const out = mkdtempSync(join(tmpdir(), "pages-"));
  execFileSync("bash", [".github/pages/build.sh", out], { cwd: new URL("..", import.meta.url), stdio: "ignore" });
  const sim = readFileSync(join(out, "agw-routing-simulator.html"), "utf8");
  for (const f of ["agw-advanced-routing-demo-guide.html", "agw-advanced-routing-demo-guide_ja.html"]) {
    const page = readFileSync(join(out, f), "utf8");
    assert.match(page, /href="agw-routing-simulator\.html\?lang=(en|ja)"/, f);
    assert.doesNotMatch(page, /github\.com\/[^"]*\/blob\/main\/agw-routing-simulator\.html/, f);
  }
  for (const f of readdirSync(out).filter((f) => f.endsWith(".html"))) {
    assert.doesNotMatch(readFileSync(join(out, f), "utf8"), /href="https:\/\/koudaiii\.com\/agw-advanced-routing-demo/, `${f} links to its own site by absolute URL`);
  }
  assert.equal(readFileSync(join(out, "index.html"), "utf8"), sim, "the top page is the simulator");
  assert.doesNotMatch(sim, /"docs\//);
  assert.match(sim, /href="agw-e2e-faq\.html\?lang=en"/);
  assert.match(sim, /href="agw-ignite-2026-slides\.html\?lang=en"/);
  const workflow = readFileSync(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  assert.match(workflow, /^\s+- agw-routing-simulator\.html$/m);
});

test("the Pages build publishes both slide decks and their local assets", () => {
  const out = mkdtempSync(join(tmpdir(), "pages-slides-"));
  try {
    execFileSync("bash", [".github/pages/build.sh", out], { cwd: new URL("..", import.meta.url), stdio: "ignore" });
    for (const suffix of ["", "_ja"]) {
      const name = `agw-ignite-2026-slides${suffix}.html`;
      const html = readFileSync(join(out, name), "utf8");
      assert.match(html, /href="ignite-slides\.css"/);
      assert.match(html, /src="ignite-slides\.js"/);
      assert.match(html, /data-simulator="agw-routing-simulator\.html"/);
      assert.equal(html, readFileSync(new URL(`../docs/${name}`, import.meta.url), "utf8").replace("../agw-routing-simulator.html", "agw-routing-simulator.html"));
    }
    for (const asset of ["ignite-slides.css", "ignite-slides.js"]) {
      assert.equal(readFileSync(join(out, asset), "utf8"), readFileSync(new URL(`../docs/${asset}`, import.meta.url), "utf8"));
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

// The figure specs (docs/e2e-figures.js) must not claim more than the FAQ says.
function figureSpecs() {
  const src = readFileSync(new URL("../docs/e2e-figures.js", import.meta.url), "utf8");
  const window = {}, document = { readyState: "complete", querySelectorAll: () => [], documentElement: { lang: "en" } };
  new Function("window", "document", src)(window, document);
  return window.E2EFigures.specs;
}
test("the E time axis has no 20 s timeout counted from the PUT", () => {
  const labels = figureSpecs().inflight.axis.marks.map((m) => `${m.t} ${m.label.en} ${m.label.ja}`);
  assert.ok(!labels.some((l) => /timeout|タイムアウト/.test(l)), labels.join(" / "));
});
test("the D figure's 0:100 row expects only what D2 checks", () => {
  const row = figureSpecs().restore.table.rows.find((r) => r[0] === "0:100");
  assert.match(row[1].en, /±10 points/);
  assert.match(row[1].ja, /±10 ポイント/);
});
