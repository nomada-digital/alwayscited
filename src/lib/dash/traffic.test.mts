import assert from "node:assert/strict";
import { test } from "node:test";

import { addDays, change, consoleTotals, periodFrom, periodRange, visitsFor, yearBefore, type HubTraffic } from "./traffic.ts";

// Invented figures.
const run = (from: string, days: number, cols: Record<string, number>) => Array.from({ length: days }, (_, i) => ({ day: addDays(from, i), ...cols }));
const hub = (days: ReturnType<typeof run>, pages: HubTraffic["pages"] = [], pagesFrom: string | null = null): HubTraffic => ({ found: true, days, pages, pagesFrom });
const TODAY = "2026-03-11";

test("week, month and quarter to date end yesterday", () => {
  assert.deepEqual(periodRange("week", TODAY), { start: "2026-03-09", anchor: "2026-03-10" });
  assert.deepEqual(periodRange("month", TODAY), { start: "2026-03-01", anchor: "2026-03-10" });
  assert.deepEqual(periodRange("quarter", TODAY), { start: "2026-01-01", anchor: "2026-03-10" });
  assert.deepEqual(periodRange("month", "2026-03-01"), { start: "2026-02-01", anchor: "2026-02-28" });
  assert.equal(periodFrom("year"), "month");
  assert.equal(yearBefore("2028-02-29"), "2027-02-28");
});

test("Copilot counts inside Bing, and sources with nothing either year are left out", () => {
  const v = visitsFor(hub([...run("2026-03-01", 10, { google: 3, bing: 1, copilot: 1, chatgpt: 2 }), ...run("2025-03-01", 10, { google: 2, claude: 1 })]), "month", TODAY)!;
  assert.deepEqual([v.total, v.search, v.ai], [70, 50, 20]);
  assert.deepEqual(v.sources.map((s) => [s.key, s.now, s.then]), [["google", 30, 20], ["bing", 20, 0], ["chatgpt", 20, 0], ["claude", 0, 10]]);
  assert.equal(change(v.total, v.last!.total), 133);
});

test("under 60% of last year's days: no comparison at all", () => {
  const v = visitsFor(hub([...run("2026-03-01", 10, { google: 3 }), ...run("2025-03-01", 5, { google: 2 })]), "month", TODAY)!;
  assert.equal(v.last, null);
  assert.ok(v.sources.every((s) => s.then === null));
  assert.ok(v.series.every((p) => p.then === null));
  assert.ok(visitsFor(hub([...run("2026-03-01", 10, { google: 3 }), ...run("2025-03-01", 6, { google: 2 })]), "month", TODAY)!.last);
});

test("a missing day is missing, never 0, and a period with no reading is not a zero", () => {
  const v = visitsFor(hub([...run("2026-03-01", 2, { google: 3 }), ...run("2026-03-04", 1, { google: 3 })]), "month", TODAY)!;
  assert.equal(v.end, "2026-03-04");
  assert.equal(v.series[2]!.now, null);
  assert.deepEqual([v.days, v.span], [3, 4]);
  assert.equal(visitsFor(hub(run("2025-03-01", 10, { google: 2 })), "month", TODAY), null);
});

test("landing pages split by search and AI, without direct or other visits", () => {
  const pages = [
    { page: "/a", engine: "google", sessions: 4 }, { page: "/a", engine: "duckduckgo", sessions: 1 },
    { page: "/b", engine: "chatgpt", sessions: 3 }, { page: "/c", engine: "direct", sessions: 50 },
  ];
  const v = visitsFor(hub(run("2026-03-01", 10, { google: 1 }), pages, "2026-03-05"), "month", TODAY)!;
  assert.deepEqual(v.pages, { search: [{ page: "/a", sessions: 5 }], ai: [{ page: "/b", sessions: 3 }] });
  assert.equal(v.pagesSince, "2026-03-05");
});

test("Search Console totals keep to the period and to the search surface", () => {
  const rows = [{ day: "2026-02-28", clicks: 9, impressions: 9 }, { day: "2026-03-02", surface: "search", clicks: 1, impressions: 10 }, { day: "2026-03-02", surface: "discover", clicks: 5, impressions: 5 }];
  assert.deepEqual(consoleTotals(rows, "2026-03-01", "2026-03-10"), { clicks: 1, impressions: 10, to: "2026-03-02" });
  assert.equal(consoleTotals([], "2026-03-01", "2026-03-10"), null);
});
