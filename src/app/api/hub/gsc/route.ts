import { hubAuthorised } from "@/lib/agency/hub-auth";
import { pullHubShape, type HubPull } from "@/lib/dash/gsc-hub-io";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A first visit reads a client's recent window and up to WALK older 28-day windows of page level and the AI scope; the
// deadline below stops a client's reads before this does. Under the scan pipeline's 270s ceiling (run-duration.test.mts).
export const maxDuration = 240;

const DEFAULT_BUDGET_MS = 90_000;
const MAX_BUDGET_MS = 200_000;

/**
 * Search Console at the hub's depth for customers connected with their own Google sign-in (15 Dec 2026, lib/dash/gsc-hub.ts).
 * Server to server only: the hub's edge function sync-alwayscited-gsc calls it each morning (and once to backfill) with the
 * project's service key in `x-ac-key` (hub-auth.ts), then reads the rows it stored with the same key and writes the hub's tables.
 * No browser holds either; nothing it answers carries a token. Customers never reach it.
 *
 * POST {slugs?: string[], budget_ms?: number, walk?: number} -> {ok, results: [{slug, pages, ai_days, ai_pages, pages_from, ai_from, done, error?}]}
 * `walk` is how many 28-day windows back one visit may read per kind (default 6, max 12).
 */
export async function POST(req: Request) {
  if (!(await hubAuthorised(req))) return Response.json({ error: "forbidden" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { slugs?: unknown; budget_ms?: unknown; walk?: unknown };
  const only = Array.isArray(b.slugs) ? b.slugs.filter((s): s is string => typeof s === "string" && /^[a-z0-9-]{1,80}$/.test(s)) : null;
  const budget = Math.max(15_000, Math.min(MAX_BUDGET_MS, Number(b.budget_ms) || DEFAULT_BUDGET_MS));
  const walk = Math.max(1, Math.min(12, Math.floor(Number(b.walk)) || 6));
  const db = supabaseAdmin();
  const { data, error } = await db
    .from("integration_connections")
    .select("client_domain_id, property, hub_pages_from, hub_ai_from, client_domains!inner(slug, ended_at, archived_at)")
    .eq("provider", "gsc").eq("via", "google").eq("auth", "oauth").eq("status", "connected").not("property", "is", null);
  if (error) return Response.json({ error: error.message.slice(0, 200) }, { status: 502 });
  type Row = { client_domain_id: string; property: string; hub_pages_from: string | null; hub_ai_from: string | null; client_domains: { slug: string; ended_at: string | null; archived_at: string | null } | { slug: string; ended_at: string | null; archived_at: string | null }[] };
  const rows = ((data ?? []) as unknown as Row[])
    .map((r) => ({ ...r, cd: Array.isArray(r.client_domains) ? r.client_domains[0] : r.client_domains }))
    .filter((r) => r.cd && !r.cd.ended_at && !r.cd.archived_at && (!only || only.includes(r.cd.slug)))
    .sort((x, y) => x.cd.slug.localeCompare(y.cd.slug));
  const t0 = Date.now();
  const results: (HubPull | { slug: string; skipped: string })[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (Date.now() - t0 > budget) { results.push({ slug: r.cd.slug, skipped: "out of time, next run" }); continue; }
    // each client gets an even share of what is left, so the first does not starve the rest
    const share = Math.floor((budget - (Date.now() - t0)) / (rows.length - i));
    results.push(await pullHubShape(db, r.cd.slug, r, { deadline: Date.now() + share, walk }).catch((e: unknown) => ({ slug: r.cd.slug, pages: 0, ai_days: 0, ai_pages: 0, pages_from: null, ai_from: null, done: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) }) as HubPull));
  }
  return Response.json({ ok: true, results });
}
