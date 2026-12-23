/**
 * The Traffic page's arithmetic (23 Dec 2026). Visits from search and AI, read from the Google Analytics rows the hub
 * already keeps (traffic-io.ts says how). A day with no row is missing, never 0. Search Console clicks are a different
 * measure and are never added to visits. Plain module: node --test runs it.
 */
export const PERIODS = ["week", "month", "quarter"] as const;
export type Period = (typeof PERIODS)[number];
export const periodFrom = (v: unknown): Period => (PERIODS as readonly unknown[]).includes(v) ? (v as Period) : "month";

/** Below this share of last year's days, no comparison is drawn. */
export const ENOUGH = 0.6;

const DAY_MS = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const at = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => iso(at(d) + n * DAY_MS);
export const daysBetween = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY_MS) + 1;

/** The same date a year earlier; 29 February reads as 28. */
export function yearBefore(d: string): string {
  const out = `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;
  return out.endsWith("-02-29") ? `${out.slice(0, 8)}28` : out;
}

/** Week (from Monday), month or quarter to date, ending on the last whole day: yesterday. */
export function periodRange(period: Period, today: string): { start: string; anchor: string } {
  const anchor = addDays(today, -1);
  const d = new Date(at(anchor));
  if (period === "week") return { start: addDays(anchor, -((d.getUTCDay() + 6) % 7)), anchor };
  const month = period === "month" ? d.getUTCMonth() : Math.floor(d.getUTCMonth() / 3) * 3;
  return { start: iso(Date.UTC(d.getUTCFullYear(), month, 1)), anchor };
}

/** The sources shown, in order. Copilot counts inside Bing, as in the hub's own reports. */
export const SOURCES = [
  { key: "google", label: "Google", cols: ["google"], ai: false },
  { key: "bing", label: "Bing (including Copilot)", cols: ["bing", "copilot"], ai: false },
  { key: "other_search", label: "Other search", cols: ["other_search"], ai: false },
  { key: "chatgpt", label: "ChatGPT", cols: ["chatgpt"], ai: true },
  { key: "perplexity", label: "Perplexity", cols: ["perplexity"], ai: true },
  { key: "gemini", label: "Gemini", cols: ["gemini"], ai: true },
  { key: "claude", label: "Claude", cols: ["claude"], ai: true },
  { key: "other_ai", label: "Other AI", cols: ["other_ai"], ai: true },
] as const;
export type SourceKey = (typeof SOURCES)[number]["key"];

export type DayRow = { day: string } & Partial<Record<string, number | string>>;
export type PageRow = { page: string; engine: string; sessions: number };
export type HubTraffic = { found: boolean; days: DayRow[]; pages: PageRow[]; pagesFrom: string | null };

const AI_ENGINES = new Set(["chatgpt", "perplexity", "gemini", "claude", "other_ai"]);
const visits = (r: DayRow, cols: readonly string[]) => cols.reduce((n, c) => n + (Number(r[c]) || 0), 0);
const ALL_COLS = SOURCES.flatMap((s) => s.cols);

export type Visits = {
  start: string;
  end: string;
  total: number;
  search: number;
  ai: number;
  /** Days of the period with a reading, of the days it spans. */
  days: number;
  span: number;
  /** null when last year has too few days: no percentage is shown. */
  last: { total: number; search: number; ai: number } | null;
  sources: { key: SourceKey; label: string; now: number; then: number | null }[];
  series: { day: string; now: number | null; then: number | null }[];
  pages: { search: { page: string; sessions: number }[]; ai: { page: string; sessions: number }[] };
  /** Set when landing pages were first recorded after the period began. */
  pagesSince: string | null;
};

/** null when the period holds no reading at all. */
export function visitsFor(hub: HubTraffic, period: Period, today: string): Visits | null {
  const { start, anchor } = periodRange(period, today);
  const byDay = new Map(hub.days.map((r) => [r.day.slice(0, 10), r]));
  const latest = [...byDay.keys()].filter((d) => d >= start && d <= anchor).sort().at(-1);
  if (!latest) return null;
  const end = latest;
  const span = daysBetween(start, end);
  const dates = Array.from({ length: span }, (_, i) => addDays(start, i));
  const now = dates.flatMap((d) => byDay.get(d) ?? []);
  const then = dates.flatMap((d) => byDay.get(yearBefore(d)) ?? []);
  const enough = then.length >= span * ENOUGH;
  const sum = (rows: DayRow[], cols: readonly string[]) => rows.reduce((n, r) => n + visits(r, cols), 0);
  const split = (rows: DayRow[]) => {
    const ai = sum(rows, SOURCES.filter((s) => s.ai).flatMap((s) => s.cols));
    const total = sum(rows, ALL_COLS);
    return { total, search: total - ai, ai };
  };
  const top = (ai: boolean) => {
    const by = new Map<string, number>();
    for (const r of hub.pages) {
      if (r.engine === "direct" || r.engine === "other" || AI_ENGINES.has(r.engine) !== ai) continue;
      by.set(r.page, (by.get(r.page) ?? 0) + r.sessions);
    }
    return [...by].map(([page, sessions]) => ({ page, sessions })).sort((a, b) => b.sessions - a.sessions || a.page.localeCompare(b.page)).slice(0, 8);
  };
  return {
    start, end, span, days: now.length,
    ...split(now),
    last: enough ? split(then) : null,
    sources: SOURCES.map((s) => ({ key: s.key, label: s.label, now: sum(now, s.cols), then: enough ? sum(then, s.cols) : null }))
      .filter((s) => s.now > 0 || (s.then ?? 0) > 0),
    series: dates.map((day) => {
      const a = byDay.get(day), b = enough ? byDay.get(yearBefore(day)) : undefined;
      return { day, now: a ? visits(a, ALL_COLS) : null, then: b ? visits(b, ALL_COLS) : null };
    }),
    pages: { search: top(false), ai: top(true) },
    pagesSince: hub.pagesFrom && hub.pagesFrom > start ? hub.pagesFrom : null,
  };
}

/** Whole-percent change, or null when there is nothing to compare with. */
export const change = (now: number, then: number | null | undefined): number | null => (then ? Math.round(((now - then) / then) * 100) : null);

export type ConsoleRow = { day: string; clicks: number; impressions: number; surface?: string };
export type Console = { clicks: number; impressions: number; to: string } | null;

/** Search Console's own totals over the period; null when it has no day in it. */
export function consoleTotals(rows: ConsoleRow[], start: string, anchor: string): Console {
  const inside = rows.filter((r) => r.day >= start && r.day <= anchor && (r.surface ?? "search") === "search");
  if (!inside.length) return null;
  return {
    clicks: inside.reduce((n, r) => n + Number(r.clicks), 0),
    impressions: inside.reduce((n, r) => n + Number(r.impressions), 0),
    to: inside.map((r) => r.day).sort().at(-1)!,
  };
}
