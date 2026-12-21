import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { type Judge, type MeaningContext, checkMeaning, contentWords, matchedWords, meaningQuestion, pickMeaningful, storedMeaningful } from "./sector-meaning.ts";
import { phraseLadder } from "./sector-phrases.ts";
import { type SectorRow, sectorRecommendation, shapeProof } from "./rules.ts";

/**
 * The meaning check (Danny, 21 Dec 2026): a phrase with volume is accepted only if it holds a word for the client's real
 * service AND a word for the sector AND the model says yes. The model is passed in, so these tests need no network.
 */
const ROOT = join(fileURLToPath(import.meta.url), "..", "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const never: Judge = async () => { throw new Error("the model must not be asked when the words already fail"); };
const yes: Judge = async () => ({ yes: true });
const no: Judge = async (_q, _c) => ({ yes: false, why: "that is a different trade" });

const mor = (sector: string, sectorTerms: string[], extra: string[] = []): MeaningContext => ({
  business: "MOR Talent Boutique (mortalentboutique.com)", service: "House manager recruitment", sector,
  serviceWords: contentWords(["House manager recruitment", "Estate manager recruitment", "Staffing", "recruitment", "recruitment agency", "house manager", "butler", "agency"]),
  sectorWords: contentWords([sector, ...sectorTerms, ...extra]),
});
const propelo: MeaningContext = {
  business: "Propelo (propelo.co.uk)", service: "Education recruitment", sector: "multi academy trusts",
  serviceWords: contentWords(["Education recruitment", "recruitment", "recruitment agency", "staffing", "agency"]),
  sectorWords: contentWords(["multi academy trusts", "mat", "multi academy trust", "academy"]),
};

test("generic words never count as a service or a sector word", () => {
  assert.deepEqual(contentWords(["agency", "software", "the company"]), []);
  assert.deepEqual(contentWords(["recruitment agency"]), ["recruitment"]);
  assert.deepEqual(matchedWords("estate agency", contentWords(["recruitment agency", "house manager"])), [], "agency is not a service word");
});

test("estate agency is rejected for MOR's private estates, by the words, before the model is asked", async () => {
  const v = await checkMeaning("estate agency", mor("private estates", ["estates", "private estates"]), never);
  assert.equal(v.ok, false);
  if (!v.ok) assert.match(v.reason, /no word for the service/);
  // and it is rejected even if a model would have said yes to it
  assert.equal((await checkMeaning("estate agency", mor("private estates", ["estates"]), yes)).ok, false);
});

test("royal butler style phrases and volunteering agency are stopped where the words or the model say they mean something else", async () => {
  const noWords = await checkMeaning("volunteering agency", { business: "Nomada (nomadadigital.co.uk)", service: "SEO", sector: "volunteering apps", serviceWords: contentWords(["SEO", "PPC", "marketing"]), sectorWords: contentWords(["volunteering apps", "volunteering"]) }, never);
  assert.equal(noWords.ok, false, "no seo, ppc or marketing word");
  const judged = await checkMeaning("royal butler", mor("royal families", ["royal", "royal families"]), no);
  assert.equal(judged.ok, false);
  if (!judged.ok) assert.match(judged.reason, /^judged no: someone buying House manager recruitment for royal families would not search it \(that is a different trade\)/);
});

test("mat recruitment is accepted for Propelo and family office recruitment for MOR", async () => {
  const asked: string[] = [];
  const j: Judge = async (q) => { asked.push(q); return { yes: true }; };
  assert.deepEqual(await checkMeaning("mat recruitment", propelo, j), { ok: true });
  assert.deepEqual(await checkMeaning("family office recruitment", mor("family offices", ["family office", "family offices"]), j), { ok: true });
  assert.equal(asked[0], "Would someone looking to buy Education recruitment for multi academy trusts search 'mat recruitment'? Answer yes or no.");
  assert.equal(asked[1], meaningQuestion("House manager recruitment", "family offices", "family office recruitment"));
});

test("a phrase with no word for the sector is rejected with its reason, and a model that fails is never a pass", async () => {
  const v = await checkMeaning("recruitment agency", propelo, never);
  assert.equal(v.ok, false);
  if (!v.ok) assert.match(v.reason, /no word for the sector/);
  const broken = await checkMeaning("mat recruitment", propelo, async () => { throw new Error("overloaded"); });
  assert.equal(broken.ok, false);
  if (!broken.ok) assert.match(broken.reason, /could not run/);
});

test("the walk moves down the ladder past a rejected phrase, stores why, and keeps the first that passes", async () => {
  const ladder = phraseLadder({ sectors: ["estates"], services: ["house manager"], nouns: ["agency"] });
  const ctx = mor("private estates", ["estates"]);
  const vols = new Map<string, number | null>([["estate agency", 60500], ["estate house manager", 20], ["house manager for estates", 10]]);
  const p = await pickMeaningful(ladder, vols, ctx, yes);
  assert.equal(p.rejected[0]?.phrase, "estate agency");
  assert.equal(p.rejected[0]?.volume, 60500);
  assert.match(p.rejected[0]!.reason, /no word for the service/);
  assert.equal(p.chosen?.phrase, "estate house manager", "the next phrase with volume that means it");
  assert.deepEqual(storedMeaningful(p), { term: "estate house manager", volume: 20 });
});

test("nothing passing means no phrase and no volume stored, and the rule says say clearly", async () => {
  const ladder = phraseLadder({ sectors: ["estates"], services: ["recruitment"], nouns: ["agency"] });
  const p = await pickMeaningful(ladder, new Map([["estate agency", 60500]]), mor("private estates", ["estates"]), never);
  assert.equal(p.chosen, null);
  assert.equal(p.rejected.length, 1);
  assert.equal(p.tried.length, ladder.length, "every rung was tried");
  const s = storedMeaningful(p);
  assert.deepEqual(s, { term: null, volume: null });
  assert.equal(sectorRecommendation({ proofCount: 1, claimed: false, volume: s.volume }), "say_clearly");
  assert.equal(sectorRecommendation({ proofCount: 3, claimed: true, volume: s.volume }), "link_existing");
});

test("rungs with no volume cost no model call", async () => {
  let calls = 0;
  const j: Judge = async () => { calls++; return { yes: true }; };
  const ladder = phraseLadder({ sectors: ["academy trusts"], services: ["recruitment"], nouns: [] });
  await pickMeaningful(ladder, new Map([[ladder[0]!.phrase, 0], [ladder[1]!.phrase, null]]), propelo, j);
  assert.equal(calls, 0);
});

const sectorRow = (o: Partial<SectorRow> = {}): SectorRow => ({ id: "s", audit_id: "a", run_at: "2026-12-21T09:00:00Z", sector: "private estates", proof_item_ids: ["1"], claimed: false, claimed_url: null, search_term: null, volume: null, volume_source: null, recommendation: "say_clearly", override: {}, detail: { rejected_phrases: [{ phrase: "estate agency", volume: 60500, reason: "no word for the service" }] }, ...o });

test("client-safe: the customer's copy of a row never carries the rejected phrases; the agency's does", () => {
  const raw = { audit: null, items: [], gaps: [], actions: [], sectors: [sectorRow()] };
  assert.equal(shapeProof(raw, false).sectors[0]!.detail.rejected_phrases, undefined);
  assert.equal(shapeProof(raw, true).sectors[0]!.detail.rejected_phrases?.length, 1);
});

test("client view: a sector shows a phrase and volume only when one passed; a none-found row shows the recommendation alone", () => {
  const block = read("src/components/dash/SectorsBlock.tsx");
  assert.match(block, /r\.search_term && typeof r\.volume === "number" && r\.volume > 0 \?/);
  assert.doesNotMatch(block, /rejected_phrases/, "the rejection reasons are never rendered");
});

test("census: the audit script applies the meaning check, stores the rejections, and still only appends", () => {
  const raw = read("supabase/scripts/proof-sectors.mts");
  const script = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(script, /pickMeaningful\(/);
  assert.match(script, /storedMeaningful\(/);
  assert.match(script, /rejected_phrases/);
  assert.doesNotMatch(script, /pickFromLadder\(|storedChoice\(/, "the unchecked pick is not used by the script");
  assert.doesNotMatch(script, /\bupdate proof_|\bdelete from\b|\btruncate\b|\.delete\(/i);
});
