/**
 * Search Console at the hub's depth for a customer who connected with their own Google sign-in (15 Dec 2026).
 *
 * The hub reads its own clients with supabase/functions/gsc-sync (page level, and Google's generative AI scope for
 * AI Overviews and AI Mode). A customer who signed in on this side has a grant only this app can open, so the same
 * calls are made here and the rows kept in gsc_page_days / gsc_ai_days / gsc_ai_page_days; the hub's
 * sync-alwayscited-gsc mirrors them into its tables. This file is the pure half: the page key, the folding of Google's
 * rows, and which windows to read. Same rules as gsc-sync, so a number means the same on both sides:
 *  - the page key is host without www + path without a trailing slash (the hub's placement_impact.norm_url);
 *  - clicks and impressions add under the key, position is impression-weighted;
 *  - AI data starts 18 May 2026 (Google's API addition of 9 Dec 2026), has no position, and is read for the
 *    'search' (type web) and 'discover' surfaces.
 * path_scope is the hub's (clients.path_scope); it is applied there, where it lives, not here.
 */

export const RECENT_DAYS = 35;
/** The page-level history the hub's sync walks back to is 200 days; Danny asked for the same as the site totals hold: 485 days. */
export const PAGE_HISTORY_DAYS = 485;
export const AI_FLOOR = "2026-05-18";
export const WINDOW_DAYS = 28;
export const AI_SURFACES: readonly (readonly [surface: "search" | "discover", type: "web" | "discover"])[] = [["search", "web"], ["discover", "discover"]];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const day0 = (s: string) => new Date(`${s}T00:00:00Z`);
export const addDays = (s: string, n: number): string => iso(new Date(day0(s).getTime() + n * 86400000));

/** The page the way the hub keys it everywhere: host without www, path without a trailing slash, no scheme, query or fragment. */
export function normPage(u: string): string {
  try {
    const p = new URL(u.includes("://") ? u : `https://${u}`);
    return p.host.toLowerCase().replace(/^www\./, "") + p.pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

type Raw = { keys?: unknown[]; clicks?: unknown; impressions?: unknown; position?: unknown };
const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const r2 = (x: number) => Math.round(x * 100) / 100;
const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

export type PageDay = { day: string; page: string; clicks: number; impressions: number; position: number };

/** searchAnalytics rows by date and page, folded to the hub's page key. */
export function foldPages(rows: unknown[]): PageDay[] {
  const fold = new Map<string, { day: string; page: string; clicks: number; impressions: number; pos: number }>();
  for (const r of rows as Raw[]) {
    const day = r?.keys?.[0], page = normPage(String(r?.keys?.[1] ?? ""));
    if (!isDay(day) || !page) continue;
    const k = `${day}|${page}`, o = fold.get(k) ?? { day, page, clicks: 0, impressions: 0, pos: 0 };
    const im = n(r.impressions);
    o.clicks += Math.round(n(r.clicks)); o.impressions += Math.round(im); o.pos += n(r.position) * im;
    fold.set(k, o);
  }
  return [...fold.values()].map((o) => ({ day: o.day, page: o.page, clicks: o.clicks, impressions: o.impressions, position: o.impressions ? r2(o.pos / o.impressions) : 0 }));
}

export type AiPageDay = { day: string; page: string; clicks: number; impressions: number };

/** generativeAi rows by date and page, folded to the page key (no position in this scope). */
export function foldAiPages(rows: unknown[]): AiPageDay[] {
  const fold = new Map<string, AiPageDay>();
  for (const r of rows as Raw[]) {
    const day = r?.keys?.[0], page = normPage(String(r?.keys?.[1] ?? ""));
    if (!isDay(day) || !page) continue;
    const k = `${day}|${page}`, o = fold.get(k) ?? { day, page, clicks: 0, impressions: 0 };
    o.clicks += Math.round(n(r.clicks)); o.impressions += Math.round(n(r.impressions));
    fold.set(k, o);
  }
  return [...fold.values()];
}

/** generativeAi rows by date alone: whole-property daily totals. */
export function foldAiDays(rows: unknown[]): { day: string; clicks: number; impressions: number }[] {
  const out = new Map<string, { day: string; clicks: number; impressions: number }>();
  for (const r of rows as Raw[]) {
    const day = r?.keys?.[0];
    if (!isDay(day)) continue;
    const o = out.get(day) ?? { day, clicks: 0, impressions: 0 };
    o.clicks += Math.round(n(r.clicks)); o.impressions += Math.round(n(r.impressions));
    out.set(day, o);
  }
  return [...out.values()];
}

/**
 * The windows one visit reads, newest first: the last RECENT_DAYS (which also picks up days Google settles late),
 * then WINDOW_DAYS-day windows walking back from `held` (the earliest day already stored) to `floor`, at most `max`
 * of them. Once `held` reaches the floor only the recent window is returned.
 */
export function planWindows(today: string, held: string | null, floor: string, max: number): [string, string][] {
  const recentFrom = addDays(today, -RECENT_DAYS);
  const out: [string, string][] = [[recentFrom, today]];
  let from = held && held < recentFrom ? held : recentFrom;
  while (from > floor && out.length < max + 1) {
    const to = addDays(from, -1);
    const a = addDays(to, -(WINDOW_DAYS - 1));
    out.push([a < floor ? floor : a, to]);
    from = a < floor ? floor : a;
  }
  return out;
}

/** The floor for page history: PAGE_HISTORY_DAYS back, never before Search Console's own 16 months need it. */
export const pageFloor = (today: string): string => addDays(today, -PAGE_HISTORY_DAYS);
