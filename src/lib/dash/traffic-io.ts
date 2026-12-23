import "server-only";

import { readFileSync } from "node:fs";

import { dashFixturePath } from "@/lib/dash/fixture";
import { hubGoogle } from "@/lib/dash/google-io";
import { isSampleClient } from "@/lib/dash/host";
import { type ConsoleRow, type HubTraffic, type Period, periodRange, yearBefore } from "@/lib/dash/traffic";
import { GATE_TIMEOUT_MS, trafficGate } from "@/lib/dash/traffic-gate";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Where the Traffic page's figures come from (23 Dec 2026). Visits: the hub, which already pulls Google Analytics
 * nightly (google-data, action client_traffic; no second pull here). Search Console and Google's AI figures: this
 * database, where a customer's own sign-in fills them.
 *
 * `client` must be the row pageData returned, which exists only for a member of that client (access.ts dashRaw).
 * Its slug is what the hub is asked for and its id is what this database is filtered by; nothing from the request's
 * address or query is passed through.
 */
export type TrafficData = {
  /** null: the hub could not be read, which is never shown as "not connected" or as 0. */
  hub: HubTraffic | null;
  gsc: ConsoleRow[];
  ai: ConsoleRow[];
};

export async function loadTraffic(client: { id: string; slug: string }, period: Period, today: string): Promise<TrafficData> {
  const { start, anchor } = periodRange(period, today);
  const fixture = dashFixturePath();
  if (fixture) {
    const t = (JSON.parse(readFileSync(fixture, "utf8")) as { traffic?: TrafficData }).traffic;
    return t ?? { hub: { found: false, days: [], pages: [], pagesFrom: null }, gsc: [], ai: [] };
  }
  const db = supabaseAdmin();
  const console_ = async (table: string): Promise<ConsoleRow[]> => {
    const columns = table === "gsc_ai_days" ? "day, surface, clicks, impressions" : "day, clicks, impressions";
    const { data, error } = await db.from(table).select(columns).eq("client_domain_id", client.id).gte("day", start).lte("day", anchor).limit(1000);
    if (error) console.warn(`[traffic] ${table}: ${error.message}`);
    return (data ?? []) as unknown as ConsoleRow[];
  };
  const [a, gsc, ai] = await Promise.all([
    hubGoogle("client_traffic", { client: client.slug, since: yearBefore(start), from: start, to: anchor }),
    console_("gsc_daily"),
    console_("gsc_ai_days"),
  ]);
  if (a.error) console.warn(`[traffic] hub: ${a.error}`);
  return { hub: a.error || !Array.isArray(a.days) ? null : (a as unknown as HubTraffic), gsc, ai };
}

const gate = trafficGate();

/**
 * Whether this customer has a Traffic page (traffic-gate.ts): the nav item and the page both ask here. `client` is the
 * row pageData returned, as for loadTraffic, and the answer is kept under that row. A shared demo link and the sample
 * client never read real visit figures, so they have none. Never throws.
 */
export async function hasTraffic(client: { id: string; slug: string }, { demo, viewAs }: { demo: boolean; viewAs: unknown }): Promise<boolean> {
  if ((demo && !viewAs) || isSampleClient(client.id)) return false;
  return gate(`${client.id}:${client.slug}`, async () => {
    const fixture = dashFixturePath();
    if (fixture) return !!(JSON.parse(readFileSync(fixture, "utf8")) as { traffic?: TrafficData }).traffic?.hub?.days.length;
    // Every day ever recorded, and today alone for landing pages, which keeps that half of the answer empty.
    const today = new Date().toISOString().slice(0, 10);
    const short: typeof fetch = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(GATE_TIMEOUT_MS) });
    const a = await hubGoogle("client_traffic", { client: client.slug, since: "2000-01-01", from: today, to: today }, short);
    if (a.error || !Array.isArray(a.days)) {
      console.warn(`[traffic] gate: ${a.error ?? "no days in the answer"}`);
      return null;
    }
    return a.days.length > 0;
  });
}
