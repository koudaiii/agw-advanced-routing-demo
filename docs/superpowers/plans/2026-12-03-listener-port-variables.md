# Listener Port Variables Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The deploy scripts take each gateway listener's port from a variable named after the listener (`LISTENER_<NAME>_PORT`), defined once, instead of the generic `PORT` and port numbers written into each script.

**Architecture:** A new `deploy/listeners.sh` sets the eight defaults (the ports in `main.bicep`) and a lookup function from listener name to port. `e2e.sh`, `test.sh`, `canary-check.sh`, and `lb-check.sh` source it. `canary-check.sh` and `lb-check.sh` take the listener name as their first argument. Builds on PR #162 (branch `scripts/agw-public-ip`).

**Tech Stack:** bash, node:test.

**Spec:** No spec file. The decisions below come from the conversation with the user on 2026-12-03 (option A).

## Global Constraints

- Variable names: `LISTENER_<listener name without "listener-", upper case, "-" → "_">_PORT`.
- Defaults, from `deploy/main.bicep`: `LISTENER_HTTP_PORT=80`, `LISTENER_CANARY_PORT=8080`, `LISTENER_PRIORITY_PORT=8090`, `LISTENER_FLAG_PORT=8100`, `LISTENER_RR_PORT=8110`, `LISTENER_RR_SLOW_PORT=8120`, `LISTENER_LC_PORT=8130`, `LISTENER_AFFINITY_PORT=8140`. Each can be overridden from the environment.
- Listener names accepted as arguments: `http`, `canary`, `priority`, `flag`, `rr`, `rr-slow`, `lc`, `affinity`.
- New usage: `AGW_PUBLIC_IP=<IP> ./canary-check.sh <listener> [URI] [N]` and `AGW_PUBLIC_IP=<IP> ./lb-check.sh <listener> [URI] [N] [CONCURRENCY]`. `PORT` is no longer read anywhere.
- `AGW_PUBLIC_IP` stays as is (IP only; a value with a port stops the script).
- Backend ports are not listener ports and stay as numbers: the iptables redirect of port 8080 and the slow servers' 8095 in `e2e.sh` (E).
- Docs in English and Japanese change together; the docs test needs matching anchors. Japanese prose follows the japanese-tech-writing rules.
- Full test command: `node --test backend/server.test.js tests/simulator.test.mjs tests/docs.test.mjs tests/pools-conf.test.mjs tests/scripts.test.mjs`.

## Review Focus

- A listener name with a typo (`canry`): the script stops before sending anything and lists the valid names.
- `canary-check.sh` / `lb-check.sh` called the old way with a URI first (`./canary-check.sh /app/home 100`): stops and lists the valid names, rather than treating `/app/home` as a listener.
- A non-numeric override (`LISTENER_CANARY_PORT=abc`): stops and names the variable.
- `e2e.sh` check labels that show a port (`Canary (:8080)`) show the overridden port, not the default.
- `PORT` already exported in the shell (as `backend/server.js` uses it) has no effect on any script.

---

### Task 1: `deploy/listeners.sh`

**Files:**
- Create: `deploy/listeners.sh`
- Test: `tests/scripts.test.mjs`

**Interfaces:**
- Produces: sourcing `deploy/listeners.sh` sets the eight `LISTENER_*_PORT` variables (keeping values already in the environment) and defines `listener_port <name>`, which prints the port, or prints `Unknown listener "<name>". Use one of: http canary priority flag rr rr-slow lc affinity` to stderr and returns 2. It also stops (exit 2) when any `LISTENER_*_PORT` is not a number, naming the variable.

- [ ] **Step 1: Write the failing tests** in `tests/scripts.test.mjs`
  - `listeners.sh defaults match the frontend ports in main.bicep`: read the `frontendPorts` and `httpListeners` blocks of `deploy/main.bicep`, map each `listener-<name>` to its port, and compare with `bash -c 'source deploy/listeners.sh; listener_port <name>'` for all eight.
  - `listener_port uses an override`: `LISTENER_CANARY_PORT=9080` → `listener_port canary` prints `9080`.
  - `listener_port rejects an unknown name`: `listener_port canry` → status 2, stderr matches `/Unknown listener "canry"/` and `/rr-slow/`.
  - `listeners.sh rejects a non-numeric port`: `LISTENER_CANARY_PORT=abc` → status 2, stderr matches `/LISTENER_CANARY_PORT/`.

- [ ] **Step 2: Run and see them fail**
  Run: `node --test tests/scripts.test.mjs` — Expected: the four new tests FAIL (file missing).

- [ ] **Step 3: Write `deploy/listeners.sh`** with the defaults and `listener_port` from the Interfaces block. Map the name with `${name//-/_}` upper-cased and indirect expansion.

- [ ] **Step 4: Run** `node --test tests/scripts.test.mjs` — Expected: PASS.

- [ ] **Step 5: Commit** `deploy/listeners.sh tests/scripts.test.mjs` — "scripts: define the listener ports once in listeners.sh".

### Task 2: `canary-check.sh` and `lb-check.sh` take a listener name

**Files:**
- Modify: `deploy/canary-check.sh`, `deploy/lb-check.sh`
- Test: `tests/scripts.test.mjs`

**Interfaces:**
- Consumes: `listener_port` from Task 1 (source `"$(dirname "$0")/listeners.sh"`).
- Produces: the usage in Global Constraints.

- [ ] **Step 1: Write the failing tests**
  - Start a local `http.createServer` on a free port that answers with header `x-backend-srv: srv-test`. For each script: `AGW_PUBLIC_IP=127.0.0.1 LISTENER_CANARY_PORT=<that port> ./canary-check.sh canary /app/home 3` (and `lb-check.sh canary /app/home 3 1`) → status 0, stdout matches `/srv-test\s+3/`. Use the async `spawn`, not `spawnSync`, so the server can answer.
  - `PORT` is ignored: the same run with `PORT=1` added still counts 3 on `srv-test`.
  - Old usage stops: `./canary-check.sh /app/home 100` and `./lb-check.sh /app/home 100 6` → status 2, stderr matches `/Unknown listener "\/app\/home"/`, stdout empty.
  - Replace the existing `lb-check.sh stops and names PORT when it is not set` test with: `./lb-check.sh` with no arguments → status 2, stderr names the valid listeners.
  - Update the "has a port" tests' expected message: it no longer mentions `PORT=`; assert `/IP address only/` instead.

- [ ] **Step 2: Run and see them fail** — Expected: the new tests FAIL.

- [ ] **Step 3: Change both scripts.** First argument is the listener (required in both; `lb-check.sh` already required a port, and `canary-check.sh` had port 80 only as a default of an unset variable). Then URI, N (and CONCURRENCY). Remove `PORT`. Change the "has a port" message to `AGW_PUBLIC_IP takes the IP address only (<value> has a port); the scripts take the port from the listener name`. Update the usage comments.

- [ ] **Step 4: Run** `node --test tests/scripts.test.mjs` — Expected: PASS.

- [ ] **Step 5: Commit** — "scripts: canary-check.sh and lb-check.sh take a listener name".

### Task 3: `e2e.sh` and `test.sh` use the listener variables

**Files:**
- Modify: `deploy/e2e.sh`, `deploy/test.sh`
- Test: `tests/scripts.test.mjs`

**Interfaces:**
- Consumes: the `LISTENER_*_PORT` variables from Task 1.

- [ ] **Step 1: Write the failing tests**
  - `test.sh sends each scenario to its listener variable`: start eight local servers on free ports. Each answers `x-backend-srv: <listener name>`, and a `Location` header when the path starts with `/landing`. Run `test.sh` with all eight `LISTENER_*_PORT` set to those ports and `AGW_PUBLIC_IP=127.0.0.1`. Assert the line `Canary` shows `canary`, `Feature flag off` shows `flag`, `Round Robin` shows `rr`, `RR slow` shows `rr-slow`, `Least conn` shows `lc`, `Affinity` shows `affinity`, and `Default` shows `http`. Also assert the printed hint commands are `./canary-check.sh canary` and `./lb-check.sh lc`.
  - `e2e.sh has no listener port numbers in its commands`: on lines that are not comments, none of `probe 80`, `probe 8\d{3}`, `expect_count .* 8\d{3} /`, `:8\d{3}/app`, `--port 8\d{3}`, `for port in 8`, or an `expect` line whose port field is a number. The iptables `--dport 8080` and `8095` lines are allowed (backend ports).

- [ ] **Step 2: Run and see them fail.**

- [ ] **Step 3: Change the scripts.**
  - `test.sh`: source `listeners.sh`, build each URL from the matching variable, and print the hint commands in the new form.
  - `e2e.sh`: source `listeners.sh`. Replace every listener port with its variable: `probe`/`expect`/`expect_count` port fields, `watch_start`'s `for port in`, `watch_failures_since` / `watch_max_time_since` / `watch_failure_detail` arguments, the D1 labels, `e2e-inflight.py --port`, the F and C cookie-jar URLs, and the B loop (`for port in "$LISTENER_HTTP_PORT" … "$LISTENER_AFFINITY_PORT"`). Labels show the variable's value (`"Canary (:$LISTENER_CANARY_PORT)"`). Keep the backend `8080` (iptables) and `8095` as they are. Add the listener variables to the usage comment.

- [ ] **Step 4: Run** the full test command — Expected: PASS. Then `bash -n` on every script in `deploy/`.

- [ ] **Step 5: Commit** — "scripts: e2e.sh and test.sh read the listener ports from listeners.sh".

### Task 4: Docs

**Files:**
- Modify: `README.md`, `README_ja.md`, `docs/agw-advanced-routing-demo-guide.html`, `docs/agw-advanced-routing-demo-guide_ja.html`, `docs/agw-e2e-faq.html`, `docs/agw-e2e-faq_ja.html`, `.agents/skills/agw-advanced-routing-workshop/SKILL.md`, `SKILL_ja.md`
- Test: `tests/scripts.test.mjs`

- [ ] **Step 1: Write the failing test** — for each page in the existing `pages` list: no `PORT=` (`/(?<![A-Z_])PORT=/`), and every `canary-check.sh` / `lb-check.sh` command line has a listener name as its first argument (`/(canary-check|lb-check)\.sh (http|canary|priority|flag|rr|rr-slow|lc|affinity) /`).

- [ ] **Step 2: Run and see it fail.**

- [ ] **Step 3: Update the pages.**
  - Rewrite the commands: `PORT=8080 ./canary-check.sh` → `./canary-check.sh canary`, `PORT=8090` → `priority`, port 80 → `http`, `PORT=8110/8120/8130 ./lb-check.sh` → `rr` / `rr-slow` / `lc`.
  - In the paragraph that explains `AGW_PUBLIC_IP`, replace the `PORT` sentence with one that says three things: the scripts take the listener name, the ports come from `LISTENER_<NAME>_PORT` in `deploy/listeners.sh` (same as `main.bicep`), and they can be overridden by environment variable.
  - README file table: add a `deploy/listeners.sh` row.
  - FAQ "how to run" comments: add a line that the listener ports can be overridden with `LISTENER_<NAME>_PORT`.

- [ ] **Step 4: Run** the full test command — Expected: PASS.

- [ ] **Step 5: Commit** — "docs: listener names instead of PORT in the check commands". Push to `scripts/agw-public-ip` and update the PR #162 description (title: "scripts: AGW_PUBLIC_IP and per-listener port variables").
