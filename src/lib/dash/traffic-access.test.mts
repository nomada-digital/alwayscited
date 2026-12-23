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
};
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: { resolve(specifier: string, context: unknown, next: (specifier: string, context: unknown) => unknown): unknown }): void;
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier in STUBS) return stub(STUBS[specifier]!);
    if (specifier.startsWith("@/") && existsSync(join(SRC, `${specifier.slice(2)}.ts`))) return next(pathToFileURL(join(SRC, `${specifier.slice(2)}.ts`)).href, context);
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
