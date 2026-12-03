# Application Gateway Advanced Routing — Live Demo Kit

English | [日本語](README_ja.md)

A demo of [Azure Application Gateway advanced routing rules (preview)](https://learn.microsoft.com/en-us/azure/application-gateway/advanced-rules) and [advanced load balancing (preview)](https://learn.microsoft.com/en-us/azure/application-gateway/advanced-load-balancing). It deploys a real gateway with Bicep and ships a browser simulator that predicts each routing decision and compares it with the live response.

For what was announced, see the summary of the Application Gateway announcements at Microsoft Ignite 2026: [Markdown](docs/agw-ignite-2026-announcements.md) / [web page](https://koudaiii.com/agw-advanced-routing-demo/agw-ignite-2026-announcements.html).

**Simulator** (`agw-routing-simulator.html`, open the file in a browser): pick a request on the left; the route diagram and the prediction show which pool and server answer it. With a gateway URL, it also sends the request and shows the real response next to the prediction.

![The simulator: request presets and form on the left, the route diagram from client through WAF and rules to pools and servers, and the predicted response](docs/images/simulator.png)

**Build guide** ([web page](https://koudaiii.com/agw-advanced-routing-demo/agw-advanced-routing-demo-guide.html), `docs/agw-advanced-routing-demo-guide.html`): the architecture, how to build the backend and the gateway, and how to run the demo.

![The top of the build guide with its table of contents and architecture diagram](docs/images/guide.png)

**FAQ on the real-gateway checks** ([web page](https://koudaiii.com/agw-advanced-routing-demo/agw-e2e-faq.html), `docs/agw-e2e-faq.html`): how to run `deploy/e2e.sh`, how to read its results, and what was checked.

![The top of the e2e.sh FAQ with its table of contents](docs/images/faq.png)

## Running the workshop with an AI agent

The repository ships an agent skill, `agw-advanced-routing-workshop` (`.agents/skills/agw-advanced-routing-workshop/SKILL.md`; Japanese: `SKILL_ja.md`). It walks an AI coding agent through the whole workshop: prerequisites, deploy, `test.sh` and `e2e.sh`, the live demos with their expected results, known issues, and cleanup. `.claude/skills` links to `.agents/skills`, so Claude Code finds it when started in this repository. Ask in plain words, for example "run the Application Gateway advanced routing workshop" or "rehearse the canary demo". The skill tells the agent to ask before every Azure operation, because each one costs money and takes minutes.

## Concepts

The diagrams are from Microsoft Learn: [What is Azure Application Gateway advanced routing rules (Preview)?](https://learn.microsoft.com/en-us/azure/application-gateway/advanced-rules)

**Hierarchy: request routing rule → advanced routing map → rules → condition sets → routing conditions**

![Diagram showing the hierarchy from a request routing rule to an advanced routing map, rules, condition sets, and routing conditions](https://learn.microsoft.com/azure/application-gateway/media/advanced-rules/advanced-routing-hierarchy.png)

**Request flows for basic, path-based, and advanced routing rules**

![Diagram of Application Gateway request flows for basic, path-based, and advanced routing rules](https://learn.microsoft.com/azure/application-gateway/media/advanced-rules/rule-flows.png)

### Advanced load balancing (preview)

The diagrams are from Microsoft Learn: [Advanced load balancing on Azure Application Gateway (Preview)](https://learn.microsoft.com/en-us/azure/application-gateway/advanced-load-balancing)

**Pool selection: weighted distribution and priority-based selection**

![Diagram comparing weighted pool selection and priority-based selection with primary and standby pools](https://learn.microsoft.com/azure/application-gateway/media/advanced-load-distribution/pool-selection.png)

**Server selection: Round Robin, Weighted Round Robin, Least Connections**

![Diagram comparing Round Robin, Weighted Round Robin, and Least Connections inside a backend pool](https://learn.microsoft.com/azure/application-gateway/media/advanced-load-distribution/server-selection.png)

**How to read it**: the pools of the matched rule are chosen in one of two ways.
- **Weighted**: traffic is split by the ratio of the weights (weights 8 and 2 give 80% / 20%). The configured shares stay the same even when a pool is unhealthy, so requests sent to a pool with no healthy server fail.
- **Priority**: requests go to the priority 1 pool while it meets the minimum healthy percentage. Otherwise the gateway switches to the priority 2 standby pool.

## What is in this repository

| Path | Contents |
|---|---|
| `agw-routing-simulator.html` | Standalone simulator. Offline when the gateway URL is empty; with a URL it sends the request to the real gateway and compares the answer with its prediction. Shows English or Japanese from the browser language |
| `tests/simulator.test.mjs` | Browser tests for the simulator (see Tests) |
| `docs/agw-advanced-routing-demo-guide.html` | Build guide (English). Japanese: `docs/agw-advanced-routing-demo-guide_ja.html` |
| `docs/agw-ignite-2026-announcements.md` / `.html` | Summary of the Application Gateway announcements at Microsoft Ignite 2026 (English), with the demo environment's results. Japanese: `docs/agw-ignite-2026-announcements_ja.md` / `.html` |
| `backend/server.js` | Dependency-free Node.js backend. One process is one server. Returns which server answered and the request headers it received (the `X-Forwarded-*` headers added by Application Gateway are highlighted) as HTML or JSON. The server name is also in the `x-backend-srv` response header. CORS is enabled (`ALLOW_ORIGIN`, default `*`) |
| `backend/pools.conf` | Server name, port, label, color, and delay for VM 1. Ten servers (`srv-web`, `srv-partner`, `srv-tenant`, `srv-api-v2`, `srv-mobile` on ports 8080–8083, 8085; for server selection `srv-slow` 8086 with a 3 s delay and `srv-rr-a` 8087; `srv-standby` 8088 for priority and `srv-flag-off` 8089 for the feature flag; `srv-aff-a` 8084 for cookie affinity) |
| `backend/pools-canary.conf` | Servers for VM 2 (`srv-canary` 8080; for server selection `srv-fast` 8086 and `srv-rr-b` 8087; `srv-primary` 8088 for priority and `srv-flag-on` 8089 for the feature flag; `srv-aff-b` 8084 for cookie affinity) |
| `deploy/deploy.sh` | Creates the resource group and deploys `deploy/main.bicep`. Generates an SSH key if there is none |
| `deploy/main.bicep` | VNet, backend VM 1 (ten processes: ports 8080–8089), VM 2 (six processes: `srv-canary` 8080, `srv-aff-b` 8084, `srv-fast` 8086, `srv-rr-b` 8087, `srv-primary` 8088, `srv-flag-on` 8089), NAT gateway, WAF policy, Application Gateway, and eight listeners. Four have an advanced rule and its own routing map: `rule1` / `advancedRoutingMap1` (port 80), `rule-canary` / `canaryMap` (port 8080), `rule-priority` / `priorityMap` (port 8090), `rule-flag` / `flagMap` (port 8100). Three have a Basic rule for server selection: `rule-rr` (port 8110), `rule-rr-slow` (port 8120), `rule-lc` (port 8130). One has a Basic rule with cookie-based affinity: `rule-affinity` (port 8140) |
| `deploy/make-cloud-init.sh` / `cloud-init.yaml` | Bootstrap data for backend VM 1 (embeds `backend/server.js`). Installs Node.js 26 (current LTS) from NodeSource |
| `deploy/nodesource-repo.gpg.key` | Signing key of the NodeSource apt repository, embedded in both bootstrap files. Fingerprint `6F71 F525 2828 41EE DAF8 51B4 2F59 B5F9 9B1B E0B4` |
| `deploy/cloud-init-canary.yaml` | Bootstrap data for canary VM 2 (generated from `backend/pools-canary.conf`) |
| `deploy/canary-check.sh` | Sends 100 consecutive requests to one URI and prints the count and share per server from `x-backend-srv`. The first argument is the listener; for the canary use `./canary-check.sh canary` |
| `deploy/lb-check.sh` | Sends N requests to one URI, 6 at a time by default, and prints the count, share, and average time per server, then the total time. For server selection use `./lb-check.sh rr` (or `rr-slow`, `lc`) |
| `deploy/listeners.sh` | The listener ports, one variable per listener (`LISTENER_<NAME>_PORT`, defaults from `main.bicep`). `e2e.sh`, `test.sh`, `canary-check.sh`, and `lb-check.sh` read it |
| `deploy/test.sh` | Sends the simulator's scenarios to the real gateway with curl and lists which server answered. |
| `deploy/e2e.sh` | End-to-end checks on the real gateway for behavior the simulator assumes: rule overlap, case, duplicate headers, path normalization, query strings, WAF on every listener, and pool selection counts. Prints PASS / FAIL / OBSERVE (not yet confirmed). It does not change the gateway: `AGW_PUBLIC_IP=<IP> ./e2e.sh`. How to run it and read the results: [FAQ](https://koudaiii.com/agw-advanced-routing-demo/agw-e2e-faq.html) (`docs/agw-e2e-faq.html`) |
| `.agents/skills/agw-advanced-routing-workshop/` | Agent skill for running the workshop (see "Running the workshop with an AI agent"). `.claude/skills` links here |
| `docs/images/` | Screenshots used in this README |
| `.github/workflows/pages.yml` / `.github/pages/build.sh` | Publishes only the build guide and the Ignite 2026 summary to GitHub Pages. The simulator is not published, because it can send many requests to any URL; links to it point to its file in this repository. The top page (`index.html`) is a copy of the English guide; it opens the Japanese guide in a Japanese browser. Needs Settings → Pages → Source: "GitHub Actions"; with "Deploy from a branch", the whole repository, including the simulator, would be published |

## Steps

```bash
az login
cd deploy
./deploy.sh
AGW_PUBLIC_IP=<public IP printed by deploy.sh> ./test.sh
AGW_PUBLIC_IP=<gateway public IP> ./canary-check.sh canary /app/home 100   # 100 requests to listener-canary (port 8080), count per server
```

`AGW_PUBLIC_IP` is the Application Gateway's public IP address (for example, `203.0.113.10`), without a port. `deploy.sh` prints it at the end; to look it up later, run `az network public-ip show -g rg-agw-advrouting-demo -n agwdemo-agw-pip --query ipAddress -o tsv`. `canary-check.sh` and `lb-check.sh` take the listener name as their first argument (`http`, `canary`, `priority`, `flag`, `rr`, `rr-slow`, `lc`, `affinity`). Each listener's port is `LISTENER_<NAME>_PORT` in `deploy/listeners.sh`, the same as `main.bicep`; for a gateway with other ports, override it from the environment (for example, `LISTENER_CANARY_PORT=9080`).

Deployment takes about 15–20 minutes, because creating and updating an Application Gateway is slow. Open `http://<gateway public IP>/app/home` in a browser to see the page of the server that answered. To add headers, use curl or a browser extension such as ModHeader.

Deployment uses Bicep (`main.bicep`, ARM API `Microsoft.Network/applicationGateways@2026-03-01`). The advanced routing commands (`az network application-gateway advanced-routing-set` / `advanced-routing-map`) are available in Azure CLI 2.92.0 and later. Use them to read the deployed condition sets and rules (see section 5.1 of the guide). They do not show the pool weights, priority pools, or Least Connections, and their update commands must not be used on this gateway (see Notes; read those settings with `az rest` at API 2026-03-01, guide section 5.1).

## The listeners

| Port | Rule / map | What it shows |
|---|---|---|
| 80 | `rule1` / `advancedRoutingMap1` | Condition-based routing: header, path, query string, and User-Agent rules, a redirect, and a default pool (`pool-web`) |
| 8080 | `rule-canary` / `canaryMap` | Canary: weighted distribution, `pool-web` 90% / `pool-canary` 10% |
| 8090 | `rule-priority` / `priorityMap` | Priority-based selection: `pool-primary` first, `pool-standby` when the primary is unhealthy |
| 8100 | `rule-flag` / `flagMap` | Feature flag: `X-Feature: new` goes to `pool-flag-on`, everything else to `pool-flag-off` |
| 8110 | `rule-rr` / `pool-rr` | Server selection: Round Robin over two fast servers |
| 8120 | `rule-rr-slow` / `pool-rr-slow` | Server selection: Round Robin with one slow server |
| 8130 | `rule-lc` / `pool-lc` | Server selection: Least Connections over the same slow and fast servers |
| 8140 | `rule-affinity` / `pool-affinity` | Cookie-based affinity: a client that sends the affinity cookie back stays on one of two servers |

### Canary (port 8080)

The rule `canary-split` sends every request on port 8080 to `pool-web` 90% / `pool-canary` 10% (weighted distribution in an advanced rule). It does not filter by URI.

```text
client --:8080--> listener-canary --> rule-canary (Advanced)
                                            |
                                            v   map canaryMap
                                  rule: canary-split  (path ^/ = every request)
                                            |   WeightedDistribution
                              +-------------+-------------+
                              |                           |
                        weight 90                   weight 10
                              |                           |
                              v                           v
                     pool-web (VM1 :8080)        pool-canary (VM2 :8080)
                     current version             new version
```

The server of `pool-canary` (`srv-canary`) runs on VM 2 (192.168.1.11), port 8080. The server of `pool-web` (`srv-web`) runs on VM 1, port 8080. They answer differently on the same port, so they need different IP addresses. Whether VM 2 could use a different port instead has not been tested (in an advanced rule each pool can have its own backend settings).

### Priority-based selection (port 8090)

The rule `rule-priority` (Advanced, priority 300) uses the map `priorityMap`. In the map, the rule `priority-split` matches every path and uses `pool-primary` (`srv-primary` on VM 2, port 8088, priority 1). When the healthy servers of `pool-primary` fall below the minimum healthy percentage of 60%, it switches to `pool-standby` (`srv-standby` on VM 1, port 8088, priority 2). The default target is `pool-standby`. Each pool has one server, so the switch is for the whole pool.

- Check: `AGW_PUBLIC_IP=<IP> ./canary-check.sh priority /app/home 100`
- Stop and restore by hand: `az vm run-command invoke -g rg-agw-advrouting-demo -n agwdemo-backend-canary --command-id RunShellScript --scripts "systemctl stop agw-srv@srv-primary"` stops the server `srv-primary` on VM 2. The switch takes about 2–3 minutes. `systemctl start agw-srv@srv-primary` restores it, and requests go to `pool-primary` again. The server serves port 8090 only, so the other ports are not affected.
- The simulator's "Test requests" button sends the request in the form (method, path, query, and headers, the same as "Send request") the chosen number of times and counts which pool and server answered (for example `pool-primary › srv-primary`). The results appear under "Real response". A request with no response within 10 seconds is counted as failed.

### Feature flag (port 8100)

The client turns the flag on with a header. Requests with `X-Feature: new` go to `pool-flag-on` (`srv-flag-on`, VM 2 port 8089). Everything else goes to the default `pool-flag-off` (`srv-flag-off`, VM 1 port 8089). Check: `curl -H "X-Feature: new" http://<gateway public IP>:8100/`. Exact header values are case-sensitive: `X-Feature: NEW` goes to `pool-flag-off` (checked on the real gateway on 2026-11-26). Regex conditions, by contrast, ignore case (see Notes).

This is not an A/B test: the client chooses, and there is no random split. A statistical A/B test is tracked in issue #27.

### Server selection (ports 8110 / 8120 / 8130)

These three ports show how the gateway picks a server inside one pool, and what happens when one server is stuck (a hot spot). Each port has a Basic rule and one pool with two servers.

| Port | Rule / pool | Servers (`x-backend-srv`) | What it shows |
|---|---|---|---|
| 8110 | `rule-rr` / `pool-rr` | `srv-rr-a` (VM 1 :8087), `srv-rr-b` (VM 2 :8087), both fast | Round Robin: the servers take turns |
| 8120 | `rule-rr-slow` / `pool-rr-slow` | `srv-slow` (VM 1 :8086, waits 3 s), `srv-fast` (VM 2 :8086) | Round Robin with a slow server: about half of the requests wait 3 s |
| 8130 | `rule-lc` / `pool-lc` | the same two servers as 8120 | Least Connections: new requests avoid the slow server |

```bash
AGW_PUBLIC_IP=<IP> ./lb-check.sh rr /app/home 100 6   # about half each, short total time
AGW_PUBLIC_IP=<IP> ./lb-check.sh rr-slow /app/home 100 6   # srv-slow about half, total about 25 s or more
AGW_PUBLIC_IP=<IP> ./lb-check.sh lc /app/home 100 6   # srv-slow 10 or fewer, total much shorter than rr-slow
```

- `lb-check.sh` keeps 6 requests open at a time and prints the count, share, and average time per server, then the total time. Least Connections only differs from Round Robin while a slow server still holds earlier requests, so the requests must overlap. `canary-check.sh` sends one at a time and cannot show it.
- The simulator's "Test requests" button does the same from the browser (6 at a time) and shows the total time and the average per server. The presets are "Round Robin (port 8110)", "Round Robin with a slow server (port 8120)", and "Least Connections (port 8130)".
- Test one port at a time. 8120 and 8130 share the same two servers, so requests on one port change the open connections the other sees.
- `srv-slow` waits 3 s on every request except `/healthz`. That is shorter than the probe timeout (20 s), so the slow server stays healthy. A server that stops answering is taken out by the health probe with either algorithm; Least Connections helps when a server is slow but still passes its probe.
- Least Connections is not applied while cookie-based affinity is on. The backend settings `hs-8086` and `hs-8087` keep it off.
- The algorithm is set on the pool: `serverSelectionAlgorithm: 'LeastConnections'` on `pool-lc`. This preview property is not in the public API spec or the Bicep types. It was found by changing a pool in the portal and comparing the gateway before and after (`docs/superpowers/specs/2026-11-25-server-selection-demo-design.md`).
- Servers are added at first boot (cloud-init). An environment deployed before this change needs `./cleanup.sh` and `./deploy.sh` again. The same applies to an environment deployed before the `srv-` rename, because the VM bootstrap (cloud-init) changed.

Pools keep the names of the gateway's backend pools, as the portal shows them (`pool-web`). Servers, the Node.js processes, are named separately and start with `srv-` (`srv-web`); the `x-backend-srv` header shows the server name. `pool-primary` / `pool-standby` (port 8088) and `pool-flag-on` / `pool-flag-off` (port 8089) each have a server of their own (`srv-primary`, `srv-standby`, `srv-flag-on`, `srv-flag-off`). Stopping one of them does not affect the other ports.

### Cookie affinity (port 8140)

Port 8140 shows cookie-based affinity. `rule-affinity` (Basic) sends requests to `pool-affinity`, two servers on backend port 8084: `srv-aff-a` (VM 1) and `srv-aff-b` (VM 2). Its backend settings `hs-8084` have `cookieBasedAffinity: 'Enabled'`; every other backend setting keeps affinity off.

- Without a cookie, Round Robin spreads the requests over both servers.
- The first answer sets the affinity cookie (`ApplicationGatewayAffinity`). A client that sends it back reaches the same server every time.

```bash
curl -s -o /dev/null -D - http://<IP>:8140/app/home | grep -i x-backend-srv                    # srv-aff-a or srv-aff-b, alternating
curl -s -c jar -b jar -o /dev/null -D - http://<IP>:8140/app/home | grep -i x-backend-srv      # repeat: the same server each time
```

The simulator's preset "Cookie affinity (port 8140)" explains this, but its test requests come from the browser, which cannot send the cookie, so they spread over both servers. Use curl or `deploy/e2e.sh` (C3–C5) to see the stickiness.

## Tests

```bash
node --test backend/server.test.js tests/simulator.test.mjs tests/docs.test.mjs tests/pools-conf.test.mjs tests/scripts.test.mjs
```

- `backend/server.test.js`: the backend's delay, health check, and CORS preflight.
- `tests/simulator.test.mjs`: the simulator in headless Chrome. It checks that the prediction follows the request form (headers, method, path, query, client IP) when "Send request" or "Send test requests" is pressed, that test requests send the form's request (against a local stand-in gateway), that ports 8080, 8090, and 8110–8140 say they do not route by the request, that port 8140 explains cookie affinity, that the rule editor counts the 100-rule limit per map and accepts RE2 flags such as `(?i)` (but not lookahead), that the diagram's listener follows the request's port (also when WAF blocks it), and that saved settings load as saved. It is skipped when Chrome is not found; set `CHROME_PATH` to point at it.
- `tests/pools-conf.test.mjs`: the backend server lists (`backend/pools.conf`, `backend/pools-canary.conf`) have five fields per line and unique ports, `srv-aff-a` / `srv-aff-b` are on 8084, and cookie-based affinity is on only for `hs-8084` in `deploy/main.bicep`.
- `tests/docs.test.mjs`: every h1–h4 in the docs pages links to itself, ids are unique, and the English and Japanese pages use the same anchors.
- GitHub Actions (`.github/workflows/test.yml`) runs the same command on every pull request and on pushes to `main`.

## Notes

- WAF runs before routing. A request whose User-Agent contains `agw-block-demo` gets 403 from any client. The rule is in the template as `BlockDemoUA` (priority 12).
  ```bash
  curl -i -A "agw-block-demo" http://<gateway public IP>/app/home   # → 403
  curl -i http://<gateway public IP>/app/home                        # → 200
  ```
  The source IP rule (`BlockDemoIp`) is also there. Source IPs differ per environment, so the demo uses the User-Agent rule.
- Known issue: a POST without a body is blocked by WAF (managed rules, DRS 2.1) and returns 403. A POST with a JSON body, GET, and PUT pass. The partner scenario in the tests and the simulator uses GET. The rule ID that blocks it has not been identified.
- Checked with `deploy/e2e.sh` on 2026-11-30 (36 checks pass):
  - Regex conditions (`propertyValueMatcher`) ignore case: the gateway fills in `ignoreCase: true` and `negate: false` when the template omits them. `/APP/home`, `X-Tenant-Id: CUSTOMER-1`, and a User-Agent with `IPHONE` match. Exact values (`propertyValues`) are case-sensitive (`Fabrikam`, `X-Feature: NEW`, `campaign=SUMMER`, `Campaign=summer` do not match). The simulator matches the same way (#149). With `ignoreCase: false` a regex condition is case-sensitive. With `negate: true` it matches when the pattern does not, and also when the header or query name is missing; `negate` applies after `ignoreCase` (checked on 2026-12-01 with `e2e.sh` G, #152; the simulator matches the same way).
  - Headers: a duplicate header matches if any copy matches (in either order); a comma-joined value (`other, fabrikam`) does not; spaces around a value are trimmed.
  - Paths: `/app/../api/orders` is blocked by WAF (403); `/api/./orders` is normalized and matches.
  - Query strings: with a duplicate name, any value matches; an encoded value (`sum%6Der`) is decoded before matching. The redirect keeps the query string as sent.
  - The WAF User-Agent rule returns 403 on all seven listeners (port 8140, added later, is checked by `e2e.sh` too).
  - Changing the canary weights (70:30 → 50:50 → 0:100 → 90:10, `CANARY_STEPS`) dropped no request: a monitor on VM 1 saw 0 failures in 2,240 requests each to ports 8080 and 80. Each update took 24–56 s, and the split changed before the update finished. Run section D from Azure, or from a network you trust: on a home network, about 1 in 10 connections timed out on every port even without any change, while the same Mac over phone tethering and VM 1 in Azure saw none (0 of 400 per port). The drops were on that network path (router or ISP), not in the gateway. Over tethering, the same Mac ran all of D with no failure (44 checks pass).
  - During a weight change, in-flight requests are not cut: responses still on their way finish and carry `Connection: close`. Idle keep-alive connections are closed without notice, so a client that does not retry gets one error on its next request (section E, `INFLIGHT=1`; 2026-11-30, three runs). Responses that took 15 s (`SLOW_DELAY_MS=15000`) also finished in full. Details: [FAQ](https://koudaiii.com/agw-advanced-routing-demo/agw-e2e-faq.html#inflight).
  - Azure CLI 2.93.0 cannot be used to change this gateway: a no-op `advanced-routing-map rule update` (same priority) removed every multi-pool setting (canary weights, priority pools, Least Connections), and port 8080 went 100% to `srv-canary` until `deploy.sh` ran again (#148). `e2e.sh` uses `az rest` with API 2026-03-01 instead.
- Cookie affinity, checked on 2026-12-01 over phone tethering (`e2e.sh` A–C: 39 checks pass; with `POOL_AFFINITY=1`: 44 pass):
  - Port 8140: without a cookie, 100 requests went 51 to `srv-aff-a` and 49 to `srv-aff-b`; with a cookie jar, all 100 went to one server. The gateway sets only `ApplicationGatewayAffinity=<32 hex digits>; Path=/` (no `Secure` over HTTP). Sending the issued value back reaches the same server, also through another gateway instance, with no `Set-Cookie`; a value the gateway did not issue is treated like no cookie and gets a new one. The gateway forwards the cookie to the backend unchanged.
  - Weighted pool selection (section F): with affinity on for `hs-pool-web`, a client gets `ApplicationGatewayPoolAffinity` as well. After 10:90 it stayed on `srv-web` (100 of 100) while requests without a cookie went 90% to `srv-canary`; after 0:100 it moved to `srv-canary` (100 of 100). Weight 0 invalidates the pool cookie, as Learn's advanced load balancing page says; the first version of F expected otherwise at 0:100 and failed, then was changed.
  - A browser page cannot send or read this cookie (`Cookie` cannot be set from a script, `Set-Cookie` is never exposed, and the request from a local file is cross-site), so the simulator's requests to 8140 always spread over both servers. The simulator shows the curl commands to check it.
- ARM API facts (checked 2026-11-20): the template validates with API versions 2026-03-01, 2026-05-01, and 2026-07-01. An advanced rule accepts a single pool (`backendAddressPool`) or several pools (`backendAddressPoolsAndSettings` + `poolSelectionAlgorithm`). With only `loadDistributionPolicy`, ARM rejects it with `ApplicationGatewayAdvancedRoutingRuleMustReference`. Bicep 0.49.2 flags `loadDistributionPolicy` with BCP037.
- The Microsoft Learn page also says "During the public preview, the service supports only header-based conditions". If creating a Path, QueryString, ClientIP, or Method condition fails, change that rule to header conditions only.
- Cleanup: `deploy/cleanup.sh` deletes the resource group (asks for the group name first). `deploy/cleanup.sh --dry-run` only lists the resources; `--yes` skips the prompt.

## References

Official Microsoft Learn pages behind this repository. When they disagree with this repository, the pages are right; preview features change.

- [Advanced routing rules on Azure Application Gateway (Preview)](https://learn.microsoft.com/azure/application-gateway/advanced-rules): hierarchy (map, rules, condition sets, conditions), condition types, limits, and RE2 regular expressions
- [Advanced load balancing on Azure Application Gateway (Preview)](https://learn.microsoft.com/azure/application-gateway/advanced-load-balancing): weighted and priority-based pool selection, Round Robin / Weighted Round Robin / Least Connections, the limits (up to five pools, v2 SKUs, Basic and Advanced rules and a map's default action), and that weighted distribution does not look at pool health
- [Azure Application Gateway backend settings configuration](https://learn.microsoft.com/azure/application-gateway/configuration-http-settings): cookie-based affinity (Least Connections is not applied while it is on) and Dedicated Backend Connection
- [Microsoft.Network/applicationGateways (Bicep / ARM template reference)](https://learn.microsoft.com/azure/templates/microsoft.network/applicationgateways): properties used in `deploy/main.bicep`, such as `cookieBasedAffinity` and `dedicatedBackendConnection`
- [Tutorial: Configure header-based routing with the Azure portal](https://learn.microsoft.com/azure/application-gateway/configure-advanced-routing-rule): creating an advanced rule by hand in the portal
- [az network application-gateway advanced-routing-map](https://learn.microsoft.com/cli/azure/network/application-gateway/advanced-routing-map?view=azure-cli-latest): list and manage advanced routing maps
- [az network application-gateway advanced-routing-map rule](https://learn.microsoft.com/cli/azure/network/application-gateway/advanced-routing-map/rule?view=azure-cli-latest): list and manage the rules of a map
- [az network application-gateway advanced-routing-set](https://learn.microsoft.com/cli/azure/network/application-gateway/advanced-routing-set?view=azure-cli-latest): show and manage condition sets
- [Azure CLI release notes (November 03, 2026, version 2.92.0)](https://learn.microsoft.com/cli/azure/release-notes-azure-cli?view=azure-cli-latest#november-03,-2026): the advanced routing commands were added in Azure CLI 2.92.0
- [Troubleshoot backend health issues in Azure Application Gateway](https://learn.microsoft.com/troubleshoot/azure/application-gateway/application-gateway-backend-health-troubleshooting#backend-health-status-unhealthy): 502 responses and unhealthy backends
