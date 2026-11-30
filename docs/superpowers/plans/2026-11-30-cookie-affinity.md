# Cookie Affinity Environment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a port-8140 environment with cookie-based affinity (two servers), teach the simulator about it, check it in `e2e.sh` (C3–C5), and add an opt-in `e2e.sh` section F that checks weighted pool selection with affinity.

**Architecture:** Same shape as the server-selection demo (8110–8130): a Basic listener and rule on a new frontend port, a two-server pool (one server per VM, same backend port), and one HTTP setting — this one with `cookieBasedAffinity: 'Enabled'`. The simulator adds the port to its server-selection tables. Section F changes `hs-pool-web` on the live gateway with the `gw_get` / `gw_put` helpers that D and E already use, and always restores it.

**Tech Stack:** Bicep (`Microsoft.Network/applicationGateways@2026-03-01`), Node.js 26 `node:test`, single-file HTML simulator, bash + curl + python3 + `az rest`.

**Spec:** `docs/superpowers/specs/2026-11-30-cookie-affinity-design.md`

## Global Constraints

- Frontend port **8140**; listener `listener-affinity`; Basic rule `rule-affinity`, priority **800**; pool `pool-affinity` (VM 1 and VM 2 IPs); HTTP setting `hs-8084` (port **8084**, `cookieBasedAffinity: 'Enabled'`, `requestTimeout: 20`, probe `healthz`, no `affinityCookieName`).
- Servers: `srv-aff-a` (VM 1, 8084, label "Affinity A") in `backend/pools.conf`; `srv-aff-b` (VM 2, 8084, label "Affinity B") in `backend/pools-canary.conf`; delay 0. Port 8095 stays free (e2e.sh E uses it).
- Every other HTTP setting keeps `cookieBasedAffinity: 'Disabled'`.
- Gateway changes in e2e.sh use `az rest` at API 2026-03-01 with If-Match (`gw_get` / `gw_put`); never the Azure CLI update commands (#148).
- Section F runs only with `POOL_AFFINITY=1` and always restores `hs-pool-web` to `Disabled` and the weights to 90:10, also after a failure.
- Server names start with `srv-`; the simulator shows `pool › server` (e.g. `pool-affinity › srv-aff-a`).
- Simulator and backend changes are test-first (red → green), whole suite after.
- Docs in both languages; headings keep self-links with the same anchors in en/ja (`tests/docs.test.mjs`).
- Real-gateway runs (Task 6) go over phone tethering or from Azure, not the home Wi-Fi.

## Review Focus

1. Affinity cookie over plain HTTP: if the gateway marks every affinity cookie `Secure`, curl will not send it on `http://` and C4 fails. Task 6 records `Set-Cookie` (C5) before judging C4; if all are `Secure`, C4 becomes OBSERVE and the README/FAQ say so.
2. F interrupted after enabling affinity: `on_exit` must disable affinity on `hs-pool-web` even when the weights were never changed (Task 4 test: run with a forced failure after step 2).
3. F client X never lands on `srv-web` within its tries (unlucky 10% draws): F must stop with a FAIL and restore, not loop forever (cap 20 tries).
4. Port 80 during F: `pool-web` (port 80's default) also gets affinity while F runs; this must be stated in the FAQ, not tested.
5. Simulator in Japanese: the 8140 preset label and the affinity note must exist in both languages (Task 2 tests run en and ja).

---

### Task 1: Backend servers and gateway resources for port 8140

**Files:**
- Modify: `backend/pools.conf`, `backend/pools-canary.conf`
- Modify: `deploy/main.bicep` (frontend ports ~451–480, pools ~495–545, HTTP settings ~62–75, listeners ~595–635, rules ~1010–1065, the VM comment headers)
- Modify: `deploy/deploy.sh` header comment (process counts)
- Test: `tests/pools-conf.test.mjs` (new)

**Interfaces:**
- Produces: pool `pool-affinity`, HTTP setting `hs-8084`, listener `listener-affinity`, rule `rule-affinity`, servers `srv-aff-a` / `srv-aff-b` on 8084 — names used by Tasks 2–6.

- [ ] **Step 1: Write the failing test** `tests/pools-conf.test.mjs`:
  - `each line has five fields and ports are unique within a file` (both conf files; skip `#` lines).
  - `srv-aff-a is on VM 1 port 8084 and srv-aff-b on VM 2 port 8084` — assert the exact lines' name/port in `pools.conf` / `pools-canary.conf`.
  - `port 8095 is free on both VMs (e2e.sh E uses it)`.
  - `main.bicep turns affinity on only for hs-8084` — read `deploy/main.bicep` as text; assert exactly one `cookieBasedAffinity: 'Enabled'` occurs, inside the `hs-8084` setting, and that `listener-affinity`, `rule-affinity`, `pool-affinity`, `port-8140` each appear.
- [ ] **Step 2: Run** `node --test tests/pools-conf.test.mjs` — Expected: the srv-aff and main.bicep tests FAIL; the five-fields and 8095 tests PASS.
- [ ] **Step 3: Implement** the two conf lines (colors of your choice, not already used) and the Bicep resources per Global Constraints. Follow the `pool-rr` / `hs-8087` / `listener-rr` / `rule-rr` blocks as the template; keep the existing comment style ("Port 8140: cookie-based affinity over two servers (#144)"). Update the VM comments and `deploy.sh` header to ten processes on VM 1 and six on VM 2.
- [ ] **Step 4: Run** `node --test tests/pools-conf.test.mjs` — Expected: PASS. Run `az bicep build -f deploy/main.bicep --stdout > /dev/null` — Expected: exit 0 (existing BCP037 warnings only). Run `bash deploy/make-cloud-init.sh && bash deploy/make-cloud-init.sh backend/pools-canary.conf deploy/cloud-init-canary.yaml` and check `srv-aff-a` / `srv-aff-b` appear in the generated YAML.
- [ ] **Step 5: Add `tests/pools-conf.test.mjs` to `.github/workflows/test.yml` and the README test command; commit**

```bash
git add backend/pools.conf backend/pools-canary.conf deploy/main.bicep deploy/deploy.sh deploy/cloud-init*.yaml tests/pools-conf.test.mjs .github/workflows/test.yml
git commit -m "deploy: port 8140 with cookie affinity over srv-aff-a / srv-aff-b (#144)"
```

### Task 2: Simulator knows port 8140

**Files:**
- Modify: `agw-routing-simulator.html` (`SERVERS` ~476, `SERVER_SELECT_PORTS` ~492, `PORT_NAMES` ~731, presets ~333, `renderSim` server branch ~929)
- Test: `tests/simulator.test.mjs`

**Interfaces:**
- Consumes: names from Task 1.
- Produces: `SERVER_SELECT_PORTS[8140] = { pool: "pool-affinity", algo: "rr", affinity: true, servers: ["srv-aff-a", "srv-aff-b"] }`; preset label "Cookie affinity (port 8140)" / "Cookie アフィニティ (ポート 8140)".

- [ ] **Step 1: Write the failing tests** in `tests/simulator.test.mjs`:
  - Add `8140` to the port list of `ports that ignore the request say so…` (both languages).
  - `8140 explains cookie affinity (${lang})` for en/ja: `t.preset("port 8140|ポート 8140"); await t.send(); t.prediction()` matches `/pool-affinity/`, `/ApplicationGatewayAffinity/`, and `/curl .*-c .*-b|curl .*-b .*-c/`.
  - `on 8140 the route lights rule-affinity, pool-affinity, srv-aff-a and srv-aff-b`: `hitIds()` sorted equals `["pool-affinity", "rule-affinity", "srv-aff-a", "srv-aff-b"]`.
  - Extend `the diagram's listener follows the request's port`: preset port 8140 with UA `agw-block-demo` → prediction 403 and `listenerLabel()` equals `listener-affinity :8140`.
  - `a live srv-aff-a on 8140 shows pool-affinity › srv-aff-a`: `standIn(8140, "srv-aff-a")`, `t.testRequests(3)`, `testResult` matches `/pool-affinity › srv-aff-a: 3/` (skip when port 8140 is in use, like the 8120/8130 test).
- [ ] **Step 2: Run** `node --test tests/simulator.test.mjs` — Expected: the new tests FAIL (unknown preset / missing names).
- [ ] **Step 3: Implement** the table entries, the preset, and in `renderSim`'s server branch an extra sentence when `sp.affinity` (both languages): the first response sets the `ApplicationGatewayAffinity` cookie; requests that send it back reach the same server; browser test requests cannot send cookies so they spread over both servers; show `curl -c jar -b jar http://<FRONTEND>:8140/app/home`. Update the comments that list "8110-8130".
- [ ] **Step 4: Run** `node --test backend/server.test.js tests/simulator.test.mjs tests/docs.test.mjs tests/pools-conf.test.mjs` — Expected: all PASS, including `no JavaScript errors`.
- [ ] **Step 5: Commit** `git commit -am "simulator: port 8140 cookie affinity preset and route (#144)"`

### Task 3: test.sh and e2e.sh C3–C5

**Files:**
- Modify: `deploy/test.sh`, `deploy/e2e.sh` (section B port list, section C)

**Interfaces:**
- Produces: `expect_affinity` helpers used only inside `e2e.sh`; check IDs C3, C4, C5.

- [ ] **Step 1: test.sh** — add `run "Affinity (:8140)" -A "$DESKTOP_UA" "http://$FRONTEND:8140/app/home"` after Least conn, and one note line on how to see stickiness with curl `-c` / `-b`.
- [ ] **Step 2: e2e.sh B** — add `8140` to the WAF port loop.
- [ ] **Step 3: e2e.sh C** — add:
  - C3 `expect_count`-style: N requests without a cookie; PASS when both `srv=srv-aff-a` and `srv=srv-aff-b` appear (each at least 1).
  - C4: one temp cookie jar; N requests with `curl -c "$jar" -b "$jar"`; PASS when exactly one distinct `srv=` value appears.
  - C5 OBSERVE: names and attributes from `Set-Cookie` on a fresh request to 8140 (e.g. `ApplicationGatewayAffinity; Path=/` …).
- [ ] **Step 4: Verify locally** — `bash -n deploy/e2e.sh deploy/test.sh`; against a local stand-in (`SERVER_NAME=srv-aff-a PORT=8140 node backend/server.js`) with `FRONTEND=127.0.0.1` the C3/C4/C5 lines print and the script does not crash (other checks fail, as before).
- [ ] **Step 5: Commit** `git commit -am "e2e.sh, test.sh: port 8140 affinity checks C3-C5 (#144)"`

### Task 4: e2e.sh section F (POOL_AFFINITY=1)

**Files:**
- Modify: `deploy/e2e.sh` (new section after E; `on_exit`; usage header)

**Interfaces:**
- Consumes: `gw_url_init`, `gw_get`, `gw_put`, `current_weights`, `set_weights`, `probe`, `report`, `on_exit` (existing).
- Produces: `affinity_json(file, Enabled|Disabled)` (python, edits `hs-pool-web`'s `cookieBasedAffinity`, exits 3 when unchanged), `pool_affinity_check()`, `pool_affinity_restore()`; flag `POOL_AFFINITY_SETUP`; check IDs F0–F4.

- [ ] **Step 1: Implement `affinity_json` and `pool_affinity_restore`** — restore: if `POOL_AFFINITY_SETUP` is set, `gw_get` → `affinity_json Disabled` → `gw_put` (when changed); clear the flag. Call it from `on_exit` before `canary_cleanup` (which restores 90:10).
- [ ] **Step 2: Implement `pool_affinity_check`** per the spec's F steps: F0 weights read as 90:10 (else FAIL, change nothing); set flag; enable affinity; client X with a temp jar sends to :8080 up to 20 times until `srv=srv-web` (else F0 FAIL + restore); F1 OBSERVE `Set-Cookie` names seen by X; `set_weights 0 100`; F2 X's N requests all `srv-web`; F3 N cookie-less requests all `srv-canary`; `set_weights 90 10`; restore affinity; F4 PASS when `hs-pool-web` reads `Disabled` and weights read `90:10`.
- [ ] **Step 3: Wire it** — `if [ "${POOL_AFFINITY:-}" = 1 ]; then pool_affinity_check; fi` after E; usage lines in the header.
- [ ] **Step 4: Verify the restore path locally** — with a fake `az` on `PATH` (a script that serves a saved gateway JSON for GET and records PUT bodies), force a failure right after enabling affinity (e.g. `FRONTEND` pointing at nothing so X never reaches srv-web): the recorded last PUT has `cookieBasedAffinity: "Disabled"` on `hs-pool-web` and weights 90:10. Keep the fake `az` in the scratchpad, not the repo.
- [ ] **Step 5: Commit** `git commit -am "e2e.sh: section F, weighted pool selection with cookie affinity (#144)"`

### Task 5: Docs

**Files:**
- Modify: `README.md`, `README_ja.md` (repo table, listener table, server-selection section, tests), `docs/agw-advanced-routing-demo-guide.html`, `docs/agw-advanced-routing-demo-guide_ja.html` (SVG listeners/rules, pool table, demo table, `test.sh` sample output), `.agents/skills/agw-advanced-routing-workshop/SKILL.md`, `SKILL_ja.md`, `docs/agw-e2e-faq.html`, `docs/agw-e2e-faq_ja.html` (checks table C3–C5 and F, `POOL_AFFINITY` variable, F's effect on port 80), `tests/docs.test.mjs`

- [ ] **Step 1: Write the failing test** — add the pair `["docs/agw-e2e-faq.html", "docs/agw-e2e-faq_ja.html"]` to `pairs` in `tests/docs.test.mjs`; run it — Expected: PASS already (headings have links), which confirms the pages are covered. Then add any new headings with self-links as you edit.
- [ ] **Step 2: Edit the docs** listed above; "seven listeners" becomes eight wherever it appears (grep `seven\|7 つ` and `nine processes\|9 プロセス`, `five processes\|5 プロセス`).
- [ ] **Step 3: Run** `node --test backend/server.test.js tests/simulator.test.mjs tests/docs.test.mjs tests/pools-conf.test.mjs` and `bash .github/pages/build.sh <scratch dir>` — Expected: all PASS (phone-width tests included), build lists the six pages.
- [ ] **Step 4: Commit** `git commit -am "docs: port 8140 and e2e.sh C3-C5 / F in README, guide, skill, FAQ (#144)"`

### Task 6: Real gateway

- [ ] **Step 1:** Ask the owner before deploying (cost). Confirm the client is on tethering (gateway-seen client IP not `106.72.102.228`) or run from Azure.
- [ ] **Step 2:** `./deploy/deploy.sh`; `FRONTEND=<IP> ./deploy/test.sh` (8140 line shows srv-aff-a or srv-aff-b).
- [ ] **Step 3:** `FRONTEND=<IP> ./deploy/e2e.sh` — read C5 first (Review Focus 1), then C3/C4.
- [ ] **Step 4:** `FRONTEND=<IP> POOL_AFFINITY=1 ./deploy/e2e.sh` — F0–F4; afterwards confirm with `az rest` GET that `hs-pool-web` is `Disabled` and weights 90:10.
- [ ] **Step 5:** Record results with the date in README Notes (en/ja) and the FAQ; adjust expectations that the gateway contradicts (spec: FAIL first, record, then revise). Commit; open the PR (`Closes #144`).
- [ ] **Step 6:** Ask the owner whether to run `./deploy/cleanup.sh --yes`.
