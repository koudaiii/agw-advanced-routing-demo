// Checks that every heading in the published docs pages has a self-link, so a reader can copy a URL
// to that heading, and that the English and Japanese pages use the same anchors (the language switch
// keeps location.hash, so a link to #agw-2 must reach the same heading in both languages).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pairs = [
  ["docs/agw-advanced-routing-demo-guide.html", "docs/agw-advanced-routing-demo-guide_ja.html"],
  ["docs/agw-ignite-2026-announcements.html", "docs/agw-ignite-2026-announcements_ja.html"],
  ["docs/agw-e2e-faq.html", "docs/agw-e2e-faq_ja.html"],
];

function headings(file) {
  const html = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const list = [...html.matchAll(/<h([1-4])([^>]*)>([\s\S]*?)<\/h\1>/g)].map((m) => {
    const link = m[3].match(/<a class="hlink" href="#([^"]+)"[^>]*>/);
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
  }

  test(`${pair[0]} and its Japanese page use the same heading anchors`, () => {
    const en = headings(pair[0]).list.map((h) => `h${h.level}#${h.target}`);
    const ja = headings(pair[1]).list.map((h) => `h${h.level}#${h.target}`);
    assert.deepEqual(ja, en);
  });
}
