import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { RESEND_GAP_MS, resendWaitMs, sentToMessage } from "./report-resend.ts";

const NOW = Date.parse("2026-12-16T12:00:00Z");
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("a resend waits a minute per scan and not a moment longer", () => {
  assert.equal(RESEND_GAP_MS, 60_000);
  assert.equal(resendWaitMs(null, NOW), 0);
  assert.equal(resendWaitMs("not a date", NOW), 0);
  assert.equal(resendWaitMs(new Date(NOW - 10_000).toISOString(), NOW), 50_000);
  assert.equal(resendWaitMs(new Date(NOW - 61_000).toISOString(), NOW), 0);
});

test("the success line names the masked address and is only built from an accepted send", () => {
  assert.equal(sentToMessage("jo@example.com"), "Sent to j•@example.com.");
  assert.doesNotMatch(sentToMessage("jo@example.com"), /jo@/);
});

test("the button posts to the same door as the Rather not wait box, with resend, and nothing else", () => {
  const actions = read("../../components/scan/ResultActions.tsx");
  const flow = read("../../components/scan/ScanFlow.tsx");
  assert.match(actions, /"\/api\/scan\/" \+ p\.token \+ "\/email-report"/);
  assert.match(flow, /"\/api\/scan\/" \+ p\.token \+ "\/email-report"/);
  assert.match(actions, /resend: true/);
  assert.match(actions, /OFFER_COPY\.submit/);
  assert.match(actions, /OFFER_COPY\.privacyPartner|OFFER_COPY\.privacy/);
  // an address already on the scan is used without asking again
  assert.match(actions, /p\.mailedTo && !note && !busy/);
});

test("the route gives the claim back on a resend, to a completed scan only, and says Sent only after the provider accepted", () => {
  const route = read("../../app/api/scan/[token]/email-report/route.ts");
  assert.match(route, /resend && scan\.status === "complete"/);
  assert.match(route, /report_email_message_id: null/);
  assert.match(route, /resendWaitMs\(sentAt/);
  // the success message is built after sendRequestedReport returned, and a failure returns before it
  const sendAt = route.indexOf("await sendRequestedReport");
  const failAt = route.indexOf('outcome === "failed"', sendAt);
  const okAt = route.indexOf("sentToMessage(email)", sendAt);
  assert.ok(sendAt > 0 && failAt > sendAt && okAt > failAt);
  // no lead is created here: the route never touches the leads or hub tables
  assert.doesNotMatch(route, /from\("leads?"\)|hub/i);
});

test("the one send keeps its partner mark and its one template", () => {
  const mail = read("./report-mail.ts");
  assert.match(mail, /partner: externalPartner\(row\.ref\) !== null/);
  assert.match(mail, /sendReportReadyEmail\(/);
});
