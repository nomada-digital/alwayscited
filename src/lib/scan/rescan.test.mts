import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { RESCAN_LIMIT, RESCAN_PER_IP_PER_DAY, RESCAN_WINDOW_DAYS, ipRescanCapped, rescanState } from "./rescan-state.ts";
import { gateApplies } from "./lead-email.ts";
import { partnerMayUse } from "./handoff.ts";

const NOW = Date.parse("2026-12-15T12:00:00Z");

test("the limit is three per domain, thirty day window, one constant each", () => {
  assert.equal(RESCAN_LIMIT, 3);
  assert.equal(RESCAN_WINDOW_DAYS, 30);
});
test("no rescans used: allowed, three left", () => {
  assert.deepEqual(rescanState([], NOW), { allowed: true, nextAt: null, left: 3 });
});
test("one and two used: still allowed, with the count left", () => {
  assert.equal(rescanState(["2026-12-10T12:00:00Z"], NOW).left, 2);
  const two = rescanState(["2026-12-10T12:00:00Z", "2026-12-11T12:00:00Z"], NOW);
  assert.equal(two.allowed, true);
  assert.equal(two.left, 1);
});
test("the third used: refused, next date is 30 days after the oldest one", () => {
  const s = rescanState(["2026-12-12T12:00:00Z", "2026-12-10T12:00:00Z", "2026-12-11T12:00:00Z"], NOW);
  assert.equal(s.allowed, false);
  assert.equal(s.left, 0);
  assert.equal(s.nextAt, "2027-01-09T12:00:00.000Z");
});
test("rescans outside the window do not count", () => {
  assert.equal(rescanState(["2026-10-01T12:00:00Z", "2026-10-02T12:00:00Z", "2026-10-03T12:00:00Z"], NOW).left, 3);
});
test("per-IP daily guard: a caller is capped at the constant", () => {
  assert.equal(RESCAN_PER_IP_PER_DAY, 20);
  assert.equal(ipRescanCapped(RESCAN_PER_IP_PER_DAY - 1), false);
  assert.equal(ipRescanCapped(RESCAN_PER_IP_PER_DAY), true);
});
test("a rescan is not asked for an email again; a first scan is, except partners", () => {
  assert.equal(gateApplies({ team: false, domain: "example.com", ref: null }), true);
  assert.equal(gateApplies({ team: false, domain: "example.com", ref: null, rescan: true }), false);
  assert.equal(gateApplies({ team: false, domain: "example.com", ref: "vitalagency" }), false);
});
test("Jamaica is still refused on the Vital Agency link and offered only to The LAB", () => {
  assert.equal(partnerMayUse("vitalagency", "JM"), false);
  assert.equal(partnerMayUse("thelane", "JM"), false);
  assert.equal(partnerMayUse(null, "JM"), false);
  assert.equal(partnerMayUse("thelab", "JM"), true);
  assert.equal(partnerMayUse("vitalagency", "UK"), true);
});
test("the rerun route keeps the per-domain count, the IP guard and the partner ref; the rescan row carries no address", () => {
  const route = readFileSync(new URL("../../app/api/scan/[token]/rerun/route.ts", import.meta.url), "utf8");
  assert.match(route, /readIpRescanCap\(ipHash, since\)/);
  assert.match(route, /readRescanState\(from\.domain/);
  assert.match(route, /ref: from\.ref,/);
  assert.doesNotMatch(route, /report_email/);
});
test("the report offers Rescan beside the keyword and market chip, with the count left", () => {
  const view = readFileSync(new URL("../../components/scan/ResultView.tsx", import.meta.url), "utf8");
  assert.match(view, /p\.rescan\?\.allowed \? <RescanButton token=\{p\.token\} left=\{p\.rescan\.left\} \/>/);
});
