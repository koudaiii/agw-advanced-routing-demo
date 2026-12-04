// The deploy scripts take the gateway's public IP address as AGW_PUBLIC_IP (deploy.sh prints it at the end).
// The old name FRONTEND did not say what to put in it, nor in which form.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);

function run(script, env = {}, args = []) {
  const clean = { PATH: process.env.PATH, HOME: process.env.HOME };
  return spawnSync("bash", [`deploy/${script}`, ...args], { cwd: root, env: { ...clean, ...env }, encoding: "utf8", timeout: 10000 });
}

// Runs a script without blocking, so a local server in this process can answer its requests.
function runAsync(script, env = {}, args = []) {
  const clean = { PATH: process.env.PATH, HOME: process.env.HOME };
  return new Promise((resolve) => {
    const child = spawn("bash", [`deploy/${script}`, ...args], { cwd: root, env: { ...clean, ...env } });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

// A stand-in for one listener: answers every request with x-backend-srv: <srv> (and a Location for /landing).
function fakeListener(srv) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const headers = { "x-backend-srv": srv };
      if (req.url.startsWith("/landing")) headers.location = "https://www.contoso.com/campaign";
      res.writeHead(200, headers);
      res.end();
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

for (const script of ["e2e.sh", "test.sh", "canary-check.sh", "lb-check.sh"]) {
  test(`${script} stops and names AGW_PUBLIC_IP when it is not set`, () => {
    const r = run(script, { FRONTEND: "192.0.2.1" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /AGW_PUBLIC_IP/);
  });
}

// The old form was FRONTEND=<IP>:8080; the same value in AGW_PUBLIC_IP would make every URL invalid (IP:8080:80).
for (const script of ["e2e.sh", "test.sh", "canary-check.sh", "lb-check.sh"]) {
  test(`${script} stops when AGW_PUBLIC_IP has a port`, () => {
    const r = run(script, { AGW_PUBLIC_IP: "192.0.2.1:8080" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /AGW_PUBLIC_IP/);
    assert.match(r.stderr, /IP address only/);
    assert.equal(r.stdout, "");
  });
}

for (const script of ["canary-check.sh", "lb-check.sh"]) {
  test(`${script} stops and lists the listeners when none is given`, () => {
    const r = run(script, { AGW_PUBLIC_IP: "192.0.2.1" });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /http canary priority flag rr rr-slow lc affinity/);
    assert.equal(r.stdout, "");
  });
}

test("deploy.sh prints the next command with AGW_PUBLIC_IP", () => {
  const src = readFileSync(new URL("deploy/deploy.sh", root), "utf8");
  assert.match(src, /AGW_PUBLIC_IP=\$AGW_PUBLIC_IP .*test\.sh/);
});

// Readers copy the commands from these pages, so none may still show the old variable.
const pages = [
  "README.md", "README_ja.md",
  "docs/agw-advanced-routing-demo-guide.html", "docs/agw-advanced-routing-demo-guide_ja.html",
  "docs/agw-e2e-faq.html", "docs/agw-e2e-faq_ja.html",
  ".agents/skills/agw-advanced-routing-workshop/SKILL.md", ".agents/skills/agw-advanced-routing-workshop/SKILL_ja.md",
  "deploy/e2e.sh", "deploy/test.sh", "deploy/canary-check.sh", "deploy/lb-check.sh", "deploy/deploy.sh",
];
for (const page of pages) {
  test(`${page} does not use FRONTEND`, () => {
    const src = readFileSync(new URL(page, root), "utf8");
    assert.doesNotMatch(src, /\bFRONTEND\b/);
  });
}

// deploy/listeners.sh defines each listener's port once (LISTENER_<NAME>_PORT, defaults from main.bicep).
function sh(cmd, env = {}) {
  const clean = { PATH: process.env.PATH, HOME: process.env.HOME };
  return spawnSync("bash", ["-c", cmd], { cwd: root, env: { ...clean, ...env }, encoding: "utf8", timeout: 10000 });
}

function bicepListenerPorts() {
  const src = readFileSync(new URL("deploy/main.bicep", root), "utf8");
  const ports = Object.fromEntries([...src.matchAll(/name: '(port-[\w-]+)'\s*properties: \{\s*port: (\d+)/g)].map((m) => [m[1], m[2]]));
  return [...src.matchAll(/name: 'listener-([a-z-]+)'[\s\S]*?frontendPorts\/(port-[\w-]+)'/g)].map((m) => [m[1], ports[m[2]]]);
}

test("listeners.sh defaults match the frontend ports in main.bicep", () => {
  const listeners = bicepListenerPorts();
  assert.equal(listeners.length, 8);
  for (const [name, port] of listeners) {
    const r = sh(`source deploy/listeners.sh && listener_port ${name}`);
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    assert.equal(r.stdout.trim(), port, name);
  }
});

test("listener_port uses an override from the environment", () => {
  const r = sh("source deploy/listeners.sh && listener_port canary", { LISTENER_CANARY_PORT: "9080" });
  assert.equal(r.stdout.trim(), "9080");
});

test("listener_port rejects an unknown name and lists the valid ones", () => {
  const r = sh("source deploy/listeners.sh && listener_port canry");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Unknown listener "canry"/);
  assert.match(r.stderr, /rr-slow/);
});

test("listener_port rejects a name with a space", () => {
  const r = sh("source deploy/listeners.sh && listener_port 'rr rr-slow'");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Unknown listener "rr rr-slow"/);
});

test("listeners.sh rejects a port that is not a number", () => {
  const r = sh("source deploy/listeners.sh", { LISTENER_CANARY_PORT: "abc" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /LISTENER_CANARY_PORT/);
});

for (const [script, extra] of [["canary-check.sh", []], ["lb-check.sh", ["1"]]]) {
  test(`${script} sends to the port of the listener it is given`, async () => {
    const server = await fakeListener("srv-test");
    try {
      const env = { AGW_PUBLIC_IP: "127.0.0.1", LISTENER_CANARY_PORT: String(server.address().port) };
      const r = await runAsync(script, env, ["canary", "/app/home", "3", ...extra]);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /srv-test\s+3/);
    } finally {
      server.close();
    }
  });

  test(`${script} stops when called the old way, with a URI first`, () => {
    const r = run(script, { AGW_PUBLIC_IP: "192.0.2.1" }, ["/app/home", "100"]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Unknown listener "\/app\/home"/);
    assert.equal(r.stdout, "");
  });
}

const LISTENERS = ["http", "canary", "priority", "flag", "rr", "rr-slow", "lc", "affinity"];
const listenerVar = (name) => `LISTENER_${name.toUpperCase().replace(/-/g, "_")}_PORT`;

test("test.sh sends each scenario to its listener's port variable", async () => {
  const servers = await Promise.all(LISTENERS.map((name) => fakeListener(name)));
  try {
    const env = { AGW_PUBLIC_IP: "127.0.0.1" };
    LISTENERS.forEach((name, i) => (env[listenerVar(name)] = String(servers[i].address().port)));
    const r = await runAsync("test.sh", env);
    assert.equal(r.status, 0, r.stderr);
    const line = (label) => r.stdout.split("\n").find((l) => l.startsWith(label)) || "";
    for (const [label, srv] of [["Default", "http"], ["Canary", "canary"], ["Feature flag off", "flag"],
      ["Round Robin", "rr"], ["RR slow", "rr-slow"], ["Least conn", "lc"], ["Affinity", "affinity"]]) {
      assert.match(line(label), new RegExp(`HTTP 200\\s+${srv}$`), label);
    }
    assert.match(r.stdout, /\.\/canary-check\.sh canary /);
    assert.match(r.stdout, /\.\/lb-check\.sh lc /);
  } finally {
    servers.forEach((s) => s.close());
  }
});

// e2e.sh needs a real gateway, so check its commands instead: every listener port comes from a variable.
// Backend ports stay numbers: the iptables redirect of 8080 and the slow servers' 8095 in E.
test("e2e.sh has no listener port numbers in its commands", () => {
  const lines = readFileSync(new URL("deploy/e2e.sh", root), "utf8").split("\n")
    .map((l, i) => [i + 1, l]).filter(([, l]) => !/^\s*#/.test(l));
  const bad = lines.filter(([, l]) =>
    /\bprobe (80|8\d{3})\b/.test(l) ||
    /^\s*expect\s+\S+\s+"[^"]*"\s+\S+\s+(80|8\d{3})\s/.test(l) ||
    /expect_count .* (80|8\d{3}) \/\w/.test(l) ||
    /:(80|8\d{3})\/app/.test(l) ||
    /--port (80|8\d{3})\b/.test(l) ||
    /for port in \d/.test(l) ||
    /watch_\w+ "\$t0" \d/.test(l));
  assert.deepEqual(bad.map(([n, l]) => `${n}: ${l.trim()}`), []);
});

// The pages show the check commands with a listener name, the way the scripts take it, and no PORT= before them.
// (PORT= elsewhere is backend/server.js's own setting.)
for (const page of pages) {
  test(`${page} passes a listener name, not PORT, to the check scripts`, () => {
    const src = readFileSync(new URL(page, root), "utf8");
    assert.doesNotMatch(src, /(?<![A-Z_])PORT=\S+\s+\.\/(canary-check|lb-check)\.sh/);
    for (const m of src.matchAll(/\.\/(canary-check|lb-check)\.sh ([^\s`<]+)/g)) {
      assert.ok(LISTENERS.includes(m[2]), `${m[0]} in ${page}`);
    }
  });
}

// e2e.sh groups its checks A–F (D covers weight changes, both new requests and in-flight connections).
test("e2e.sh check IDs and sections use groups A–F", () => {
  const src = readFileSync(new URL("deploy/e2e.sh", root), "utf8");
  const ids = [...src.matchAll(/\b(?:report (?:PASS|FAIL|OBSERVE)|expect(?:_count)?) +([A-Z]\d+[a-z]?)\b/g)].map((m) => m[1]);
  assert.ok(ids.length > 40);
  assert.deepEqual(ids.filter((id) => !/^[A-F]/.test(id)), []);
  const sections = [...src.matchAll(/^\s*echo "== ([A-Z])\./gm)].map((m) => m[1]);
  assert.deepEqual([...new Set(sections)].sort(), ["A", "B", "C", "D", "E", "F"]);
  for (const f of ["docs/agw-e2e-faq.html", "docs/agw-e2e-faq_ja.html", "README.md", "README_ja.md",
                   ".agents/skills/agw-advanced-routing-workshop/SKILL.md", ".agents/skills/agw-advanced-routing-workshop/SKILL_ja.md"]) {
    const doc = readFileSync(new URL(f, root), "utf8");
    assert.doesNotMatch(doc, /\bG\d|A[–〜-]G\b|D[–〜-]G\b/, f);
  }
});

// The FAQ reads per group: the checks table links each group, and each group runs from its steps to its
// results. Confirmed results live in the FAQ, not in the README.
for (const [f, res] of [["docs/agw-e2e-faq.html", "Results"], ["docs/agw-e2e-faq_ja.html", "結果"]]) {
  test(`${f}: each group with steps goes from steps to results, linked from the checks table; B has no block`, () => {
    const doc = readFileSync(new URL(f, root), "utf8");
    assert.doesNotMatch(doc, /<nav|id="results"|#results"|id="drops"|#drops"/);
    const checks = doc.slice(doc.indexOf('<section id="checks">'), doc.indexOf("</section>", doc.indexOf('<section id="checks">')));
    const run = doc.slice(doc.indexOf('<section id="run">'), doc.indexOf("</section>", doc.indexOf('<section id="run">')));
    const groups = [...run.matchAll(/<h3 id="checks-([a-f])">/g)].map((m) => m[1]);
    // B (the WAF rule) is what the simulator already shows, so it has a row in the table but no block.
    assert.deepEqual(groups, ["a", "c", "d", "e", "f"]);
    assert.doesNotMatch(doc, /checks-b/);
    assert.match(checks, /<td>B<\/td>/);
    groups.forEach((k, i) => {
      assert.match(checks, new RegExp(`href="#checks-${k}"`), k);
      const start = run.indexOf(`<h3 id="checks-${k}">`);
      const end = i < groups.length - 1 ? run.indexOf(`<h3 id="checks-${groups[i + 1]}">`) : run.length;
      const heads = [...run.slice(start, end).matchAll(/<h4 id="([^"]+)">([^<]*)/g)];
      assert.equal(heads.at(-1)[1], `checks-${k}-results`, k);
      assert.ok(heads.at(-1)[2].startsWith(res), k);
    });
  });
}

// Results do not repeat the steps table: a group whose checks all passed says so in one item.
for (const f of ["docs/agw-e2e-faq.html", "docs/agw-e2e-faq_ja.html"]) {
  test(`${f}: results for A and F do not restate the steps table`, () => {
    const doc = readFileSync(new URL(f, root), "utf8");
    for (const k of ["a", "f"]) {
      const m = doc.match(new RegExp(`<h4 id="checks-${k}-results">[\\s\\S]*?<ul>([\\s\\S]*?)</ul>`));
      const items = [...m[1].matchAll(/<li>/g)];
      assert.ok(items.length <= 2, `${k}: ${items.length} items`);
      assert.match(m[1], /PASS/, k);
    }
  });
}

test("e2e.sh and the FAQ say confirmed OBSERVE results go into the FAQ, not the README", () => {
  for (const f of ["deploy/e2e.sh", "docs/agw-e2e-faq.html", "docs/agw-e2e-faq_ja.html"]) {
    const src = readFileSync(new URL(f, root), "utf8");
    assert.doesNotMatch(src, /record it in the README|goes into the README|README に書き/, f);
    assert.doesNotMatch(src, /home network/, f);
  }
});
