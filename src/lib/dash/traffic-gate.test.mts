/** The Traffic nav item and page show only on a hub answer with visits in it (23 Dec 2026, traffic-gate.ts). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { GATE_KEEP_MS, GATE_RETRY_MS, trafficGate } from "./traffic-gate.ts";

const SRC = join(fileURLToPath(import.meta.url), "..", "..", "..");
const read = (answer: boolean | null | Error) => {
  const f = Object.assign(async () => { f.calls++; if (answer instanceof Error) throw answer; return answer; }, { calls: 0 });
  return f;
};

test("data shows it; no data and an error hide it", async () => {
  const gate = trafficGate();
  assert.equal(await gate("a", read(true)), true);
  assert.equal(await gate("b", read(false)), false);
  assert.equal(await gate("c", read(null)), false);
  assert.equal(await gate("d", read(new Error("hub down"))), false);
});

test("a read past the timeout hides it", async () => {
  const gate = trafficGate({ timeoutMs: 10 });
  assert.equal(await gate("a", () => new Promise<boolean>((done) => setTimeout(() => done(true), 200))), false);
});

test("an answer is kept an hour, a failure only a minute", async () => {
  let t = 0;
  const gate = trafficGate({ now: () => t });
  const yes = read(true), broken = read(new Error("x"));
  await gate("yes", yes);
  await gate("broken", broken);
  t = GATE_RETRY_MS - 1;
  await gate("yes", yes);
  await gate("broken", broken);
  assert.deepEqual([yes.calls, broken.calls], [1, 1]);
  t = GATE_RETRY_MS + 1;
  await gate("yes", yes);
  assert.equal(await gate("broken", read(true)), true);
  assert.equal(yes.calls, 1);
  t = GATE_KEEP_MS + 1;
  await gate("yes", yes);
  assert.equal(yes.calls, 2);
});

test("one customer's answer never serves another, and one read is shared while in flight", async () => {
  const gate = trafficGate();
  const has = read(true), hasNot = read(false);
  assert.deepEqual(await Promise.all([gate("1:one", has), gate("2:two", hasNot), gate("1:one", has)]), [true, false, true]);
  assert.deepEqual([has.calls, hasNot.calls], [1, 1]);
});

test("the nav and the page both ask, and a demo or the sample client is refused before any read", () => {
  const src = (...p: string[]) => readFileSync(join(SRC, ...p), "utf8");
  const io = src("lib", "dash", "traffic-io.ts");
  assert.match(io, /if \(\(demo && !viewAs\) \|\| isSampleClient\(client\.id\)\) return false;\n  return gate\(`\$\{client\.id\}:\$\{client\.slug\}`/);
  assert.match(src("app", "dashboards", "[client]", "layout.tsx"), /hasTraffic\(raw\.client, \{ demo, viewAs \}\)/);
  assert.match(src("app", "dashboards", "[client]", "traffic", "page.tsx"), /if \(!\(await hasTraffic\(raw\.client, \{ demo, viewAs \}\)\)\) notFound\(\);/);
  assert.match(src("components", "dash", "Shell.tsx"), /\.\.\.\(traffic \? \[/);
  assert.doesNotMatch(src("app", "dashboards", "[client]", "traffic", "page.tsx"), /integrations|isn&apos;t connected/);
});
