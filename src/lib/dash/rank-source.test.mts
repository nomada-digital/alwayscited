import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { CONSOLE_LINE_MIN_IMPRESSIONS, RANK_DIFF_PLACES, consoleLine } from "./rank-source.ts";

const g = (pos: number | null, impr: number) => ({ pos, impr, from: "2026-10-31", to: "2026-11-27" });
const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("Search Console is a second line only from 50 impressions, with its dates", () => {
  assert.equal(CONSOLE_LINE_MIN_IMPRESSIONS, 50);
  assert.deepEqual(consoleLine({ gsc: g(60.14, 153), pos: 58, read: true }), { pos: 60.1, impr: 153, from: "2026-10-31", to: "2026-11-27", differs: false });
  assert.equal(consoleLine({ gsc: g(6.3, 10), pos: 6, read: true }), null, "COMMON, craft cms agency york: 10 impressions is not shown");
  assert.equal(consoleLine({ gsc: g(83, 2), pos: null, read: true }), null, "COMMON, yorkshire: 2 impressions is not shown");
  assert.equal(consoleLine({ gsc: g(12, 49), pos: 12, read: true }), null);
  assert.notEqual(consoleLine({ gsc: g(12, 50), pos: 12, read: true }), null);
  assert.equal(consoleLine({ gsc: g(null, 500), pos: 3, read: true }), null, "a null average is not a figure");
  assert.equal(consoleLine({ gsc: null, pos: 3, read: true }), null);
  assert.deepEqual(consoleLine({ gsc: { pos: 7, impr: 80 }, pos: 7, read: true }), { pos: 7, impr: 80, differs: false }, "no dates when the figure carries none");
});

test("more than 5 places apart is flagged, and only against a current daily reading", () => {
  assert.equal(RANK_DIFF_PLACES, 5);
  assert.equal(consoleLine({ gsc: g(60.1, 153), pos: 72, read: true })!.differs, true);
  assert.equal(consoleLine({ gsc: g(10, 60), pos: 15, read: true })!.differs, false, "exactly 5 is not more than 5");
  assert.equal(consoleLine({ gsc: g(10, 60), pos: 16, read: true })!.differs, true);
  assert.equal(consoleLine({ gsc: g(10, 60), pos: 4, read: true })!.differs, true);
  assert.equal(consoleLine({ gsc: g(40, 60), pos: null, read: true })!.differs, true, "not in the daily top 100 against a Search Console 40");
  assert.equal(consoleLine({ gsc: g(98, 60), pos: null, read: true })!.differs, false);
  assert.equal(consoleLine({ gsc: g(40, 60), pos: null, read: false })!.differs, false, "nothing read to differ from");
});

test("the daily check is always the position: Search Console never stands in for it, for any client", () => {
  const f = src("../../components/dash/Figures.tsx");
  assert.ok(!/consoleFallback|ConsolePos\b/.test(f), "the stand-in is gone from the figures");
  assert.match(f, /consoleLine\(\{ gsc: p\.gsc, pos: p\.pos, read: p\.read && !p\.stale \}\)/);
  assert.match(f, /Search Console, real searches/);
  for (const p of ["./beta-flag.ts", "./beta.ts", "./page-data.ts", "./model.ts", "../../proxy.ts"]) assert.ok(!/RANK_CLIENTS|rankBetaOn|rankAsk|chooseRank/.test(src(p)), `${p}: no per-client rank switch`);
});
