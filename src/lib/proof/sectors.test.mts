import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  type ItemRow, type SectorRow, NOT_FOR_CUSTOMERS, SECTOR_MIN_PROOF, finalRecommendation, isStrong, latestSectorRun, linkingPlan, nextMonthStart, sectorAccepted, sectorAction, sectorRecommendation,
  sectorSummary, sectorWording, shapeProof, sortSectors, volumeLabel, volumeSourceLine,
} from "./rules.ts";

/**
 * "Sectors your work proves but your site doesn't say" (Danny, 20 Dec 2026): the rule, the wording, the linking plan and
 * the surfaces. The hub copies this rule and these labels for shared clients, so a change here is a change there.
 */
const ROOT = join(fileURLToPath(import.meta.url), "..", "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const item = (o: Partial<ItemRow> = {}): ItemRow => ({ id: "i", audit_id: "a", kind: "case_study", title: "T", quote: null, person: null, role: null, organisation: "O", url: "https://x.test/cs/1", own_page: true, problem_first: false, has_numbers: false, named_quote: false, linked_from_service: false, linked_from: [], services: [], evidence: {}, override: {}, ...o });
const row = (o: Partial<SectorRow> = {}): SectorRow => ({ id: "s", audit_id: "a", run_at: "2026-12-21T09:00:00Z", sector: "hospices", proof_item_ids: ["1", "2", "3"], claimed: false, claimed_url: null, search_term: "volunteer management for hospices", volume: 90, volume_source: "google_ads_search_volume:UK:2026-12-21", recommendation: "new_page", override: {}, detail: { service: "Volunteer management", market: "UK" }, ...o });

test("the rule: a new page needs at least two pieces of proof and a volume above zero", () => {
  assert.equal(SECTOR_MIN_PROOF, 2);
  assert.equal(sectorRecommendation({ proofCount: 2, claimed: false, volume: 1 }), "new_page");
  assert.equal(sectorRecommendation({ proofCount: 5, claimed: false, volume: 480 }), "new_page");
  assert.equal(sectorRecommendation({ proofCount: 1, claimed: false, volume: 5000 }), "say_clearly", "one piece of proof is not enough, whatever the volume");
  assert.equal(sectorRecommendation({ proofCount: 4, claimed: false, volume: 0 }), "say_clearly", "zero searches is not demand");
  assert.equal(sectorRecommendation({ proofCount: 4, claimed: false, volume: null }), "say_clearly", "no volume data is never enough, and is not treated as zero or as a pass");
});

test("the rule: where the site already says it, link the proof to that page, whatever the volume", () => {
  for (const volume of [null, 0, 300]) for (const proofCount of [1, 2, 9]) assert.equal(sectorRecommendation({ proofCount, claimed: true, volume }), "link_existing");
});

test("strong means at least three of the four checks pass, counting the agency's corrections", () => {
  assert.equal(isStrong(item({ problem_first: true, has_numbers: true, named_quote: true })), true);
  assert.equal(isStrong(item({ problem_first: true, has_numbers: true })), false);
  assert.equal(isStrong(item({ problem_first: true, has_numbers: true, override: { named_quote: true } })), true);
});

test("volume reads as a figure with its market, and as 'No volume data' when there is none", () => {
  assert.equal(volumeLabel(null), "No volume data");
  assert.equal(volumeLabel(null, "UK"), "No volume data");
  assert.equal(volumeLabel(1210, "UK"), "1,210 searches a month in UK");
  assert.equal(volumeLabel(1), "1 search a month");
  assert.equal(volumeLabel(0), "0 searches a month", "zero is a measured zero, not missing data");
  assert.equal(volumeSourceLine("google_ads_search_volume:UK:2026-12-21"), "Google search volume, UK, read 21 December 2026");
  assert.equal(volumeSourceLine("something else"), null);
  assert.ok(!NOT_FOR_CUSTOMERS.test(volumeSourceLine("google_ads_search_volume:UK:2026-12-21")!), "no vendor name reaches the customer");
});

test("labels: the recommendation is worded as asked, and the linking plan names the path both ways", () => {
  const w = sectorWording("b2b");
  assert.equal(w.heading, "Sectors your work proves but your site doesn't say");
  assert.equal(w.label.say_clearly, "Say it more clearly");
  const page = linkingPlan(row(), "b2b");
  assert.match(page, /^Link the 3 case studies for hospices to the new "volunteer management for hospices" page, that page on to your Volunteer management page, and your Volunteer management page back to it\.$/);
  const existing = linkingPlan(row({ recommendation: "link_existing", claimed: true }), "b2b");
  assert.match(existing, /Link the 3 case studies for hospices to your hospices page, check that page links on to your Volunteer management page, and that your Volunteer management page links back/);
  const clearly = linkingPlan(row({ recommendation: "say_clearly" }), "b2b");
  assert.match(clearly, /Name hospices in your Volunteer management page text and in the titles of the 3 case studies for hospices/);
  assert.match(w.swap, /genuinely about that sector[^.]*not the service page with the sector name swapped in/);
  assert.match(sectorWording("b2c").swap, /genuinely about that customer type or use/);
});

test("B2C: use-case and customer-type wording, stories not case studies", () => {
  const w = sectorWording("b2c");
  assert.match(w.heading, /Customers and uses/);
  assert.equal(w.noun, "use-case page");
  assert.match(linkingPlan(row({ sector: "first-time buyers", proof_item_ids: ["1"] }), "b2c"), /Link the 1 story for first-time buyers to the new/);
  assert.equal(sectorSummary([row()], "b2c"), "1 use-case page your reviews and stories could support");
});

test("the Your plan line counts the pages the rule suggests", () => {
  assert.equal(sectorSummary([row(), row({ id: "2" }), row({ id: "3", recommendation: "say_clearly" })], "b2b"), "2 sector pages your case studies could support");
  assert.equal(sectorSummary([row()], "b2b"), "1 sector page your case studies could support");
  assert.equal(sectorSummary([row({ recommendation: "link_existing" })], "b2b"), "1 sector your case studies prove that your site could say more clearly");
  assert.equal(sectorSummary([], "b2b"), null);
  assert.equal(sectorSummary([row({ recommendation: "say_clearly", override: { recommendation: "new_page" } })], "b2b"), "1 sector page your case studies could support", "the agency's correction counts");
});

test("an agency correction is the final recommendation and the audit's own value stays", () => {
  const r = row({ recommendation: "say_clearly", override: { recommendation: "new_page" } });
  assert.equal(finalRecommendation(r), "new_page");
  assert.equal(r.recommendation, "say_clearly");
  assert.equal(finalRecommendation(row({ override: { recommendation: "bogus" } })), "new_page", "an unknown override is ignored");
});

test("the list: new pages first, then links, then say-it-clearly; the biggest search first inside each", () => {
  const rows = [row({ id: "a", sector: "a", recommendation: "say_clearly", volume: null }), row({ id: "b", sector: "b", recommendation: "link_existing", volume: 5 }), row({ id: "c", sector: "c", volume: 10 }), row({ id: "d", sector: "d", volume: 400 })];
  assert.deepEqual(sortSectors(rows).map((r) => r.sector), ["d", "c", "b", "a"]);
});

test("accepting a suggestion makes a planned action for next month; the title fits an action", () => {
  assert.equal(nextMonthStart("2026-12-21"), "2027-01-01");
  assert.equal(nextMonthStart("2026-03-31"), "2026-04-01");
  const a = sectorAction(row(), "b2b");
  assert.equal(a.title, 'Write a "volunteer management for hospices" page');
  assert.ok(a.title.length >= 3 && a.title.length <= 200 && a.detail.length <= 1000);
  assert.match(a.detail, /Link the 3 case studies for hospices/);
  assert.match(a.detail, /genuinely about that sector/, "a new page carries the not-a-word-swap note");
  assert.doesNotMatch(sectorAction(row({ recommendation: "say_clearly" }), "b2b").detail, /word-swap|swapped/);
  assert.equal(sectorAccepted(row()), false);
  assert.equal(sectorAccepted(row({ override: { action_id: "x" } })), true);
});

test("audits are appended: only the newest run's rows show", () => {
  const rows = [row({ id: "old1", run_at: "2026-12-20T10:00:00Z" }), row({ id: "old2", run_at: "2026-12-20T10:00:00Z" }), row({ id: "new1", run_at: "2026-12-21T10:00:00Z" })];
  assert.deepEqual(latestSectorRun(rows).map((r) => r.id), ["new1"]);
  assert.deepEqual(latestSectorRun([row({ id: "x", audit_id: "a1" }), row({ id: "y", audit_id: "a2", run_at: "2026-01-01T00:00:00Z" })]).map((r) => r.id), ["x", "y"], "each audit keeps its own newest run");
});

test("client-safe: the sector internal note is removed for everyone but staff", () => {
  const raw = { audit: { id: "a", run_at: "", source: "auto" as const, pages_read: 1 }, items: [], gaps: [], actions: [], sectors: [row({ internal_note: "secret sector note" })] };
  assert.ok(!JSON.stringify(shapeProof(raw, false)).includes("secret sector note"));
  assert.ok(JSON.stringify(shapeProof(raw, true)).includes("secret sector note"));
  assert.deepEqual(shapeProof({ ...raw, sectors: undefined }, false).sectors, [], "a view built without sectors has none");
});

// ---- source censuses ----
test("census: the fifth block is on the proof page under the proof section, and the plan card carries the one-line summary", () => {
  assert.match(read("src/components/dash/ProofSection.tsx"), /<SectorsBlock view=\{view\} a=\{a\} slug=\{slug\} base=\{base\} staff=\{staff\} tierCited=\{tierCited\} \/>/);
  const block = read("src/components/dash/SectorsBlock.tsx");
  assert.match(block, /sectorWording\(a\)/);
  assert.match(block, /Building these pages is part of the <TierName tier="cited" \/> plan/);
  const card = read("src/components/dash/OnSiteCard.tsx");
  assert.match(card, /sectorSummary\(view\.sectors, a\)/);
  assert.match(read("src/components/dash/ProofSection.tsx"), /Part of your <TierName tier="cited" \/> plan · \{onSiteCopy\(by\)\.badge\}/, "the badge stays; its last words are per client since 22 Dec 2026 (config/onsite.ts)");
});

test("copy reads right at one: 'proves', and no plural sector beside a singular count", () => {
  const block = read("src/components/dash/SectorsBlock.tsx");
  assert.match(block, /n === 1 \? "proves" : "prove"/);
  assert.match(linkingPlan(row({ sector: "academies", proof_item_ids: ["1"] }), "b2b"), /the 1 case study for academies/);
});

test("census: the agency controls sit behind staff, and the customer view never gets them", () => {
  const block = read("src/components/dash/SectorsBlock.tsx");
  for (const m of block.matchAll(/<SectorEdit\b/g)) assert.match(block.slice(Math.max(0, m.index! - 20), m.index!), /staff \? $/);
  for (const m of block.matchAll(/internal_note/g)) {
    const line = block.slice(block.lastIndexOf("\n", m.index!) + 1, block.indexOf("\n", m.index!));
    assert.match(line, /staff && /);
  }
  const edit = code("src/lib/proof/edit.ts");
  assert.match(edit, /case "sector_accept"/);
  assert.match(edit, /status: "planned"/);
  assert.doesNotMatch(edit, /from\("proof_sectors"\)\s*\.delete|\.delete\(/, "nothing is deleted");
  assert.match(read("src/app/api/dash/proof/route.ts"), /viewAs\(token, slug\)/);
});

test("census: the migration is additive, RLS is on, and the audit script only appends", () => {
  const m = read("supabase/migrations/20261220020000_proof_sectors.sql");
  assert.doesNotMatch(m.replace(/^--.*$/gm, ""), /\b(drop|truncate|delete from|alter column|update )\b/i);
  assert.equal([...m.matchAll(/enable row level security/g)].length, 1);
  for (const col of ["audit_id", "client_domain_id", "sector", "proof_item_ids", "claimed", "claimed_url", "search_term", "volume", "volume_source", "recommendation", "override", "internal_note"]) assert.match(m, new RegExp(`\\b${col}\\b`));
  const script = code("supabase/scripts/proof-sectors.mts");
  assert.match(script, /insert into proof_sectors/);
  assert.doesNotMatch(script, /\bupdate proof_|\bdelete from\b|\btruncate\b|\.delete\(/i);
  assert.match(script, /keywordVolumeRequest/, "volumes come from the app's own keyword volume source");
});

test("census: no vendor names and no em-dashes in the new copy", () => {
  for (const f of ["src/components/dash/SectorsBlock.tsx", "src/lib/proof/rules.ts"]) {
    const src = code(f).replace(/export const NOT_FOR_CUSTOMERS.*\n/, "");
    assert.ok(!NOT_FOR_CUSTOMERS.test(src), `${f} names a vendor or a cost`);
    assert.ok(!src.includes("\u2014"), `${f} has an em-dash`);
  }
});
