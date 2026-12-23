import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { type CheckSpec, type Reader, applyCheck, runCheck } from "./check.ts";
import { monthGroups, monthLimit, shapeOnSite, statusView } from "./content.ts";
import { NOT_FOR_CUSTOMERS, shapeProof } from "./rules.ts";

/** "Content opportunity this month" (Danny, 23 Dec 2026): the client-safe shape, the months, the limit and the checker. */
const ROOT = join(fileURLToPath(import.meta.url), "..", "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const row = (o: Record<string, unknown> = {}) => ({
  id: "1", month: "2027-01-01", title: "Shown", detail: null, status: "planned" as const, needs_client: false, brief_id: null, archived_at: null,
  theme: "faqs" as const, position: 100, prompt: "PROMPT-TEXT", held: false, hold_reason: null, internal_note: "NOTE-TEXT", status_set_by: "someone@x.test",
  check_state: { result: "looks_done" as const, checked_at: "2026-12-23T10:00:00Z", evidence: [{ what: "UNSURE-WHAT", url: "https://x.test/", snippet: "SNIPPET" }] },
  ...o,
});
const raw = (onsite: Record<string, unknown> | null, ...actions: ReturnType<typeof row>[]) => ({ audit: null, items: [], gaps: [], actions, onsite });

test("a customer never gets a held row, a hold reason, a note, 'not confirmed' or what the checker was unsure about", () => {
  const held = row({ id: "2", title: "HELD-TITLE", held: true, hold_reason: "REASON-TEXT" });
  const view = shapeProof(raw({ made_by: "customer_agency", confirmed: false, uses_claude: true, site_mode: "live" }, row(), held), false);
  const sent = JSON.stringify(view);
  for (const secret of ["HELD-TITLE", "REASON-TEXT", "NOTE-TEXT", "UNSURE-WHAT", "SNIPPET", "looks_done", "confirmed", "customer_agency", "status_set_by", "someone@x.test", "check_state", "hold_reason", "\"held\""]) assert.ok(!sent.includes(secret), secret);
  assert.equal(view.actions.length, 1);
  assert.equal(view.actions[0]!.checked_at, "2026-12-23T10:00:00Z");
  assert.equal(view.actions[0]!.prompt, "PROMPT-TEXT");
  const staff = JSON.stringify(shapeProof(raw({ confirmed: false }, row(), held), true));
  for (const s of ["HELD-TITLE", "REASON-TEXT", "NOTE-TEXT", "UNSURE-WHAT", "\"confirmed\":false"]) assert.ok(staff.includes(s), s);
});

test("the example prompt reaches only a customer who uses Claude; a redesign has no prompt and no last-checked date", () => {
  assert.equal(shapeProof(raw(null, row()), false).actions[0]!.prompt, undefined);
  const redesign = shapeProof(raw({ uses_claude: true, site_mode: "redesign" }, row()), false);
  assert.equal(redesign.actions[0]!.prompt, undefined);
  assert.equal(redesign.actions[0]!.checked_at, undefined);
  assert.equal(redesign.onsite.by, "redesign");
  assert.equal(shapeOnSite(null, false).staff, undefined);
});

test("status labels: a redesign reads 'For your new site' in place of Not started and In progress, and keeps With you and Done", () => {
  assert.deepEqual((["planned", "in_progress", "with_you", "done"] as const).map((s) => statusView(s, true).label), ["For your new site", "For your new site", "With you", "Done"]);
});

test("months run oldest to newest; this month opens, else the next with something, labelled", () => {
  const r = (month: string, position = 100) => ({ month, position });
  const a = monthGroups([r("2027-02-01"), r("2027-01-01", 20), r("2027-01-01", 10)], "2026-12-23");
  assert.deepEqual(a.months.map((m) => m.month), ["2027-01-01", "2027-02-01"]);
  assert.equal(a.open, "2027-01-01");
  assert.equal(a.months[0]!.tag, "Next month");
  assert.deepEqual(a.months[0]!.items.map((i) => i.position), [10, 20]);
  assert.equal(monthGroups([r("2026-12-01"), r("2027-01-01")], "2026-12-23").open, "2026-12-01");
  assert.equal(monthGroups([r("2026-10-01"), r("2026-11-01")], "2026-12-23").open, "2026-11-01");
  assert.equal(monthGroups([], "2026-12-23").open, null);
});

test("two new suggestions a month from February 2027; January keeps its three", () => {
  assert.equal(monthLimit("2027-01-01"), 5);
  assert.equal(monthLimit("2027-02-01"), 2);
  const edit = read("src/lib/proof/edit.ts");
  assert.equal([...edit.matchAll(/await monthIsFull\(/g)].length, 3, "add, a move to another month, and accepting a sector suggestion");
});

const site: Record<string, string> = {
  "https://x.test": `<title>Home</title><nav><a href="/menu-only">Menu</a></nav><h1>Hi</h1><a href="/case-studies/old">Old</a>`,
  "https://x.test/": `<title>Home</title><nav><a href="/menu-only">Menu</a></nav><h1>Hi</h1><a href="/case-studies/old">Old</a>`,
  "https://x.test/sitemap.xml": `<urlset><loc>https://x.test/case-studies/old</loc><loc>https://x.test/case-studies/new-one</loc></urlset>`,
  "https://x.test/case-studies/new-one": `<title>A new story</title>`,
  "https://x.test/service": `<title>Service</title><nav><a href="/case-studies/nav">n</a></nav><p>See <a href="/case-studies/new-one">how we did it</a>.</p>`,
};
const reader: Reader = async (url) => (site[url] ? { url, html: site[url]! } : null);
const linkRule = { kind: "link", what: "linked", from: "https://x.test/service", to: "^/case-studies/.+" } as const;
const titleRule = { kind: "text", what: "word", url: "https://x.test/service", match: "nowhere" } as const;
const run = (rules: CheckSpec["rules"]) => runCheck({ rules }, "x.test", reader);

test("checker: done only when everything is found, each with an address and a snippet; some is in progress", async () => {
  const done = await run([linkRule, { kind: "page", what: "new page", path: "^/case-studies/.+", not: ["https://x.test/case-studies/old"] }]);
  assert.equal(done.result, "done");
  assert.ok(done.result === "done" && done.evidence.length === 2 && done.evidence.every((e) => e.url && e.snippet));
  assert.equal((await run([linkRule, titleRule])).result, "partial");
  assert.equal((await run([titleRule])).result, "none");
  assert.equal((await run([{ kind: "link", what: "menu is not the body", from: "https://x.test/", to: "^/menu-only" }])).result, "none");
});

test("checker: an unsure match or a part only a person can judge goes to staff; an unread page or another site changes nothing", async () => {
  assert.equal((await run([{ ...linkRule, unsure: true }])).result, "looks_done");
  assert.equal((await run([linkRule, { kind: "person", what: "a person" }])).result, "looks_done");
  assert.equal((await run([{ kind: "person", what: "a person" }])).result, "manual");
  assert.equal((await run([linkRule, { ...titleRule, url: "https://x.test/missing" }])).result, "unreadable");
  assert.equal((await run([{ ...titleRule, url: "https://elsewhere.test/" }])).result, "unreadable");
});

test("checker: staff's status wins, nothing moves backwards, held rows do not move, unclear changes nothing seen", async () => {
  const done = await run([linkRule]);
  const none = await run([titleRule]);
  const unsure = await run([{ ...linkRule, unsure: true }]);
  const now = "2027-01-04T06:30:00Z";
  assert.equal(applyCheck({ status: "planned" }, done, now)!.status, "done");
  assert.equal(applyCheck({ status: "planned", status_set_by: "a@b.test" }, done, now)!.status, undefined);
  assert.equal(applyCheck({ status: "planned", held: true }, done, now)!.status, undefined);
  assert.equal(applyCheck({ status: "done" }, none, now)!.status, undefined);
  assert.equal(applyCheck({ status: "in_progress" }, none, now)!.status, undefined);
  assert.equal(applyCheck({ status: "planned" }, unsure, now)!.status, undefined);
  assert.equal(applyCheck({ status: "planned" }, { result: "unreadable" }, now), null);
});

test("census: the weekly check is scheduled and switched off, and reads only", () => {
  const route = read("src/app/api/cron/content-check/route.ts");
  assert.match(route, /data\?\.value !== true\) return/);
  assert.match(read("vercel.json"), /api\/cron\/content-check/);
  for (const f of ["src/lib/proof/check.ts", "src/lib/proof/check-run.ts", "src/lib/proof/reader.ts"]) assert.doesNotMatch(read(f), /anthropic|resend|dataforseo|\.delete\(/i, f);
});

test("census: the section's copy names no vendor or cost, has no em-dash, and asks the upgrade question nowhere inside it", () => {
  for (const f of ["src/components/dash/ContentSection.tsx", "src/components/dash/ContentCard.tsx", "src/components/dash/MonthPicker.tsx", "src/lib/proof/content.ts"]) {
    const src = read(f);
    assert.ok(!NOT_FOR_CUSTOMERS.test(src), f);
    assert.ok(!src.includes("\u2014"), f);
    assert.doesNotMatch(src, /upsell|plan options|TierName/, f);
  }
  const sec = read("src/components/dash/ContentSection.tsx");
  for (const m of sec.matchAll(/<(ActionEdit|OnSiteEdit|SuggestionActions|StaffNotes)\b/g)) assert.match(sec.slice(Math.max(0, m.index! - 60), m.index!), /staff( && site\.staff)? \? $/, `${m[1]} must sit behind staff`);
  const m = read("supabase/migrations/20261223150000_content_opportunity.sql");
  assert.doesNotMatch(m, /^\s*(drop|truncate|delete from)\b|alter column/im, "additive only");
});
