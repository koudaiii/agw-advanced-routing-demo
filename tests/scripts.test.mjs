// The deploy scripts take the gateway's public IP address as AGW_PUBLIC_IP (deploy.sh prints it at the end).
// The old name FRONTEND did not say what to put in it, nor in which form.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);

function run(script, env = {}) {
  const clean = { PATH: process.env.PATH, HOME: process.env.HOME };
  return spawnSync("bash", [`deploy/${script}`], { cwd: root, env: { ...clean, ...env }, encoding: "utf8", timeout: 10000 });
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
  test(`${script} stops and names PORT when AGW_PUBLIC_IP has a port`, () => {
    const r = run(script, { AGW_PUBLIC_IP: "192.0.2.1:8080", PORT: "8110" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /AGW_PUBLIC_IP/);
    assert.match(r.stderr, /PORT/);
    assert.equal(r.stdout, "");
  });
}

test("lb-check.sh stops and names PORT when it is not set", () => {
  const r = run("lb-check.sh", { AGW_PUBLIC_IP: "192.0.2.1" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /PORT/);
});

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

test("listeners.sh rejects a port that is not a number", () => {
  const r = sh("source deploy/listeners.sh", { LISTENER_CANARY_PORT: "abc" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /LISTENER_CANARY_PORT/);
});
