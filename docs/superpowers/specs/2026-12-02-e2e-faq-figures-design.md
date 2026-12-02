# Figures in the e2e FAQ: design

## Intent
The e2e FAQ (`docs/agw-e2e-faq.html` / `_ja.html`) explains in tables and text what `e2e.sh` checked on the
real gateway. The user wants the notable checks to be visual: **which scene** (what was set up, often a
customized environment), **what was expected**, and **what actually happened**. Because the checks change the
environment (temporary rules, slow servers, affinity), the figure should use the simulator's way of drawing a
route so a reader who knows the simulator sees at once what was added and where the request went.

## Goals
- One figure for each of five FAQ items: G (`#matcher`), F (`#affinity`), E (`#inflight`), the CLI incident
  (`#cli`), and D (`#restore`).
- Layout A (chosen by the user on 2026-12-02 from three mockups): one route diagram per item, the checked route
  colored, then a table "request / expected / actual" under it.
- Same figures in English and Japanese, from one source.

## Non-goals
- No change to `e2e.sh`, the simulator, or what the FAQ says; the figures restate results already in the FAQ /
  README. No new numbers: where the docs give no exact count, the figure says what they say (for example "PASS,
  within 10 points").
- No figures for the other FAQ items (8140 cookie table, home-network drops).
- No figures in the build guide or the README.

## Anti-goals
- A figure that disagrees with the text next to it, or with the simulator's colors and shapes.
- A page that scrolls sideways on a phone (the existing 320 px test must still pass).

## Approaches
1. **Shared script draws the figures (chosen).** `docs/e2e-figures.js` holds a small SVG drawing function in
   the simulator's style and the five figure specs (boxes, lines, colored route, table rows, en/ja text). Each
   FAQ page has `<figure class="e2e-fig" data-fig="<id>">` where the figure goes; the script fills it on load,
   choosing text by `<html lang>`. Pros: en/ja cannot drift, one look for all five, close to the simulator.
   Cons: no figure without JavaScript (the existing tables still carry the content); the Pages build must copy
   the file.
2. Node script generates static SVG into the HTML between markers, with a test that the output is current.
   No runtime JS, but one more build step and large HTML diffs.
3. Hand-written inline SVG. Simplest, but ten figures to keep in sync by hand.

## Design
### Look (from the simulator)
- Stages left to right: client → listener (port) → WAF → map rules → pools → servers; servers inside dashed VM
  boxes (VM 1 192.168.1.10, VM 2 192.168.1.11).
- Boxes rx 8, card background, 1.5 px `--line` strokes. The checked route: lines 3 px and box borders 2.5 px in
  the color of the server it reached; that server's box filled with that color and white text. Server colors
  from `backend/pools.conf` / `pools-canary.conf` (for example `srv-api-v2` #1d4ed8, `srv-web` #334155).
- Things the check added or changed for a while: dashed border in `--accent-hi` (#a4614f) with a label
  "temporary" / 「一時」. Things removed (CLI incident): the setting struck through with a × in the error color.
- Text 12 px sans, names in monospace. Each SVG has `<title>` / `<desc>` (role="img") giving the scene in words.

### The five figures
| id | Scene (diagram) | Colored route | Table rows: request / expected / actual |
|---|---|---|---|
| matcher | :80 → WAF → `advancedRoutingMap1`: four temporary rules `g-case`, `g-neg`, `g-negcs`, `g-negq`, "existing rules…", default → `pool-api-v2` / `pool-web` → `srv-api-v2` / `srv-web` | `/g-neg` without `X-G` → `srv-api-v2` | The 11 G requests (G1a–G4c). Expected: from the options' meaning; "not stated in the docs" for the two missing-name cases. Actual: server, 2026-12-01 |
| affinity | :8080 → WAF → `canaryMap` / `canary-split` (weights) → `pool-web` (`hs-pool-web`, affinity on: temporary) / `pool-canary` → `srv-web` (VM 1) / `srv-canary` (VM 2) | client X with cookies → `srv-web` | 10:90 X; 10:90 no cookie; 0:100 X. Expected: stays / ~90% canary / first version expected "stays" (FAIL), Learn says moves. Actual: 100/100 srv-web; 90 canary + 10 web; 100/100 srv-canary |
| inflight | :8080 → `canary-split` → `pool-web` + temporary `srv-slow-web` (VM 1 2nd IP) / `pool-canary` + temporary `srv-slow-canary` (VM 2 2nd IP) | a request held by a slow server | Plus a thin time axis under the diagram: PUT start, idle connections closed at ~12 s, in-flight responses end (15 s run: last at ~18 s). Rows: idle connection / in-flight connection. Actual: closed without notice (`RemoteDisconnected` on next request) / full 200 with `Connection: close` |
| cli | :8080 `canary-split`, :8090 `priority-split`, :8130 `pool-lc`, each with the multi-pool setting struck through after `rule update` | :8080 after the update → `srv-canary` | Rows per port: before (90:10; primary then standby; Least Connections) / after the no-op update on 2026-11-30 (all to srv-canary; settings gone; gone). Expected: nothing changes (same priority) |
| restore (D) | :8080 → `canary-split` with weights 70:30 → 50:50 → 0:100 → 90:10 | → split between `srv-web` and `srv-canary` | One row per step: weights set / expected split (±10 points) / actual: PASS, 0 failed requests (VM 1 monitor: 2,240 each to 8080 and 80) |

Each figure sits right after the first paragraph of its section, before the existing table/text, with a
`<figcaption>`. Where a figure's table repeats an existing table exactly (G), the existing table is removed so
the result is stated once; other existing tables stay.

### Files
- New `docs/e2e-figures.js`: `draw(spec, lang) -> SVGElement`, `table(spec, lang) -> HTMLTableElement`, the five
  specs, and an on-load hook that fills every `figure.e2e-fig[data-fig]`. No dependencies.
- `docs/agw-e2e-faq.html`, `_ja.html`: `<script src="e2e-figures.js" defer>`, five `<figure>` placeholders,
  styles for `.e2e-fig` (scroll-x wrapper for the SVG; the SVG keeps a min width like the simulator's diagram).
- `.github/pages/build.sh`: copy `e2e-figures.js`; its "no link outside the site" check still passes.
- Tests (headless Chrome, in `tests/simulator.test.mjs` next to the phone-width test, or a new file using the
  same helpers): each FAQ page has five rendered SVGs with a title and a colored route; en and ja have the same
  figure ids in the same order; the page still fits 320 px. `tests/docs.test.mjs` unchanged.

## Constraints
- Docs en/ja together; Japanese text follows the repository's existing Japanese style.
- TDD for the script: tests first.
- Facts only from the FAQ / README as merged on 2026-12-02.

## Left to the builder
Exact coordinates, wording of captions and table cells, whether the test lives in a new file.
