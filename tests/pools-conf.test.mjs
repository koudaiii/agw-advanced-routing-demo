// Checks the backend server lists (one Node.js process per line on each VM) and that cookie-based
// affinity is on only for the port-8140 environment (#144).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const servers = (f) => read(f).split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((l) => l.split("|"));
const CONFS = { vm1: "backend/pools.conf", vm2: "backend/pools-canary.conf" };

for (const [vm, file] of Object.entries(CONFS)) {
  test(`${file}: each line has five fields and ports are unique (${vm})`, () => {
    const rows = servers(file);
    for (const r of rows) assert.equal(r.length, 5, r.join("|"));
    const ports = rows.map((r) => r[1]);
    assert.deepEqual(ports.filter((p, i) => ports.indexOf(p) !== i), []);
  });

  test(`${file}: port 8095 is free (e2e.sh E uses it on both VMs)`, () => {
    assert.ok(!servers(file).some((r) => r[1] === "8095"));
  });
}

test("srv-aff-a is on VM 1 port 8084 and srv-aff-b on VM 2 port 8084", () => {
  const a = servers(CONFS.vm1).find((r) => r[0] === "srv-aff-a");
  const b = servers(CONFS.vm2).find((r) => r[0] === "srv-aff-b");
  assert.deepEqual(a && [a[0], a[1], a[2], a[4]], ["srv-aff-a", "8084", "Affinity A", "0"]);
  assert.deepEqual(b && [b[0], b[1], b[2], b[4]], ["srv-aff-b", "8084", "Affinity B", "0"]);
});

test("main.bicep turns affinity on only for hs-8084", () => {
  const bicep = read("deploy/main.bicep");
  const enabled = [...bicep.matchAll(/cookieBasedAffinity: 'Enabled'/g)];
  assert.equal(enabled.length, 1, "exactly one Enabled");
  // The Enabled line belongs to the hs-8084 block: the nearest setting name above it is hs-8084.
  const before = bicep.slice(0, enabled[0].index);
  const names = [...before.matchAll(/name: '(hs-[^']+)'/g)].map((m) => m[1]);
  assert.equal(names.at(-1), "hs-8084");
  for (const name of ["port-8140", "listener-affinity", "rule-affinity", "pool-affinity"]) {
    assert.match(bicep, new RegExp(`name: '${name}'`), name);
  }
});
