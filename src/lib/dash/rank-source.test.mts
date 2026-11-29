import assert from "node:assert/strict";
import { test } from "node:test";

import { chooseRank } from "./rank-source.ts";

const g = (pos: number | null, impr: number) => ({ pos, impr, from: "2026-10-31", to: "2026-11-27" });

test("Search Console with impressions is the position, with its dates", () => {
  const r = chooseRank({ gsc: g(6.3, 10), simPos: 6, simRead: true });
  assert.deepEqual([r.pos, r.source, r.differs, r.from, r.to], [6.3, "gsc", false, "2026-10-31", "2026-11-27"]);
});

test("without impressions the simulated check stands in, and with no read there is no position", () => {
  assert.deepEqual(chooseRank({ gsc: g(60, 0), simPos: 72, simRead: true }), { pos: 72, source: "sim", differs: false, sim: 72, simRead: true, gscImpr: 0 });
  assert.equal(chooseRank({ gsc: null, simPos: null, simRead: true }).source, "sim", "read, not in the top 100: still a simulated answer");
  assert.equal(chooseRank({ gsc: null, simPos: null, simRead: false }).source, null);
  assert.equal(chooseRank({ gsc: g(null, 5), simPos: 3, simRead: true }).source, "sim", "a null average is not a figure");
});

test("more than 5 places apart: Search Console wins and the difference is flagged", () => {
  assert.equal(chooseRank({ gsc: g(6.3, 10), simPos: 16, simRead: true }).differs, true);
  assert.equal(chooseRank({ gsc: g(6.3, 10), simPos: 11, simRead: true }).differs, false, "exactly 5 is not more than 5");
  assert.equal(chooseRank({ gsc: g(6.3, 10), simPos: 12, simRead: true }).differs, true);
  assert.equal(chooseRank({ gsc: g(6.3, 10), simPos: 12, simRead: true }).pos, 6.3);
  assert.equal(chooseRank({ gsc: g(40, 3), simPos: null, simRead: true }).differs, true, "not found in the simulated top 100 against a Search Console 40");
  assert.equal(chooseRank({ gsc: g(98, 3), simPos: null, simRead: true }).differs, false);
  assert.equal(chooseRank({ gsc: g(40, 3), simPos: null, simRead: false }).differs, false, "nothing to differ from");
});
