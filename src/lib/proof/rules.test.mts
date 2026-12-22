import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { CHECKS, type ItemRow, NOT_FOR_CUSTOMERS, audienceOf, checkTotals, dedupeItems, roleIsNamed, effective, ownPage, passesAll, score, shapeProof, sortGaps, strengths, summary, wording } from "./rules.ts";

/**
 * The proof gap section (Danny, 20 Dec 2026): the four checks, B2B and B2C wording, the strengths-first score, the
 * agency's override, and the client-safe filter. The source censuses at the end hold the surfaces to it.
 */
const ROOT = join(fileURLToPath(import.meta.url), "..", "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const item = (o: Partial<ItemRow> = {}): ItemRow => ({ id: "i", audit_id: "a", kind: "testimonial", title: null, quote: "q", person: "P", role: "R", organisation: "O", url: "https://x.test/", own_page: false, problem_first: false, has_numbers: false, named_quote: true, linked_from_service: false, linked_from: [], services: [], evidence: {}, override: {}, internal_note: "secret", ...o });

test("four checks: an override is the final value, the audit's own value stays", () => {
  const i = item({ problem_first: false, override: { problem_first: true } });
  assert.equal(effective(i, "problem_first"), true);
  assert.equal(i.problem_first, false);
  assert.equal(effective(item({ named_quote: true, override: { named_quote: false } }), "named_quote"), false);
  assert.equal(ownPage(item({ own_page: false, override: { own_page: true } })), true);
  assert.equal(CHECKS.length, 4);
});

test("a piece passes only when all four pass", () => {
  const all = item({ problem_first: true, has_numbers: true, named_quote: true, linked_from_service: true });
  assert.equal(passesAll(all), true);
  assert.equal(passesAll({ ...all, has_numbers: false }), false);
  assert.equal(passesAll({ ...all, has_numbers: false, override: { has_numbers: true } }), true);
  assert.deepEqual(checkTotals([all, item()]), { problem_first: 1, has_numbers: 1, named_quote: 2, linked_from_service: 1 });
});

test("score line and plain status", () => {
  const ok = item({ problem_first: true, has_numbers: true, named_quote: true, linked_from_service: true });
  assert.deepEqual(score([ok, ok, ok, item()]), { pass: 3, total: 4, level: "strong" });
  assert.equal(score([ok, item(), item()]).level, "some_gaps");
  assert.equal(score([item(), item(), item()]).level, "big_gaps");
  assert.deepEqual(score([]), { pass: 0, total: 0, level: "big_gaps" });
});

test("never all red: a genuine strength first, from counts the data supports", () => {
  const seven = Array.from({ length: 7 }, () => item());
  assert.match(strengths(seven, [], "b2b")[0]!, /^7 named quotes/);
  const none = [item({ named_quote: false })];
  assert.ok(strengths(none, [{ proof_count: 1 }, { proof_count: 0 }], "b2b")[0]!.startsWith("1 of 2 services and sectors"));
  assert.match(strengths(none, [], "b2b")[0]!, /already have/);
  assert.match(strengths([], [{ proof_count: 0 }], "b2c")[0]!, /says clearly what you sell/);
  assert.deepEqual(strengths([], [], "b2b"), []);
  // a strength is never invented from nothing
  assert.ok(!strengths([item({ named_quote: false })], [], "b2b").some((s) => /named quote/.test(s)));
});

test("strengths agree in number at one and two", () => {
  const bare = item({ named_quote: false, has_numbers: false, own_page: false });
  const gapLine = (counts: number[]) => strengths([], counts.map((proof_count) => ({ proof_count })), "b2b")[0];
  assert.equal(gapLine([1]), "Your one service or sector already has proof behind it");
  assert.equal(gapLine([1, 0]), "1 of 2 services and sectors already has proof behind it");
  assert.equal(gapLine([1, 1]), "2 of 2 services and sectors already have proof behind them");
  const named = item({ named_quote: true, has_numbers: false, own_page: false });
  assert.equal(strengths([named], [], "b2b")[0], "1 named quote, with a person and where they are from");
  assert.equal(strengths([named, named], [], "b2b")[0], "2 named quotes, each with a person and where they are from");
  assert.equal(strengths([bare], [], "b2b")[0], "You already have 1 case study or testimonial on your site, which is the hard part");
  assert.equal(strengths([bare, bare], [], "b2c")[0], "You already have 2 pieces of proof on your site, which is the hard part");
});

test("B2B says case studies, B2C says reviews and customer stories; null is B2B", () => {
  assert.equal(audienceOf(null), "b2b");
  assert.equal(audienceOf(undefined), "b2b");
  assert.equal(audienceOf("b2b"), "b2b");
  assert.equal(audienceOf("b2c"), "b2c");
  assert.equal(wording("b2b").proof, "case studies");
  assert.equal(wording("b2c").proof, "reviews and customer stories");
  assert.equal(wording("b2b").checks.problem_first, "Leads with a specific problem");
  assert.equal(wording("b2c").checks.problem_first, "Names the situation or use case");
  for (const a of ["b2b", "b2c"] as const) for (const c of CHECKS) assert.ok(wording(a).checks[c] && wording(a).hint[c]);
});

test("zero-proof rows sort first", () => {
  const g = sortGaps([{ label: "B", proof_count: 2 }, { label: "A", proof_count: 0 }, { label: "C", proof_count: 0 }]);
  assert.deepEqual(g.map((x) => x.label), ["A", "C", "B"]);
});

test("client-safe: internal notes are removed from the rows for everyone but staff, archived actions never show", () => {
  const raw = {
    audit: { id: "a", run_at: "2026-12-20T00:00:00Z", source: "auto" as const, pages_read: 3 },
    items: [item()],
    gaps: [],
    actions: [
      { id: "1", month: "2026-12-01", title: "Live", detail: null, status: "planned" as const, needs_client: false, brief_id: null, internal_note: "dev name", archived_at: null },
      { id: "2", month: "2026-12-01", title: "Gone", detail: null, status: "done" as const, needs_client: false, brief_id: null, internal_note: null, archived_at: "2026-12-20T00:00:00Z" },
    ],
  };
  const customer = JSON.stringify(shapeProof(raw, false));
  assert.ok(!customer.includes("internal_note") && !customer.includes("secret") && !customer.includes("dev name") && !customer.includes("archived"));
  assert.ok(!customer.includes("Gone"));
  const staff = JSON.stringify(shapeProof(raw, true));
  assert.ok(staff.includes("secret") && staff.includes("dev name"));
});

test("the Overview card's figures carry a strength and the zero-proof count", () => {
  const view = { audit: { id: "a", run_at: "", source: "auto" as const, pages_read: 1 }, items: [item()], gaps: [{ id: "g", label: "X", kind: "service" as const, proof_count: 0, sold_on_url: null }], actions: [], sectors: [] };
  const s = summary(view, "b2b");
  assert.equal(s.zero, 1);
  assert.equal(s.label, "Big gaps");
  assert.ok(s.strength);
});

// ---- source censuses: the surfaces hold to the rules ----
test("census: internal_note is selected only for staff, and only the view-as page asks for staff", () => {
  const data = code("src/lib/proof/proof-data.ts");
  assert.equal([...data.matchAll(/internal_note/g)].length, 3, "internal_note appears only in the three staff-only selects (items, actions, sectors; sectors added 20 Dec 2026)");
  assert.match(data, /staff \? `\$\{SECTOR_COLS\}, internal_note` : SECTOR_COLS/);
  assert.match(data, /staff \? `\$\{ITEM_COLS\}, internal_note` : ITEM_COLS/);
  assert.match(data, /staff \? `\$\{ACTION_COLS\}, internal_note` : ACTION_COLS/);
  const page = read("src/app/dashboards/[client]/proof/page.tsx");
  assert.match(page, /const staff = !!viewAs;/);
  assert.match(read("src/app/dashboards/[client]/page.tsx"), /readProof\(raw\.client\.id, false\)/);
});

test("census: edit controls and internal notes render only under staff", () => {
  const sec = read("src/components/dash/ProofSection.tsx");
  for (const m of sec.matchAll(/<(ItemEdit|ActionEdit)\b/g)) {
    const before = sec.slice(Math.max(0, m.index! - 40), m.index!);
    assert.match(before, /staff \? $/, `${m[1]} must sit behind staff`);
  }
  for (const m of sec.matchAll(/internal_note/g)) {
    const line = sec.slice(sec.lastIndexOf("\n", m.index!) + 1, sec.indexOf("\n", m.index!));
    assert.match(line, /staff && /, "internal_note is read only behind staff");
  }
});

test("census: the edit route refuses anything but a live staff view token, and the notes never reach a customer page", () => {
  const route = read("src/app/api/dash/proof/route.ts");
  assert.match(route, /viewAs\(token, slug\)/);
  assert.match(route, /@nomadadigital\\\.co\\\.uk/);
  assert.doesNotMatch(route, /getSession|dashEmail/);
});

test("census: the badge, the explainer and the tracked-tier line are on the page", () => {
  const sec = read("src/components/dash/ProofSection.tsx");
  assert.match(sec, /Part of your <TierName tier="cited" \/> plan · \{onSiteCopy\(by\)\.badge\}/); // 22 Dec 2026: per client
  assert.match(sec, /tierCited \? \(/);
  // 22 Dec 2026: the line is per client now (config/onsite.ts): we recommend by default, "Fixing these gaps" only where we implement.
  assert.match(sec, /\{c\.upsell\} <TierName tier="cited" \/> plan/);
  const page = read("src/app/dashboards/[client]/proof/page.tsx");
  assert.match(page, /How well do you articulate your experience\?/);
  assert.match(page, /the pages AI picks are named, problem-first proof/);
  assert.match(read("src/components/dash/Shell.tsx"), /label: "Your experience"/);
});

test("census: no vendor names, placement costs or em-dashes in the section's copy or its migration", () => {
  for (const f of ["src/components/dash/ProofSection.tsx", "src/components/dash/ProofCard.tsx", "src/components/dash/OnSiteCard.tsx", "src/components/dash/SectorsBlock.tsx", "src/lib/proof/rules.ts", "src/config/onsite.ts", "src/app/dashboards/[client]/proof/page.tsx"]) {
    const src = code(f).replace(/export const NOT_FOR_CUSTOMERS.*\n/, "");
    assert.ok(!NOT_FOR_CUSTOMERS.test(src), `${f} names a vendor or a cost`);
    assert.ok(!src.includes("\u2014"), `${f} has an em-dash`);
  }
  assert.ok(NOT_FOR_CUSTOMERS.test("Fatgrid") && NOT_FOR_CUSTOMERS.test("placement cost $40"));
  const m = read("supabase/migrations/20261220010000_proof_gap.sql");
  assert.doesNotMatch(m, /\b(drop|truncate|delete from|alter column)\b/i, "additive only");
  assert.equal([...m.matchAll(/enable row level security/g)].length, 4);
});

test("census: the audit is append-only and the tables are never deleted from", () => {
  for (const f of ["src/lib/proof/edit.ts", "src/lib/proof/proof-data.ts", "supabase/scripts/proof-audit.mts"]) {
    assert.doesNotMatch(code(f), /\.delete\(|\bdelete from\b|\btruncate table\b/i, `${f} deletes`);
  }
  assert.match(read("supabase/scripts/proof-audit.mts"), /insert into proof_audits/);
});

test("the same quote or story found twice counts once: by normalised quote, else by title and address", () => {
  const a = item({ id: "a", quote: "We had been struggling to find a House Manager, and Michael found us one.", url: "https://x.test/" });
  const b = item({ id: "b", quote: "  we had been struggling to find a house manager and michael found us one  ", url: "https://x.test/testimonials", problem_first: true });
  const c = item({ id: "c", quote: "A different quote that is long enough to be its own piece." });
  assert.deepEqual(dedupeItems([a, b, c]).map((i) => i.id), ["b", "c"], "the copy that passes more checks is kept, in its first position's order");
  const s1 = item({ id: "s1", kind: "case_study", quote: null, title: "Building a Palace Team", url: "https://x.test/cs/palace/" });
  const s2 = item({ id: "s2", kind: "case_study", quote: null, title: "Building a palace team!", url: "https://www.x.test/cs/palace", own_page: true });
  const s3 = item({ id: "s3", kind: "case_study", quote: null, title: "Building a Palace Team", url: "https://x.test/cs/other" });
  assert.deepEqual(dedupeItems([s1, s2, s3]).map((i) => i.id), ["s2", "s3"]);
  assert.equal(shapeProof({ audit: null, items: [a, b, c], gaps: [], actions: [] }, false).items.length, 2, "the view de-duplicates too");
});

test("MOR keeps its clients anonymous on purpose: a role counts as a named quote there and nowhere else", () => {
  assert.equal(roleIsNamed("mortalentboutique-com"), true);
  assert.equal(roleIsNamed("common-agency"), false);
});

test("census: an action marked done is written to Work completed as on-page work, once, by the one work_items writer", () => {
  const edit = code("src/lib/proof/edit.ts");
  assert.match(edit, /logProofWork\(clientId, by, title, row\.detail\)/);
  assert.match(edit, /status === "done" && old\.status !== "done"/);
  const work = code("src/lib/dash/work.ts");
  assert.match(work, /kind: "on_page"/);
  assert.match(work, /\.eq\("title", t\)/, "one row per title");
  assert.doesNotMatch(edit, /from\("work_items"\)/, "work_items is written from work.ts only");
});

test("census: the on-site card is on the managed page and, as an opportunity, on the tracking plan page; the nav item is a sub-item beside Schema", () => {
  assert.match(read("src/app/dashboards/[client]/managed/page.tsx"), /<OnSiteCard [^>]*\bpaid\b/);
  assert.match(read("src/app/dashboards/[client]/plan/page.tsx"), /<OnSiteCard [^>]*paid=\{false\}/);
  const card = read("src/components/dash/OnSiteCard.tsx");
  assert.match(card, /How well do you articulate your experience\?/);
  assert.match(card, /See everything we found/);
  assert.match(card, /\{c\.upsell\} <TierName tier="cited" \/> plan/); // 22 Dec 2026: per client, config/onsite.ts
  const shell = read("src/components/dash/Shell.tsx");
  assert.match(shell, /label: "Schema"[^\n]*\n[^\n]*\n[^\n]*\n[^\n]*label: "Your experience", icon: "edit", sub: true/);
});
