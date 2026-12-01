# Regex condition options (ignoreCase / negate) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Observe `ignoreCase: false` and `negate: true` on the real gateway with a temporary e2e section G, then make e2e, the simulator and the docs match what was seen.

**Architecture:** `deploy/e2e.sh` gets an opt-in section G (`MATCHER=1`) that adds four condition sets and four rules to `advancedRoutingMap1` with one `az rest` PUT, probes them, and removes them (also on exit). The simulator's `matches` honors two optional booleans on regex conditions. Docs record the dated results.

**Tech Stack:** bash + python3 + `az rest` (API 2026-03-01); single-file HTML simulator; node:test with headless Chrome.

**Spec:** `docs/superpowers/specs/2026-12-01-regex-matcher-options-design.md`

## Global Constraints
- Never the Azure CLI `application-gateway` update/create commands (#148); only `az rest` at `API_VERSION` (2026-03-01) via `gw_get` / `gw_put`.
- `main.bicep`, the simulator scenarios and `test.sh` do not change.
- e2e runs over tethering (home Wi-Fi drops connections); check `x-forwarded-for` is not 106.72.102.228.
- Deploying and deleting the environment need the user's go-ahead (cost).
- Simulator changes are test-first (RED → GREEN), whole suite after: `node --test backend/server.test.js tests/simulator.test.mjs tests/docs.test.mjs tests/pools-conf.test.mjs`.
- Docs in en and ja together; out-of-scope findings go to chat/issues, not the docs.

## Review Focus
- G leaves the gateway changed after a failure in the middle (EXIT handler must remove the G items; G9 checks).
- G0 runs while G items already exist from an earlier aborted run: remove them first or fail G0 with a clear message, never add duplicates.
- Simulator: `ignoreCase` / `negate` on a `values` condition, or a non-boolean value, is rejected by validation, not silently ignored.
- Simulator: a negated Header/QueryString condition with the header/query missing follows the observed result (this is the case the docs did not answer).
- Simulator JSON round trip (export → import) keeps both fields.

---

### Task 1: e2e.sh section G (all OBSERVE) + local check

**Files:**
- Modify: `deploy/e2e.sh` (usage lines at top; new section G before `on_exit`; `on_exit`; opt-in call at the end)
- Scratch: fake-az harness `scratchpad/fakeaz/` (add `advancedRoutingMap1` to `gw.json`; `checkG.sh`)

**Interfaces:**
- Consumes: `gw_url_init`, `gw_get`, `gw_put`, `probe`, `observe`, `report`, `GW_JSON`.
- Produces: `matcher_json FILE add|remove` (python; exit 3 when nothing to change), `matcher_restore`, `matcher_check`, flag `MATCHER_SETUP`; IDs G0, G1a–G1b (g-case), G2a–G2d (g-neg), G3a–G3b (g-negcs), G4a–G4c (g-negq), G9.

- [ ] Step 1: write `matcher_json`: adds/removes condition sets `cs-g-case`, `cs-g-neg`, `cs-g-negcs`, `cs-g-negq` and rules `g-case` (1), `g-neg` (2), `g-negcs` (3), `g-negq` (4) in `advancedRoutingMap1`, each rule → `pool-api-v2` / `hs-pool-api-v2`. Conditions per the spec table; Path condition `^/g-case$` etc. `add` with items present → exit 4 (caller fails G0: "left from an earlier run; run deploy.sh").
- [ ] Step 2: `matcher_check`: G0 add (FAIL and return on error), then OBSERVE probes on port 80 per spec, then `matcher_restore`, then G9 (PASS when a fresh GET has none of the items).
- [ ] Step 3: `on_exit` calls `matcher_restore`; `MATCHER=1` runs `matcher_check`; usage line.
- [ ] Step 4: local check with fake az: `checkG.sh` asserts a PUT contained the four rules with the right `ignoreCase`/`negate`, the final state has none, G0 and G9 PASS, and a failing stand-in still ends with none. Expected: all `ok`.
- [ ] Step 5: `bash -n deploy/e2e.sh`; commit.

### Task 2: Real gateway run (gated)
- [ ] Ask the user to deploy (cost). `deploy.sh`, then over tethering `FRONTEND=<ip> MATCHER=1 ./e2e.sh`.
- [ ] Also run the guide §5.1 `az rest --query` commands (memory: guide-az-rest-unverified) and fix the guide if they print nothing.
- [ ] Save the full output in the scratchpad; report the observed table to the user.

### Task 3: G becomes expect checks
- [ ] Replace each OBSERVE in G with `expect` and the observed server, with a comment "seen on <date>". Rerun G on the gateway; Expected: 0 FAIL.
- [ ] Commit.

### Task 4: Simulator (test-first)
**Files:** `agw-routing-simulator.html` (`validate` ~l.400, `re2`/`matches` ~l.440-450, condition text ~l.1064, JSON note l.257); `tests/simulator.test.mjs`.
- [ ] RED: tests named "regex options as on the real gateway: …", one per observed G row, using a rule JSON loaded through the JSON panel (existing helpers), asserting the predicted pool. Plus: validation rejects `ignoreCase` on a `values` condition and `negate: "yes"`; condition text shows negate (`!~`); export→import keeps both fields. Run; Expected: the new tests fail.
- [ ] GREEN: `re2(pattern, ignoreCase = true)`; `matches` applies `negate` and the observed missing-value rule; validation; condition text; JSON note (en/ja). Run whole suite; Expected: all pass.
- [ ] Commit.

### Task 5: Docs (en/ja) and PR
- [ ] README feature note + Notes, guide feature-flag note, announcements condition table: replace "not checked (#152)" with the observed behavior and the date.
- [ ] e2e FAQ (en/ja): section G row, steps, results. SKILL (en/ja): `MATCHER=1` in the e2e subsection.
- [ ] Whole suite; commit; push; PR "Closes #152". Delete the environment only when the user says so.
