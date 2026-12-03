---
name: agw-advanced-routing-workshop
description: Run the Azure Application Gateway Advanced Routing workshop in this repo end to end — prerequisites, Bicep deploy, scenario verification with test.sh, end-to-end checks with e2e.sh, live demos (header/path/IP/method/query/UA rules, WAF-before-routing, redirect, weighted canary, server selection (Round Robin / Least Connections on ports 8110–8130), priority-based failover, feature flag, multi-pool distribution simulation), expected results, known issues, and cleanup. Use when the user asks to run, present, rehearse, or troubleshoot this Application Gateway advanced rules demo or workshop.
---

# Application Gateway Advanced Routing workshop

A Japanese version of this document is in `SKILL_ja.md` in the same directory. Answer in the language the user writes in.

This repository demonstrates [Advanced rules (preview)](https://learn.microsoft.com/azure/application-gateway/advanced-rules) and [Advanced load balancing (preview)](https://learn.microsoft.com/azure/application-gateway/advanced-load-balancing) on a real gateway. Run the workshop in this order.

1. Check the prerequisites
2. Deploy (Bicep, about 15–20 minutes)
3. Verify (`test.sh`)
4. Live demo (rules, WAF, redirect)
5. Canary, priority-based selection, feature flag, server selection, and cookie affinity (ports 8080, 8090, 8100, 8110–8140)
6. Load distribution simulation (simulator only)
7. Clean up

The working directory is the **repository root**. Ask the user before every Azure operation: it costs money and takes minutes.

## 1. Prerequisites

```bash
az account show --query "{sub:name, id:id, user:user.name}" -o table   # is this the right subscription?
az provider show -n Microsoft.Network --query registrationState -o tsv   # must be Registered
```

- The deployment uses Bicep through `deploy.sh` (`deploy/main.bicep`, ARM API `Microsoft.Network/applicationGateways@2026-03-01`). Check Bicep with `az bicep version`. ARM validation also passes with 2026-05-01 and 2026-07-01; no new advanced-rule feature was found there.
- The advanced routing CLI commands (`az network application-gateway advanced-routing-set` / `advanced-routing-map`, Core, GA) are available in Azure CLI 2.92.0 and later. Use them to read the deployed maps, rules, and condition sets (guide section 5.1). They do not show pool weights, priority pools, or Least Connections; read those with `az rest` at API 2026-03-01 (guide section 5.1), and never use the CLI update commands here (see Known issues).
- `deploy.sh` generates an SSH key (`~/.ssh/id_ed25519.pub`) when there is none.
- No parameters are needed.
- Weighted and priority-based pool selection are Advanced load balancing features. In an advanced rule they work without any feature registration (confirmed on the real gateway on 2026-11-20).

## 2. Deploy

```bash
cd deploy
./deploy.sh
```

On success the last lines include `Done. Frontend: http://<IP>/`. `deploy.sh` does the following.

- Generates two bootstrap files with `make-cloud-init.sh` (each embeds `backend/server.js`): `cloud-init.yaml` (backend VM 1) and `cloud-init-canary.yaml` (canary VM 2, from `backend/pools-canary.conf`)
- Creates the resource group `rg-agw-advrouting-demo`
- Deploys `main.bicep`:
  - VNet (`appgw` 192.168.0.0/24, `backend` 192.168.1.0/24), backend NSG, NAT gateway (StandardV2, attached to the backend subnet)
  - Backend VM 1 (Ubuntu 24.04, static IP 192.168.1.10, ten Node.js processes on ports 8080–8083, 8084 (`srv-aff-a`), 8085, 8086 (`srv-slow`, 3 s), 8087 (`srv-rr-a`), 8088 (`srv-standby`), and 8089 (`srv-flag-off`))
  - Canary VM 2 (static IP 192.168.1.11, `srv-canary` on port 8080, `srv-aff-b` on 8084, `srv-fast` on 8086, `srv-rr-b` on 8087, `srv-primary` on 8088, `srv-flag-on` on 8089)
  - WAF policy (Prevention, DRS 2.1, custom rules `BlockDemoIp` and `BlockDemoUA`)
  - Application Gateway (WAF_v2) with eight listeners. Four have an advanced rule and its own map; three (8110–8130) have a Basic rule for server selection; one (8140) has a Basic rule with cookie-based affinity:

| Port | Listener | Rule | Map | Contents |
|---|---|---|---|---|
| 80 | `listener-http` | `rule1` | `advancedRoutingMap1` | Five rules (partner 10, tenant 20, api-v2 30, campaign 40, mobile 60), default `pool-web` |
| 8080 | `listener-canary` | `rule-canary` | `canaryMap` | Rule `canary-split` (every path): `pool-web` 90 / `pool-canary` 10, `WeightedDistribution`. Default `pool-canary` |
| 8090 | `listener-priority` | `rule-priority` | `priorityMap` | Rule `priority-split` (every path): `pool-primary` (priority 1) then `pool-standby` (priority 2), `PriorityAware`, minimum healthy 60%. Default `pool-standby` |
| 8100 | `listener-flag` | `rule-flag` | `flagMap` | Rule `flag-on` (`X-Feature: new`) → `pool-flag-on`. Default `pool-flag-off` |
| 8110 | `listener-rr` | `rule-rr` (Basic) | — | `pool-rr`: `srv-rr-a` / `srv-rr-b` (8087), Round Robin |
| 8120 | `listener-rr-slow` | `rule-rr-slow` (Basic) | — | `pool-rr-slow`: `srv-slow` (3 s) / `srv-fast` (8086), Round Robin |
| 8130 | `listener-lc` | `rule-lc` (Basic) | — | `pool-lc`: the same servers as 8120, `serverSelectionAlgorithm: 'LeastConnections'` |
| 8140 | `listener-affinity` | `rule-affinity` (Basic) | — | `pool-affinity`: `srv-aff-a` / `srv-aff-b` (8084), Round Robin; `hs-8084` has `cookieBasedAffinity: 'Enabled'` |

The backends can take a few minutes to become healthy. Check:

```bash
az network application-gateway show-backend-health -g rg-agw-advrouting-demo -n agwdemo-agw -o table
```

## 3. Verify

```bash
cd deploy && AGW_PUBLIC_IP=<public IP printed by deploy.sh> ./test.sh
```

`AGW_PUBLIC_IP` is the Application Gateway's public IP address (for example, `203.0.113.10`), without a port. `deploy.sh` prints it at the end; to look it up later, run `az network public-ip show -g rg-agw-advrouting-demo -n agwdemo-agw-pip --query ipAddress -o tsv`. `canary-check.sh` and `lb-check.sh` take the listener name as their first argument (`http`, `canary`, `priority`, `flag`, `rr`, `rr-slow`, `lc`, `affinity`). Each listener's port is `LISTENER_<NAME>_PORT` in `deploy/listeners.sh`, the same as `main.bicep`; for a gateway with other ports, override it from the environment (for example, `LISTENER_CANARY_PORT=9080`).

**Expected results** (confirmed on the real gateway; they do not depend on the source IP):

| Scenario | Expected | Why |
|---|---|---|
| Default | 200 srv-web | Default pool |
| Tenant | 200 srv-tenant | `X-Tenant-Id: customer-*` and `/app` |
| Partner | 200 srv-partner | `X-Partner-Id` matches (sent with GET) |
| API v2 | 200 srv-api-v2 | `X-Api-Version: 2.0` and `/api/orders` |
| Encoded path | 200 srv-api-v2 | `/api%2Forders` is decoded, then matched |
| Canary (:8080 90:10) | 200 srv-web or srv-canary | All of port 8080 is split 90% / 10%. One request lands on one of them |
| Campaign | 302 (`https://www.contoso.com/campaign?campaign=...`) | The campaign condition (priority 40) matches |
| Feature flag off | 200 srv-flag-off | Port 8100, no `X-Feature: new` header. Default of `flagMap` |
| Feature flag on | 200 srv-flag-on | Port 8100 with `X-Feature: new`. Rule `flag-on` (priority 10) |
| Mobile | 200 srv-mobile | iPhone User-Agent |
| Round Robin (:8110) | 200 srv-rr-a or srv-rr-b | Two fast servers in `pool-rr` |
| RR slow (:8120) | 200 srv-fast, or srv-slow after 3 s | Round Robin over a slow and a fast server |
| Least conn (:8130) | 200 srv-fast, or srv-slow after 3 s | One request can reach either; use `lb-check.sh` for counts |
| WAF block (UA) | 403 | `curl -A agw-block-demo`. WAF blocks it before routing (`BlockDemoUA`) |

`test.sh` prints the `x-backend-srv` header: the name of the server (Node.js process) that answered. Pools keep the names of the gateway's backend pools, as the portal shows them (`pool-web`); servers are named separately and start with `srv-` (`srv-web`). `pool-primary` / `pool-standby` (8088) and `pool-flag-on` / `pool-flag-off` (8089) each have a server of their own (`srv-primary`, `srv-standby`, `srv-flag-on`, `srv-flag-off`).

### End-to-end checks (`e2e.sh`)

`test.sh` replays the scenarios; `deploy/e2e.sh` checks the behavior the simulator only assumes and prints PASS / FAIL / OBSERVE. How to run it, what each section checks, how to read the results, and what went wrong on real runs are in the e2e FAQ: `docs/agw-e2e-faq.html` (published: https://koudaiii.com/agw-advanced-routing-demo/agw-e2e-faq.html). Read it before running D, E, or F.

```bash
AGW_PUBLIC_IP=<IP> ./deploy/e2e.sh                                   # A-C: changes nothing on the gateway
AGW_PUBLIC_IP=<IP> CANARY_STEPS="70:30 50:50 0:100" ./deploy/e2e.sh  # also D: canary weights changed live
AGW_PUBLIC_IP=<IP> INFLIGHT=1 ./deploy/e2e.sh                        # also E: in-flight requests during a weight change
AGW_PUBLIC_IP=<IP> POOL_AFFINITY=1 ./deploy/e2e.sh                   # also F: weighted pools with cookie affinity
AGW_PUBLIC_IP=<IP> MATCHER=1 ./deploy/e2e.sh                         # also G: regex options ignoreCase / negate
```

- D, E, F, and G change the gateway for a while through `az rest` (needs `az login` and python3) and put it back at the end, also after a failure.
- Run D-G over phone tethering or from Azure. On some home networks about 1 in 10 new connections times out, which fails these checks for reasons unrelated to the gateway. Check the client IP the gateway sees (`x-forwarded-for` in the backend's JSON) to confirm the network in use.

## 4. Live demo

Open `agw-routing-simulator.html` in a browser and enter `http://<gateway public IP>` as the gateway URL. The simulator then shows its prediction next to the real response (`backend/server.js` has CORS enabled). The simulator shows English or Japanese from the browser language; the language link in the header switches it.

- In live mode the prediction uses the source IP that the gateway sees (`X-Forwarded-For`), not the IP of the preset.
- A browser cannot set the User-Agent header. Show the "Mobile" and "WAF block" scenarios with `curl -A`.

Suggested order:

1. **Default and a matching rule**: send the "Tenant" and "API v2" presets and show that the real `x-backend-srv` equals the server in the prediction (shown as pool › server).
2. **Priority**: build a request that matches both the partner rule (10) and the tenant rule (20), and show that the lower number wins.
3. **Path normalization**: with "Encoded path", show that `/api%2Forders` is decoded and matches.
4. **Redirect**: send "Campaign" and check the 302 and the Location header (the query string is kept).
5. **WAF runs before routing**: see the next section.

### WAF block

WAF blocks a request before routing. Use the User-Agent rule `BlockDemoUA` (priority 12) that the template creates. It works from any client and needs no CLI changes.

```bash
curl -i -A "agw-block-demo" http://<gateway public IP>/app/home   # → 403 (blocked before routing)
curl -i http://<gateway public IP>/app/home                        # → 200 (for comparison)
```

The simulator predicts the same result with the "WAF block" preset. `BlockDemoIp` (198.51.100.0/24, by source IP) is also in the template; source IPs differ per environment, so the demo uses the User-Agent rule.

## 5. Canary, priority-based selection, feature flag, and server selection

### Canary (port 8080)

```bash
cd deploy && AGW_PUBLIC_IP=<IP> ./canary-check.sh canary /app/home 100   # → about 90 srv-web, 10 srv-canary (measured: 91 / 9)
cd deploy && AGW_PUBLIC_IP=<IP> ./canary-check.sh http /app/home 100   # → port 80: advanced rules, no split
```

The weights are expected values. With few requests the counts drift from 90 / 10.

```text
 VM1 (192.168.1.10)                      VM2 (192.168.1.11)
 +----------------------------+          +----------------------------+
 | :8080 srv-web (current)    |          | :8080 srv-canary (new)     |
 | :8081 srv-partner          |          +----------------------------+
 | :8082 srv-tenant           |
 | :8083 srv-api-v2           |
 | :8085 srv-mobile           |
 +----------------------------+

 Port 8080: listener-canary -> rule-canary -> canaryMap -> canary-split
            -> WeightedDistribution (pool-web 90 / pool-canary 10)
```

- `srv-web` (in `pool-web`) runs on VM 1 port 8080. `srv-canary` (in `pool-canary`) answers differently on the same port, so it needs **another IP address** and runs on VM 2 (192.168.1.11) port 8080.
- In an advanced rule each pool can have its own backend settings. Both pools use `hs-pool-web` (port 8080). Whether VM 2 could use another port instead has not been tested.

### Priority-based selection (port 8090)

`pool-primary` (VM 2, priority 1) is used while it meets the minimum healthy percentage of 60%. Otherwise `pool-standby` (VM 1, priority 2) is used. Each pool has one server, so only a whole-pool switch can be shown.

| State | Expected | How |
|---|---|---|
| Normal | All 100 requests to `srv-primary` (VM 2 :8088) | `AGW_PUBLIC_IP=<IP> ./canary-check.sh priority /app/home 100` |
| `srv-primary` stopped | After about 2–3 minutes, all 100 to `srv-standby` (VM 1 :8088) | Stop with the command below, wait 2–3 minutes |
| Restored | All 100 back to `srv-primary` | Start with the command below, wait 2–3 minutes |

```bash
# stop (srv-primary on VM 2)
az vm run-command invoke -g rg-agw-advrouting-demo -n agwdemo-backend-canary --command-id RunShellScript --scripts "systemctl stop agw-srv@srv-primary"
# restore
az vm run-command invoke -g rg-agw-advrouting-demo -n agwdemo-backend-canary --command-id RunShellScript --scripts "systemctl start agw-srv@srv-primary"
```

- Without stopping `srv-primary` on VM 2, every request keeps going to the primary and the failover cannot be seen.
- `agw-srv@srv-primary` (VM 2 :8088) serves port 8090 only, so stopping it does not affect 8080, 8100, or 8110–8130. Start it again after the check.
- The simulator's "Test requests" button sends the request in the form (method, path, query, and headers, the same as "Send request") the chosen number of times. Select the "Priority (port 8090)" preset first to count Primary / Standby. While sending, the button becomes "Cancel". Results are shown under "Real response", 50 at a time. A request with no response within 10 seconds is counted as failed.

### Feature flag (port 8100)

The client turns the flag on with a header. The rule `flag-on` (priority 10) sends requests with the header `X-Feature: new` to `pool-flag-on` (`srv-flag-on`, VM 2 port 8089). Everything else goes to the map default `pool-flag-off` (`srv-flag-off`, VM 1 port 8089).

| Request | Expected |
|---|---|
| `:8100/` (no header) | srv-flag-off (flag off, default) |
| `:8100/` + `X-Feature: other` | srv-flag-off (flag off, default) |
| `:8100/` + `X-Feature: new` | srv-flag-on (flag on) |
| `:80/` + `X-Feature: new` | srv-web (port 80 has no feature flag rule) |

```bash
curl -s -D - -o /dev/null -H "X-Feature: new" http://<gateway public IP>:8100/ | grep -i x-backend-srv
```

- The simulator's "Feature flag (off)" and "Feature flag (on)" presets predict the same.
- This is not an A/B test: the client chooses, and there is no random split. A statistical A/B test (random split with sticky assignment) is tracked in issue #27.

### Server selection (ports 8110 / 8120 / 8130)

These ports show how the gateway picks a server inside one pool, and what happens when one server is stuck (a hot spot). Each port has a Basic rule and one pool with two servers. `x-backend-srv` shows the server that answered.

| Port | Rule / pool | Servers | Expected (100 requests, 6 at a time) |
|---|---|---|---|
| 8110 | `rule-rr` / `pool-rr` (Round Robin) | `srv-rr-a` (VM 1 :8087), `srv-rr-b` (VM 2 :8087) | About half each, short total time |
| 8120 | `rule-rr-slow` / `pool-rr-slow` (Round Robin) | `srv-slow` (VM 1 :8086, waits 3 s), `srv-fast` (VM 2 :8086) | `srv-slow` 35–65, total about 25 s or more |
| 8130 | `rule-lc` / `pool-lc` (Least Connections) | the same two servers as 8120 | `srv-slow` 10 or fewer, total much shorter than 8120 |

```bash
cd deploy && AGW_PUBLIC_IP=<IP> ./lb-check.sh rr /app/home 100 6
cd deploy && AGW_PUBLIC_IP=<IP> ./lb-check.sh rr-slow /app/home 100 6
cd deploy && AGW_PUBLIC_IP=<IP> ./lb-check.sh lc /app/home 100 6
```

- Least Connections only differs from Round Robin while the slow server still holds earlier requests. `lb-check.sh` and the simulator's test requests keep 6 open at a time; `canary-check.sh` sends one at a time and cannot show it.
- Test one port at a time: 8120 and 8130 share the same two servers.
- The 3 s delay is shorter than the probe timeout (20 s), so `srv-slow` stays healthy. A server that stops answering is removed by the health probe with either algorithm; Least Connections helps when a server is slow but still passes its probe.
- Least Connections is not applied while cookie-based affinity is on; `hs-8086` and `hs-8087` keep it off.
- The algorithm is the pool's `serverSelectionAlgorithm: 'LeastConnections'` (`pool-lc`). It is a preview property, not in the public API spec or the Bicep types; it was found by changing a pool in the portal and comparing the gateway before and after.
- The new processes come from cloud-init at first boot. An environment deployed before this change needs `./cleanup.sh` and `./deploy.sh` again.
- Simulator presets: "Round Robin (port 8110)", "Round Robin with a slow server (port 8120)", "Least Connections (port 8130)".

### Cookie affinity (port 8140)

Without a cookie, requests alternate between `srv-aff-a` (VM 1) and `srv-aff-b` (VM 2). The first answer sets the affinity cookie (`ApplicationGatewayAffinity`); a client that sends it back reaches the same server every time.

```bash
curl -s -o /dev/null -D - http://<IP>:8140/app/home | grep -i x-backend-srv                 # alternates
curl -s -c jar -b jar -o /dev/null -D - http://<IP>:8140/app/home | grep -i x-backend-srv   # repeat: same server
```

- The simulator's preset "Cookie affinity (port 8140)" explains it. Its test requests come from the browser and cannot send the cookie, so they spread over both servers; show the stickiness with curl.
- `deploy/e2e.sh` checks it (C3: both servers without a cookie, C4: one server with the cookie jar, C5: the cookies set). With `POOL_AFFINITY=1`, section F also checks weighted pool selection with affinity on the canary (see the e2e FAQ, `docs/agw-e2e-faq.html`, section "What does F check"). Weight changes move only new sessions; a weight of 0 invalidates that pool's cookie and its clients move (checked 2026-12-01).

## 6. Load distribution simulation (simulator)

```text
                  matched rule
                        |
                        v
              pool selection algorithm
              |                   |
              v                   v
   Weighted                   Priority
   Pool A: weight 8 (80%)     Priority 1 = primary (while it qualifies)
   Pool B: weight 2 (20%)     Priority 2 = standby (when the primary does not)
   shares stay the same       the minimum healthy percentage
   even when unhealthy        decides whether a pool qualifies
```

The "Load distribution: pool selection → server selection" section of `agw-routing-simulator.html` is a **simulation only**. It does not change the real gateway. On the real gateway only the pools of ports 8110–8130 have two servers.

- Presets: canary 90:10 on port 8080 (same as the real gateway), weights 8:2, priority (1 of 5 unhealthy → primary, 3 of 5 unhealthy → standby), WRR 6:3:1 (all healthy / the weight 6 server unhealthy)
- Expected values (same as the documentation): 90:10 → 90/10, 8:2 → 80/20. WRR 6:3:1 all healthy → 60/30/10, weight 6 unhealthy → 75/25. Priority with minimum healthy 60%: 1 of 5 unhealthy stays on the primary, 3 of 5 unhealthy goes to the standby.

Documentation sections: "Pool selection algorithm", "Server selection algorithm", "How requests are distributed" (advanced-load-balancing).

## 7. Clean up

```bash
cd deploy && ./cleanup.sh             # lists the resources, asks for the group name, then deletes the resource group
cd deploy && ./cleanup.sh --dry-run   # lists the resources only
cd deploy && ./cleanup.sh --yes       # deletes without the prompt (needed when there is no terminal)
```

`cleanup.sh` runs `az group delete -n rg-agw-advrouting-demo --yes --no-wait`, so the deletion finishes in the background after a few minutes (`az group exists -n rg-agw-advrouting-demo` returns `false` when it is done). The gateway (WAF_v2) and the VMs are billed while they run. Always delete them after the workshop.

## Known issues

- **A POST without a body returns 403**: a bodyless POST to `/api/orders` is blocked by a DRS 2.1 managed rule. A POST with a JSON body, GET, and PUT pass. The tests and the simulator use GET. The rule ID has not been identified.
- **ARM API facts (checked 2026-11-20)**: an advanced rule accepts a single pool (`backendAddressPool`) or several pools (`backendAddressPoolsAndSettings` + `poolSelectionAlgorithm`). With only `loadDistributionPolicy` (a Basic rule property), ARM rejects it with `ApplicationGatewayAdvancedRoutingRuleMustReference`. The public REST API specification (2026-03-01, 2026-05-01) does not list the multi-pool properties, so Bicep reports BCP037 warnings for them; the deployment still works.
- **A routing map needs at least one rule**: an empty `advancedRoutingRules` fails with `ApplicationGatewayAdvancedRoutingMapMustSpecifyAdvancedRoutingRules`. That is why `canaryMap` and `priorityMap` use a rule that matches every path (`^/`).
- **Changing `backend/server.js` or the server definitions changes the VM bootstrap data**: `deploy.sh` then fails on existing VMs with `PropertyChangeNotAllowed` (`osProfile.customData`). Delete the VMs (or the resource group) and deploy again.
- **Portal edits are lost on redeploy**: `deploy.sh` puts the gateway back to the template.
- **Do not change this gateway with the Azure CLI's `application-gateway` update commands**: Azure CLI 2.93.0 uses an API version without the multi-pool properties. A no-op `advanced-routing-map rule update` removed every multi-pool setting (canary weights, priority pools, Least Connections) on 2026-11-30 (#148). Use `deploy.sh`, or `az rest` with API 2026-03-01 as `e2e.sh` does.

## Talking points (mapped to the documentation)

| Topic | Documentation | Demo |
|---|---|---|
| Hierarchy (routing map → rule → condition set → condition) | advanced-rules: Architecture overview | `advancedRoutingMaps` / `advancedRoutingConditionSets` in `main.bicep` |
| Condition types (Header, QueryString, ClientIP, Method, Path) | advanced-rules: Supported condition types | The `test.sh` scenarios |
| Rules are evaluated in priority order; the first match wins | advanced-rules: Request flows | Priority 10 (partner) and 20 (tenant) |
| WAF runs before routing | advanced-rules | "WAF block" |
| Regular expressions (RE2) and path normalization | advanced-rules: Path, pattern matching | "Encoded path" |
| Weighted distribution (canary 90:10) | advanced-load-balancing: Weighted distribution | Port 8080, `canaryMap`, `canary-check.sh` |
| Priority-based selection and minimum healthy percentage | advanced-load-balancing: Priority-based selection | Port 8090, `priorityMap`, stop and start `srv-primary` on VM 2 |
| Header-based feature flag | advanced-rules: Use cases | Port 8100, `flagMap` |
| Server selection (RR, WRR, Least Connections) | advanced-load-balancing: Server selection | Ports 8110 / 8120 / 8130 with `lb-check.sh`, and the "Load distribution" section of the simulator (8120 / 8130 presets) |
| Cookie affinity and how it changes distribution (weights move new sessions only; weight 0 invalidates the pool cookie) | advanced-load-balancing: How session affinity affects distribution | Port 8140 with curl; `e2e.sh` C3-C5 and F (`POOL_AFFINITY=1`) |

## Design note: outbound traffic (NAT gateway)

- The backend VMs have no public IP. Inbound traffic from the internet is denied by the NSG default rules.
- Outbound traffic (apt and so on) goes through a NAT gateway (StandardV2, with its own StandardV2 public IP) attached to the backend subnet.
- The backend subnet has `defaultOutboundAccess: false` (a private subnet), so no default outbound IP is assigned.

## Files

- `deploy/main.bicep`: all infrastructure (template)
- `deploy/deploy.sh`: deployment
- `deploy/make-cloud-init.sh`, `deploy/cloud-init.yaml`, `deploy/cloud-init-canary.yaml`: VM bootstrap (VM 1 / canary VM 2)
- `deploy/test.sh`: scenario verification
- `deploy/e2e.sh`, `deploy/e2e-inflight.py`: end-to-end checks on the real gateway (sections A-G; E uses the Python helper)
- `deploy/canary-check.sh`: sends 100 consecutive requests to one URI and prints the count per server (from `x-backend-srv`)
- `deploy/lb-check.sh`: sends N requests 6 at a time and prints the count and average time per server, and the total time (server selection on 8110–8130)
- `deploy/cleanup.sh`: deletes the resource group (`--dry-run` lists only, `--yes` skips the prompt)
- `backend/server.js`, `backend/pools.conf`, `backend/pools-canary.conf`: backend and server definitions
- `agw-routing-simulator.html`: prediction versus real response, test requests, load distribution simulation (English / Japanese)
- `docs/agw-advanced-routing-demo-guide.html` (English), `docs/agw-advanced-routing-demo-guide_ja.html` (Japanese): guide for participants
- `docs/agw-e2e-faq.html` (English), `docs/agw-e2e-faq_ja.html` (Japanese): how to run `e2e.sh`, what each section checks, and the results on the real gateway
- `README.md` (English), `README_ja.md` (Japanese)

## References

Official pages behind the facts in this skill. Check them when a preview behavior seems to have changed.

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
