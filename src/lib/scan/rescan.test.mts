import assert from "node:assert/strict";
import { test } from "node:test";

import { RESCAN_WINDOW_DAYS, rescanState } from "./rescan-state.ts";

const NOW = Date.parse("2026-12-01T12:00:00Z");
test("no rescans used: allowed", () => {
  assert.deepEqual(rescanState([], NOW), { allowed: true, nextAt: null });
});
test("one inside the window: refused, next date is 30 days after it", () => {
  const s = rescanState(["2026-11-20T12:00:00Z"], NOW);
  assert.equal(s.allowed, false);
  assert.equal(s.nextAt, "2026-12-20T12:00:00.000Z");
});
test("one outside the window: allowed again", () => {
  assert.equal(rescanState(["2026-10-01T12:00:00Z"], NOW).allowed, true);
});
test("window is thirty days", () => assert.equal(RESCAN_WINDOW_DAYS, 30));
