import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { MAIL_OUTCOMES, readMailOutcome } from "./mail-outcome.ts";

const route = readFileSync(new URL("../../app/api/scan/[token]/email-report/route.ts", import.meta.url), "utf8");
const mail = readFileSync(new URL("./report-mail.ts", import.meta.url), "utf8");
const ui = readFileSync(new URL("../../components/scan/ResultActions.tsx", import.meta.url), "utf8");

/**
 * 15 Dec 2026: "Email me this report" said Sent whatever the provider did, and a failed send kept the one-per-scan claim,
 * so every retry read "already on its way". These hold the three halves of the fix.
 */
test("a failed send has its own outcome, which the no-script path can carry", () => {
  assert.equal(MAIL_OUTCOMES.sendfailed.ok, false);
  assert.equal(readMailOutcome("sendfailed"), "sendfailed");
  assert.match(MAIL_OUTCOMES.sendfailed.message, /Nothing was sent/);
});

test("the route answers from what the send did, not from having tried", () => {
  assert.match(route, /const outcome = await sendRequestedReport\(scan\.id\)/);
  assert.match(route, /outcome === "failed"[\s\S]{0,200}status: 502/);
  assert.match(route, /STALE_CLAIM_MS/);
});

test("a send the provider did not accept gives its claim back, and only while no message id is stored", () => {
  assert.equal((mail.match(/await release\(scanId\)/g) ?? []).length, 3, "every failure path releases");
  assert.match(mail, /update\(\{ report_email_sent_at: null \}\)[\s\S]{0,120}\.is\("report_email_message_id", null\)/);
  assert.match(mail, /return "sent"/);
});

test("the button shows the server's message as success or error", () => {
  assert.match(ui, /setErr\(data\.message \?\?/);
  assert.match(ui, /setNote\(/);
  assert.match(ui, /catch \{\s*setErr\(/);
});
