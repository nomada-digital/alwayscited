/**
 * A customer only ever gets their own visits (23 Dec 2026). The Traffic page reads through pageData, which finds the
 * client with access.ts dashRaw: here dashRaw itself runs, with the member's client list and the database stubbed, and
 * another customer's slug is refused before anything is read. The loader then takes that row, never the address's slug.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = join(fileURLToPath(import.meta.url), "..", "..", "..");
const stub = (code: string) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
const none = (names: string[]) => names.map((n) => `export const ${n} = () => { throw new Error("${n} was reached") };`).join("");
const STUBS: Record<string, string> = {
  "server-only": "",
  react: "export const cache = (f) => f;",
  "@/lib/tracking/member": "export const sessionEmail = async () => null; export const clientsFor = async (email) => email === 'a@example.com' ? [{ id: '1', slug: 'mine-com', tier: 'tracked', role: 'owner' }] : [];",
  "@/lib/supabase/admin": "export const supabaseAdmin = () => { globalThis.dbReads = (globalThis.dbReads ?? 0) + 1; return {}; };",
  "@/lib/tracking/decide": "export const trackingDay = () => '2026-03-11';",
  "@/lib/tracking/session": none(["hashToken"]),
  "./fixture": "export const FIXTURE_EMAIL = ''; export const dashFixturePath = () => null;" + none(["fixtureClient", "fixtureRaw"]),
  "./host": "export const SAMPLE_SLUG = 'sample';",
  "./load": "export const loadRaw = async (c) => ({ client: c });",
  "./plan-requests": "export const settleSwaps = async () => {}; export const withPlan = async (_db, raw) => raw;",
  "./sample-world": none(["sampleRaw"]),
  // What traffic-io.ts and google-io.ts import beside the hub call itself, so the real gate can run here.
  "@/lib/dash/fixture": "export const dashFixturePath = () => null;",
  "@/lib/dash/connect": none(["queryRows"]),
  "@/lib/dash/google": "export const GA4_REQUESTS = {};" + none(["backfillStart", "ga4Day", "ga4Rows", "gscDailyRows", "gscQueryPageRows", "lastFinalDay", "monthWindows"]),
  "@/lib/dash/gsc-oauth-io": none(["accessToken", "oauthEnv", "queryAs"]),
};
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: { resolve(specifier: string, context: unknown, next: (specifier: string, context: unknown) => unknown): unknown }): void;
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier in STUBS) return stub(STUBS[specifier]!);
    if (specifier.startsWith("@/") && existsSync(join(SRC, `${specifier.slice(2)}.ts`))) return next(pathToFileURL(join(SRC, `${specifier.slice(2)}.ts`)).href, context);
    // The source's own relative imports carry no extension; node wants one.
    const from = (context as { parentURL?: string }).parentURL;
    if (from?.startsWith("file:") && /^\.\.?\//.test(specifier) && !/\.m?ts$/.test(specifier) && existsSync(new URL(`${specifier}.ts`, from))) return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
});
const { dashRaw } = await import("./access.ts");

test("another customer's slug is refused, and nothing is read for it", async () => {
  assert.equal(await dashRaw("a@example.com", "theirs-com"), null);
  assert.equal(await dashRaw("stranger@example.com", "mine-com"), null);
  assert.equal((globalThis as { dbReads?: number }).dbReads, undefined);
  assert.equal((await dashRaw("a@example.com", "mine-com"))?.client.slug, "mine-com");
});

test("the Traffic page hands the loader the member's own row, and the loader takes nothing else", () => {
  const page = readFileSync(join(SRC, "app", "dashboards", "[client]", "traffic", "page.tsx"), "utf8");
  assert.match(page, /loadTraffic\(raw\.client, period, ws\.today\)/);
  const io = readFileSync(join(SRC, "lib", "dash", "traffic-io.ts"), "utf8");
  assert.match(io, /hubGoogle\("client_traffic", \{ client: client\.slug,/);
  assert.match(io, /\.eq\("client_domain_id", client\.id\)/);
});

test("the real gate, with the hub stood in: visits show it, anything else hides it, a demo or sample never asks", async () => {
  const { hasTraffic } = await import("./traffic-io.ts");
  const { SAMPLE_CLIENT_ID } = await import("./host.ts");
  const real = { fetch: globalThis.fetch, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key";
  const asked: string[] = [];
  globalThis.fetch = (async (_url: unknown, init: { body: string }) => {
    const { client } = JSON.parse(init.body) as { client: string };
    asked.push(client);
    if (client === "has") return Response.json({ ok: true, days: [{ day: "2026-03-10", google: 1 }] });
    if (client === "none") return Response.json({ ok: true, days: [] });
    if (client === "slow") throw new DOMException("timed out", "TimeoutError");
    return Response.json({ error: "bad_request" }, { status: 400 });
  }) as typeof fetch;
  try {
    const member = { demo: false, viewAs: null };
    const ask = (slug: string, who: { demo: boolean; viewAs: unknown } = member, id = slug) => hasTraffic({ id, slug }, who);
    assert.deepEqual(await Promise.all(["has", "none", "slow", "old"].map((s) => ask(s))), [true, false, false, false]);
    assert.deepEqual(asked.sort(), ["has", "none", "old", "slow"]);
    asked.length = 0;
    assert.equal(await ask("has", { demo: true, viewAs: null }, "demo"), false);
    assert.equal(await ask("has", member, SAMPLE_CLIENT_ID), false);
    assert.deepEqual(asked, []);
    // The agency's read-only view of a customer shows what the customer sees.
    assert.equal(await ask("has", { demo: true, viewAs: { by: "staff" } }), true);
  } finally {
    globalThis.fetch = real.fetch;
    if (real.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = real.key;
  }
});
