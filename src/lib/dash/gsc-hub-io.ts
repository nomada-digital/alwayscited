import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { AI_FLOOR, AI_SURFACES, addDays, foldAiDays, foldAiPages, foldPages, pageFloor, planWindows } from "@/lib/dash/gsc-hub";
import { accessToken, analyticsAs, oauthEnv } from "@/lib/dash/gsc-oauth-io";

/**
 * The Google half of 15 Dec 2026's "same data as the hub" (gsc-hub.ts says what and why): for a customer connected with
 * their own sign-in, read page level and the generative AI scope straight from Google with that customer's sealed grant,
 * and keep the rows as Google gave them for the whole property. The grant is opened here, in memory, for the call, and
 * nowhere else; no token is read out, logged, stored elsewhere or sent to the hub. The hub mirrors the rows with the
 * project service key (supabase/functions/sync-alwayscited-gsc).
 *
 * One visit does the recent window plus up to `walk` older 28-day windows of each kind and remembers how far back it
 * got (integration_connections.hub_pages_from / hub_ai_from), so the backfill finishes over a few visits and a
 * repeat visit is idempotent (every write is an upsert on the primary key).
 */
export type HubPull = { slug: string; pages: number; ai_days: number; ai_pages: number; pages_from: string | null; ai_from: string | null; done: boolean; error?: string };
type Conn = { client_domain_id: string; property: string; hub_pages_from: string | null; hub_ai_from: string | null };

const ROW_LIMIT = 25000;
const chunks = <T,>(rows: T[], size: number): T[][] => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, i * size + size));

type Q = (body: Record<string, unknown>) => Promise<{ rows?: unknown[]; error?: string }>;

/** Every row of one query, 25,000 at a time. null when the deadline passes first. */
async function allRows(q: Q, body: Record<string, unknown>, deadline: number, cap = 1_000_000): Promise<unknown[] | { error: string } | null> {
  const out: unknown[] = [];
  for (let startRow = 0; startRow < cap; startRow += ROW_LIMIT) {
    if (Date.now() > deadline) return null;
    const got = await q({ ...body, rowLimit: ROW_LIMIT, startRow });
    if (got.error) return { error: got.error.includes("429") ? "Google quota, next run" : got.error.slice(0, 200) };
    const rows = got.rows ?? [];
    out.push(...rows);
    if (rows.length < ROW_LIMIT) break;
  }
  return out;
}
const failed = (x: unknown): x is { error: string } => typeof x === "object" && x !== null && !Array.isArray(x) && "error" in x;

export async function pullHubShape(db: SupabaseClient, slug: string, c: Conn, opts: { deadline: number; walk: number; now?: number }): Promise<HubPull> {
  const out: HubPull = { slug, pages: 0, ai_days: 0, ai_pages: 0, pages_from: c.hub_pages_from, ai_from: c.hub_ai_from, done: false };
  const id = c.client_domain_id, now = opts.now ?? Date.now(), today = new Date(now).toISOString().slice(0, 10), at = new Date(now).toISOString();
  const progress = async (cols: Record<string, unknown>) => {
    const { error } = await db.from("integration_connections").update(cols).eq("client_domain_id", id).eq("provider", "gsc");
    if (error) console.warn(`[gsc-hub] ${slug}: progress not saved: ${error.message}`);
  };
  const fail = async (e: string): Promise<HubPull> => {
    out.error = e.slice(0, 300);
    await progress({ hub_pull_error: out.error, hub_pulled_at: at });
    return out;
  };
  const env = oauthEnv();
  if ("missing" in env) return fail(`not configured: ${env.missing.join(", ")}`);
  const t = await accessToken(db, env, id);
  if ("error" in t) return fail(t.error);
  const q: Q = (b) => analyticsAs(t.token, c.property, b);
  // One writer per table, each naming its own conflict key and looking at its own error.
  const putPages = async (rows: Record<string, unknown>[]): Promise<string | null> => {
    for (const r of chunks(rows, 1000)) {
      const { error } = await db.from("gsc_page_days").upsert(r, { onConflict: "client_domain_id,day,page" });
      if (error) return `gsc_page_days: ${error.message}`.slice(0, 200);
    }
    return null;
  };
  const putAiDays = async (rows: Record<string, unknown>[]): Promise<string | null> => {
    for (const r of chunks(rows, 500)) {
      const { error } = await db.from("gsc_ai_days").upsert(r, { onConflict: "client_domain_id,day,surface" });
      if (error) return `gsc_ai_days: ${error.message}`.slice(0, 200);
    }
    return null;
  };
  const putAiPages = async (rows: Record<string, unknown>[]): Promise<string | null> => {
    for (const r of chunks(rows, 1000)) {
      const { error } = await db.from("gsc_ai_page_days").upsert(r, { onConflict: "client_domain_id,day,surface,page" });
      if (error) return `gsc_ai_page_days: ${error.message}`.slice(0, 200);
    }
    return null;
  };
  // ---- page level, web search
  let pagesHeld = c.hub_pages_from ?? addDays(today, -35);
  let pagesWhole = true;
  for (const [a, b] of planWindows(today, c.hub_pages_from, pageFloor(today), opts.walk)) {
    const got = await allRows(q, { startDate: a, endDate: b, dimensions: ["date", "page"], type: "web" }, opts.deadline);
    if (got === null) { pagesWhole = false; break; }
    if (failed(got)) return fail(`pages: ${got.error}`);
    const rows = foldPages(got).map((x) => ({ client_domain_id: id, day: x.day, page: x.page, clicks: x.clicks, impressions: x.impressions, position: x.position, pulled_at: at }));
    const err = await putPages(rows);
    if (err) return fail(err);
    out.pages += rows.length;
    if (a < pagesHeld) pagesHeld = a;
    await progress({ hub_pages_from: pagesHeld });
  }
  out.pages_from = pagesHeld;

  // ---- generative AI scope (AI Overviews and AI Mode): by day and by page, search and discover
  let aiHeld = c.hub_ai_from ?? addDays(today, -35);
  let aiWhole = true;
  const errors: string[] = [];
  for (const [a, b] of planWindows(today, c.hub_ai_from, AI_FLOOR, opts.walk)) {
    let whole = true;
    for (const [surface, type] of AI_SURFACES) {
      const base = { startDate: a, endDate: b, type, scope: "generativeAi" };
      const pg = await allRows(q, { ...base, dimensions: ["date", "page"], aggregationType: "auto" }, opts.deadline, 500_000);
      if (pg === null) { whole = false; break; }
      if (failed(pg)) { errors.push(`${surface}: ${pg.error}`); whole = false; continue; }
      const dy = await allRows(q, { ...base, dimensions: ["date"] }, opts.deadline, 100_000);
      if (dy === null) { whole = false; break; }
      if (failed(dy)) { errors.push(`${surface}: ${dy.error}`); whole = false; continue; }
      const pRows = foldAiPages(pg).map((x) => ({ client_domain_id: id, day: x.day, surface, page: x.page, clicks: x.clicks, impressions: x.impressions, pulled_at: at }));
      const dRows = foldAiDays(dy).map((x) => ({ client_domain_id: id, day: x.day, surface, clicks: x.clicks, impressions: x.impressions, pulled_at: at }));
      const err = (await putAiDays(dRows)) ?? (await putAiPages(pRows));
      if (err) return fail(err);
      out.ai_days += dRows.length; out.ai_pages += pRows.length;
    }
    if (!whole) { aiWhole = false; break; }
    if (a < aiHeld) aiHeld = a;
    await progress({ hub_ai_from: aiHeld });
  }
  out.ai_from = aiHeld;
  out.done = pagesWhole && aiWhole && errors.length === 0 && (out.pages_from ?? "9") <= pageFloor(today) && (out.ai_from ?? "9") <= AI_FLOOR;
  // An AI error never hides the page rows that did land; it is recorded for the next visit and the hub's note.
  await progress({ hub_pulled_at: at, hub_pull_error: errors.length ? `ai ${errors.join("; ")}`.slice(0, 500) : null });
  if (errors.length) out.error = errors.join("; ").slice(0, 300);
  return out;
}
