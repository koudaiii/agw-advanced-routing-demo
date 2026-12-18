#!/usr/bin/env bash
# Builds the GitHub Pages site: the two guide pages, the Ignite 2026 summary and slide pages, the two
# real-gateway check (e2e.sh) FAQ pages with the script that draws their figures, and the simulator,
# with the simulator also as index.html.
# The site is flat, so the docs' links to ../agw-routing-simulator.html and the simulator's links to docs/
# are rewritten to point next to each page.
set -euo pipefail
cd "$(dirname "$0")/../.."
out="${1:?usage: build.sh <output dir>}"

rm -rf "$out" && mkdir -p "$out"
for f in agw-advanced-routing-demo-guide.html agw-advanced-routing-demo-guide_ja.html \
         agw-ignite-2026-announcements.html agw-ignite-2026-announcements_ja.html \
         agw-ignite-2026-slides.html agw-ignite-2026-slides_ja.html \
         agw-e2e-faq.html agw-e2e-faq_ja.html; do
  sed -E "s#\.\./agw-routing-simulator\.html#agw-routing-simulator.html#g" "docs/$f" > "$out/$f"
done

# The FAQ pages draw their figures with this script.
cp docs/e2e-figures.js "$out/e2e-figures.js"
cp docs/ignite-slides.css "$out/ignite-slides.css"
cp docs/ignite-slides.js "$out/ignite-slides.js"

# The simulator links to the docs pages as docs/<page>; on the site they sit next to it.
sed -E 's#"docs/#"#g' agw-routing-simulator.html > "$out/agw-routing-simulator.html"

# The top page is the simulator itself. It shows Japanese or English from the browser language.
cp "$out/agw-routing-simulator.html" "$out/index.html"

# Fail if the site would publish a link outside the site.
if grep -l 'href="\.\./' "$out"/*.html; then echo "relative link outside the site" >&2; exit 1; fi
ls "$out"
