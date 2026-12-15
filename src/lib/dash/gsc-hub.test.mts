import assert from "node:assert/strict";
import { test } from "node:test";

import { AI_FLOOR, PAGE_HISTORY_DAYS, addDays, foldAiDays, foldAiPages, foldPages, normPage, pageFloor, planWindows } from "./gsc-hub.ts";

test("the page key is the hub's: no scheme, www, query, fragment or trailing slash", () => {
  assert.equal(normPage("https://www.Common.agency/blog/post/?utm=1#x"), "common.agency/blog/post");
  assert.equal(normPage("https://volunteero.org/"), "volunteero.org");
  assert.equal(normPage("volunteero.org/a/b//"), "volunteero.org/a/b");
  assert.equal(normPage("not a url ://"), "");
});

test("pages fold under the key: clicks and impressions add, position is impression-weighted", () => {
  const rows = foldPages([
    { keys: ["2026-12-01", "https://www.x.com/a/"], clicks: 1, impressions: 10, position: 2 },
    { keys: ["2026-12-01", "https://x.com/a"], clicks: 2, impressions: 30, position: 6 },
    { keys: ["2026-12-02", "https://x.com/a"], clicks: 0, impressions: 0, position: 0 },
    { keys: ["bad", "https://x.com/a"], clicks: 9, impressions: 9, position: 1 },
    { keys: ["2026-12-01", ""], clicks: 9, impressions: 9, position: 1 },
  ]);
  assert.equal(rows.length, 2);
  const d1 = rows.find((r) => r.day === "2026-12-01")!;
  assert.deepEqual({ ...d1 }, { day: "2026-12-01", page: "x.com/a", clicks: 3, impressions: 40, position: 5 });
  assert.equal(rows.find((r) => r.day === "2026-12-02")!.position, 0);
});

test("AI rows fold by page and by day without a position", () => {
  const pg = foldAiPages([{ keys: ["2026-12-01", "https://www.x.com/a/"], clicks: 1.2, impressions: 5 }, { keys: ["2026-12-01", "https://x.com/a"], clicks: 1, impressions: 7 }]);
  assert.deepEqual(pg, [{ day: "2026-12-01", page: "x.com/a", clicks: 2, impressions: 12 }]);
  assert.deepEqual(foldAiDays([{ keys: ["2026-12-01"], clicks: 3, impressions: 20 }, { keys: ["2026-12-01"], clicks: 1, impressions: 5 }, { keys: [""], clicks: 1, impressions: 1 }]), [{ day: "2026-12-01", clicks: 4, impressions: 25 }]);
});

test("windows: the recent 35 days first, then 28-day windows back to the floor, never past it", () => {
  const today = "2026-12-15";
  const first = planWindows(today, null, AI_FLOOR, 3);
  assert.deepEqual(first[0], ["2026-11-10", "2026-12-15"]);
  assert.deepEqual(first[1], ["2026-10-13", "2026-11-09"]);
  assert.equal(first.length, 4);
  // resumed from what is held: continues from there, contiguous
  const next = planWindows(today, first[3][0], AI_FLOOR, 2);
  assert.equal(next[1][1], addDays(first[3][0], -1));
  // at the floor: the recent window only
  assert.equal(planWindows(today, AI_FLOOR, AI_FLOOR, 6).length, 1);
  // the last window is clamped to the floor
  const all = planWindows(today, null, AI_FLOOR, 50);
  assert.equal(all.at(-1)![0], AI_FLOOR);
  for (let i = 1; i < all.length; i++) assert.equal(all[i][1], addDays(all[i - 1][0], -1));
});

test("page history is 485 days, the same as the site totals hold", () => {
  assert.equal(PAGE_HISTORY_DAYS, 485);
  assert.equal(pageFloor("2026-12-15"), addDays("2026-12-15", -485));
});
