import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { LADDER_MAX_RUNGS, LADDER_MAX_WORDS, modifierForm, phraseLadder, pickFromLadder, storedChoice, tidyTerms, wordCount } from "./sector-phrases.ts";
import { sectorRecommendation } from "./rules.ts";

/** The phrasing ladder (Danny, 21 Dec 2026): short phrases first, the first one with real volume wins. */
const ROOT = join(fileURLToPath(import.meta.url), "..", "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const saas = { sectors: ["saas", "saas companies"], services: ["ppc", "ppc agency", "ppc management"], nouns: ["marketing agency", "agency"] };

test("the ladder builds the shapes Danny named, short to long", () => {
  const phrases = phraseLadder(saas).map((r) => r.phrase);
  for (const p of ["saas ppc agency", "ppc for saas", "saas marketing agency"]) assert.ok(phrases.includes(p), `${p} is a rung`);
  const words = phraseLadder(saas).map((r) => r.words);
  assert.deepEqual(words, [...words].sort((a, b) => a - b), "never a longer phrase before a shorter one");
  assert.equal(phraseLadder(saas)[0]!.words, 2, "starts at two words");
  assert.equal(phraseLadder(saas)[0]!.phrase, "saas ppc", "ties go sector-service first");
});

test("ties on length go in the template order, then the order the lists came in", () => {
  const r = phraseLadder({ sectors: ["saas"], services: ["ppc"], nouns: ["agency"] });
  assert.deepEqual(r.map((x) => x.phrase), ["saas ppc", "saas agency", "ppc for saas", "agency for saas"]);
  assert.deepEqual(r.map((x) => x.template), ["sector service", "sector noun", "service for sector", "noun for sector"]);
});

test("the sector is singular as a modifier and as given after 'for'", () => {
  assert.equal(modifierForm("hospices"), "hospice");
  assert.equal(modifierForm("food banks"), "food bank");
  assert.equal(modifierForm("charities"), "charity");
  assert.equal(modifierForm("saas"), "saas", "saas is not a plural");
  assert.equal(modifierForm("business"), "business");
  assert.equal(modifierForm("campus"), "campus");
  const ps = phraseLadder({ sectors: ["hospices"], services: ["volunteer software"], nouns: [] }).map((r) => r.phrase);
  assert.deepEqual(ps, ["hospice volunteer software", "volunteer software for hospices"]);
});

test("a phrase appears once, is lower case and single-spaced, and never repeats a word", () => {
  const r = phraseLadder({ sectors: ["SaaS", "saas "], services: ["PPC", "ppc", "paid  ppc"], nouns: ["agency", "ppc agency"] });
  const ps = r.map((x) => x.phrase);
  assert.equal(new Set(ps).size, ps.length);
  for (const p of ps) { assert.equal(p, p.toLowerCase()); assert.ok(!/\s\s/.test(p)); const w = p.split(" "); w.forEach((x, i) => assert.notEqual(x, w[i - 1])); }
});

test("a service or noun that already holds the sector is not stacked on it", () => {
  const ps = phraseLadder({ sectors: ["hospices"], services: ["hospices volunteering", "volunteer management"], nouns: [] }).map((r) => r.phrase);
  assert.ok(!ps.some((p) => p.includes("hospices hospices")), "no doubled sector");
  assert.ok(!ps.some((p) => p.includes("hospices volunteering")), "a service term that contains the sector is skipped");
  assert.ok(ps.includes("volunteer management for hospices"));
});

test("the ladder is bounded: no phrase over the word cap, no more than the rung cap", () => {
  const big = phraseLadder({ sectors: ["a1", "b2 b2x", "c3 c3x c3y", "d4 d4x"], services: ["s1", "s2 t2", "s3 t3 u3", "s4 t4 u4 v4"], nouns: ["n1", "n2 m2", "n3 m3 l3"] });
  assert.ok(big.length <= LADDER_MAX_RUNGS);
  for (const r of big) { assert.ok(r.words <= LADDER_MAX_WORDS); assert.equal(r.words, wordCount(r.phrase)); }
  assert.ok(big.every((r) => r.words >= 2), "a single word is never a rung");
});

test("with nothing to build from there is no ladder, and the term lists are tidied", () => {
  assert.deepEqual(phraseLadder({ sectors: [], services: ["ppc"], nouns: ["agency"] }), []);
  assert.deepEqual(phraseLadder({ sectors: ["saas"], services: [], nouns: [] }), []);
  assert.deepEqual(tidyTerms(["  PPC ", "ppc", "", "a", "one two three four five", "paid media"]), ["ppc", "paid media"]);
  assert.deepEqual(tidyTerms(null), []);
});

test("the first rung with volume above zero wins, even when a longer one has more", () => {
  const ladder = phraseLadder(saas);
  const vols = new Map<string, number | null>([[ladder[0]!.phrase, null], [ladder[1]!.phrase, 0], [ladder[2]!.phrase, 30], [ladder[3]!.phrase, 5000]]);
  const p = pickFromLadder(ladder, vols);
  assert.equal(p.chosen?.phrase, ladder[2]!.phrase);
  assert.equal(p.chosen?.volume, 30);
  assert.deepEqual(p.tried.map((t) => t.phrase), ladder.slice(0, 3).map((r) => r.phrase), "tried stops at the chosen rung");
  assert.deepEqual(p.tried.map((t) => t.volume), [null, 0, 30]);
});

test("a measured zero and a missing number are both 'no demand', and neither is chosen", () => {
  const ladder = phraseLadder(saas);
  const zeros = new Map<string, number | null>(ladder.map((r, i) => [r.phrase, i % 2 ? 0 : null]));
  const p = pickFromLadder(ladder, zeros);
  assert.equal(p.chosen, null);
  assert.equal(p.tried.length, ladder.length, "every rung was tried");
});

test("when nothing has volume the shortest phrase is kept with what the source said, and the rule says no page", () => {
  const ladder = phraseLadder(saas);
  const none = pickFromLadder(ladder, new Map());
  const s = storedChoice(none);
  assert.equal(s.term, ladder[0]!.phrase);
  assert.equal(s.volume, null, "no data stays null, never zero");
  assert.equal(sectorRecommendation({ proofCount: 5, claimed: false, volume: s.volume }), "say_clearly");
  const zero = storedChoice(pickFromLadder(ladder, new Map([[ladder[0]!.phrase, 0]])));
  assert.equal(zero.volume, 0, "a measured zero stays zero");
  assert.deepEqual(storedChoice({ chosen: null, tried: [] }), { term: null, volume: null });
});

test("the rule is unchanged: 2+ case studies and a chosen phrase with volume make a page; one case study does not", () => {
  const ladder = phraseLadder(saas);
  const p = pickFromLadder(ladder, new Map([[ladder[1]!.phrase, 40]]));
  const s = storedChoice(p);
  assert.equal(sectorRecommendation({ proofCount: 2, claimed: false, volume: s.volume }), "new_page");
  assert.equal(sectorRecommendation({ proofCount: 1, claimed: false, volume: s.volume }), "say_clearly");
  assert.equal(sectorRecommendation({ proofCount: 3, claimed: true, volume: s.volume }), "link_existing");
});

test("a long-tail phrase like the one that broke the first run is not what the ladder reaches for first", () => {
  const ladder = phraseLadder({ sectors: ["events companies"], services: ["director disqualification"], nouns: ["solicitors"] });
  assert.ok(ladder[0]!.words <= 3);
  assert.ok(ladder.every((r) => r.words <= LADDER_MAX_WORDS));
});

test("census: the audit script uses the ladder, stores what it tried, and still only appends", () => {
  const raw = read("supabase/scripts/proof-sectors.mts");
  const script = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(script, /phraseLadder\(/);
  assert.match(script, /pickMeaningful\(/, "the pick is the checked one (sector-meaning.ts), which walks this ladder");
  assert.match(script, /phrase_ladder/, "the phrases tried are stored in detail");
  assert.match(script, /chosen_phrase/, "the chosen phrase is stored in detail");
  assert.doesNotMatch(script, /\bupdate proof_|\bdelete from\b|\btruncate\b|\.delete\(/i);
  assert.match(script, /keywordVolumeRequest/);
  assert.match(read("src/lib/proof/sector-phrases.ts"), /LADDER_MAX_RUNGS = 30/);
});
