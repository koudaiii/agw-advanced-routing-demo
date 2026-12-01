# Regex condition options `ignoreCase` / `negate` (#152): design

## Intent
#149 confirmed on the real gateway (2026-11-30) that a regex condition (`propertyValueMatcher`) ignores case when the
template omits `ignoreCase`. What `ignoreCase: false` and `negate: true` do has not been observed. The SDK text says
only "force the pattern to do a case in-sensitive comparison" and "check the negation of the condition given by the
user in the pattern field"; it does not say whether a request **without** the header or query name matches a
negated condition. This work observes both options on the real gateway, then makes the simulator and the docs match.

## Goals
- Observe on the real gateway: `ignoreCase: false`, `negate: true`, both together, and `negate` with the header or
  query name missing.
- `e2e.sh`: an opt-in section G that runs these checks and leaves the gateway as it was.
- Simulator (test-first): accept `ignoreCase` / `negate` on regex conditions and match what the gateway did.
- Docs (en/ja): describe both options where the case rules are described, with the date of the check.

## Non-goals
- No change to the demo's rules in `main.bicep`, the simulator's scenarios, `test.sh`, or the workshop flow
  (approach A, chosen by the user on 2026-12-01).
- Not writing `ignoreCase: true` explicitly in `main.bicep` (the gateway fills it in; nothing to gain).
- `ignoreCase` / `negate` on exact values (`propertyValues`): the API has no such fields there.

## Approaches
- **A. `e2e.sh` adds temporary rules and removes them (chosen).** The demo stays as it is; only the checks need the
  rules.
- B. Permanent rules in `main.bicep`. Would also need the simulator scenarios, `test.sh` and the guide to change, for
  edge behavior that the workshop does not teach.

## Design
### e2e.sh section G (opt-in: `MATCHER=1`)
- Same pattern as D–F: `az rest` at API 2026-03-01, `gw_get` / `gw_put` (If-Match), an EXIT handler that removes
  the temporary items also after a failure. Never the Azure CLI update commands (#148).
- One PUT adds four condition sets and four rules to `advancedRoutingMap1` (port 80). Each rule also has a Path
  condition on its own prefix (`/g-…`), so normal demo paths are not affected. Priorities 1–4 (before `partner`
  at 10). Matched requests go to `pool-api-v2` (`srv-api-v2`); otherwise the request falls to the default
  `srv-web` (desktop User-Agent, as all probes send).

| Rule | Path | Test condition |
|------|------|----------------|
| g-case | `^/g-case$` | Header `X-G` pattern `^abc$`, `ignoreCase: false` |
| g-neg | `^/g-neg$` | Header `X-G` pattern `^abc$`, `negate: true` |
| g-negcs | `^/g-negcs$` | Header `X-G` pattern `^abc$`, `negate: true`, `ignoreCase: false` |
| g-negq | `^/g-negq$` | QueryString `g` pattern `^abc$`, `negate: true` |

- Requests (all OBSERVE on the first run; once seen, each becomes an `expect` with the observed result and the
  date, per the script's rule):
  - g-case: `X-G: abc`, `X-G: ABC`
  - g-neg: `X-G: xyz`, `X-G: abc`, `X-G: ABC`, no `X-G`
  - g-negcs: `X-G: ABC`, `X-G: abc`
  - g-negq: `?g=xyz`, `?g=abc`, no query
- G0: the temporary items are added (PUT succeeds, and none existed before). G9: after removal, none of them is
  left on the gateway.

### Simulator
- A regex condition may carry `ignoreCase` and `negate` (booleans). Validation rejects them on `values`
  conditions and rejects non-boolean values. Omitted: `ignoreCase: true`, `negate: false` (as today).
- Matching follows the observed results, including the missing-header / missing-query case.
- The condition text shows the options (for example `X-G !~ /^abc$/` for negate, and a case-sensitive mark).
- The rules note in the JSON panel lists the two fields.
- Test-first: one test per observed row, written from the real results.

### Docs (en/ja)
- README feature note and Notes, guide feature-flag note, announcements condition table: replace "not checked
  (#152)" with the observed behavior and the date.
- e2e FAQ: section G row, steps, and results.
- SKILL: the G opt-in in the e2e subsection.

## Order
1. Write section G (all OBSERVE) and check it locally with the fake `az` harness.
2. Deploy (the user approves the cost), run G over tethering, record the results.
3. Turn G into `expect` checks; simulator test-first; docs.
4. Delete the environment when the user says so.

## Left to the builder
The exact JSON of the temporary items, the IDs of each check, the simulator's wording.
