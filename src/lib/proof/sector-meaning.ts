/**
 * The meaning check for the sector check (Danny, 21 Dec 2026, "Yes" to make the two fixes). The phrasing ladder takes the
 * first phrase with volume, even when the phrase means something else: "estate agency" (60,500 a month) for a household
 * staffing agency's private estates is property agents; "royal butler" is a profession, not a hire; "volunteering agency"
 * for an SEO agency's volunteering-app work is not SEO. Volume proves people search it, not that they mean this.
 *
 * Before a phrase is accepted it has to pass two checks, in this order, and a phrase that fails either is REJECTED with a
 * stored reason and the walk moves down the ladder:
 *   1. words: the phrase contains a word for the client's actual service (taken from the client's own service pages) AND a
 *      word for the sector. Generic words ("agency", "software", "company") never count as either, because they are what
 *      lets "estate agency" through.
 *   2. a one-shot yes/no from the model: "Would someone looking to buy <service> for <sector> search '<phrase>'?"
 * Pure functions: the model call is passed in (`judge`), so the logic and its tests need no network and what was rejected
 * and why can be stored. The rule that decides a page (2+ proof and volume > 0) is unchanged, in rules.ts.
 */
import type { Rung, Tried } from "./sector-phrases.ts";

/** Words that name no particular service or sector: they match too much to prove a phrase means this client's work. */
export const GENERIC_WORDS = new Set([
  "a", "an", "and", "at", "for", "in", "of", "on", "or", "the", "to", "with", "uk", "us",
  "agency", "agencies", "software", "service", "services", "company", "companies", "firm", "firms", "business", "businesses",
  "consultancy", "consultant", "consultants", "solution", "solutions", "platform", "platforms", "tool", "tools", "app", "apps",
  "management", "manager", "managers", "specialist", "specialists", "expert", "experts", "provider", "providers", "online",
  "best", "top", "near", "me", "group", "groups", "brand", "brands", "organisation", "organisations", "organization", "organizations",
  "people", "member", "members", "client", "clients", "customer", "customers", "team", "teams", "work",
]);

/** A word reduced for comparison: lower case, plural dropped (ies -> y, trailing s). */
export function stemWord(w: string): string {
  const x = w.toLowerCase().replace(/[^a-z0-9£&]/g, "");
  if (x.length > 4 && x.endsWith("ies")) return `${x.slice(0, -3)}y`;
  if (x.length > 3 && x.endsWith("s") && !/(ss|us|is|as)$/.test(x)) return x.slice(0, -1);
  return x;
}

/** The meaningful words of a term list: lower case, stemmed, generic words and one-letter words dropped. */
export function contentWords(terms: readonly (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const t of terms) {
    for (const raw of (t ?? "").toLowerCase().split(/[^a-z0-9£&]+/)) {
      if (!raw || GENERIC_WORDS.has(raw)) continue;
      const w = stemWord(raw);
      if (w.length >= 2 && !GENERIC_WORDS.has(w)) out.add(w);
    }
  }
  return [...out];
}

/** The same word: equal once stemmed, or two longer words that share their first five letters (recruit/recruitment/recruiting). */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  return a.length >= 6 && b.length >= 6 && a.slice(0, 5) === b.slice(0, 5);
}

/** The words of the phrase that match one of `words`. */
export function matchedWords(phrase: string, words: readonly string[]): string[] {
  const own = contentWords([phrase]);
  return words.filter((w) => own.some((p) => sameWord(p, w)));
}

export type MeaningContext = {
  /** The client's business, for the model's question. */
  business: string;
  /** The service the sector's proof is about, as the client's own site names it ("House manager recruitment"). */
  service: string;
  /** The sector, as a buyer would name it ("private estates"). */
  sector: string;
  /** Words for the client's actual service: from its own service pages (labels) and the terms chosen for this sector. */
  serviceWords: readonly string[];
  /** Words for the sector: its name, short names and aliases. */
  sectorWords: readonly string[];
};

export type Verdict = { ok: true } | { ok: false; reason: string };
/** The one-shot model call: true for yes. It may throw; a phrase the model could not judge is not accepted. */
export type Judge = (question: string, ctx: MeaningContext) => Promise<{ yes: boolean; why?: string }>;

export const meaningQuestion = (service: string, sector: string, phrase: string): string =>
  `Would someone looking to buy ${service} for ${sector} search '${phrase}'? Answer yes or no.`;

export const REASON = {
  noService: (words: readonly string[]) => `no word for the service in the phrase (needs one of: ${words.slice(0, 8).join(", ") || "none known"})`,
  noSector: (words: readonly string[]) => `no word for the sector in the phrase (needs one of: ${words.slice(0, 8).join(", ") || "none known"})`,
  judgedNo: (service: string, sector: string, why?: string) => `judged no: someone buying ${service} for ${sector} would not search it${why ? ` (${why.replace(/\s+/g, " ").trim().slice(0, 200)})` : ""}`,
  judgeFailed: (msg: string) => `meaning check could not run (${msg.slice(0, 120)}), so the phrase was not accepted`,
} as const;

/** Check one phrase: the two word tests first (free), then the model. A phrase the model cannot judge is rejected, never waved through. */
export async function checkMeaning(phrase: string, ctx: MeaningContext, judge: Judge): Promise<Verdict> {
  // A word that names the sector cannot also stand as the service ("estate" in "estate manager recruitment" must not let
  // "estate agency" pass for private estates): the service word has to be a different word from every sector word.
  const serviceWords = ctx.serviceWords.filter((w) => !ctx.sectorWords.some((s) => sameWord(w, s)));
  if (!matchedWords(phrase, serviceWords).length) return { ok: false, reason: REASON.noService(serviceWords) };
  if (!matchedWords(phrase, ctx.sectorWords).length) return { ok: false, reason: REASON.noSector(ctx.sectorWords) };
  try {
    const r = await judge(meaningQuestion(ctx.service, ctx.sector, phrase), ctx);
    return r.yes ? { ok: true } : { ok: false, reason: REASON.judgedNo(ctx.service, ctx.sector, r.why) };
  } catch (e) {
    return { ok: false, reason: REASON.judgeFailed((e as Error).message) };
  }
}

export type Rejected = { phrase: string; volume: number; reason: string };
export type MeaningPicked = {
  /** The first rung with volume above zero that also passed the meaning check, or null. */
  chosen: Tried | null;
  /** Every rung tried up to and including the chosen one (all of them when none qualified). */
  tried: Tried[];
  /** Phrases that had volume but failed the meaning check, with the reason, in the order met. */
  rejected: Rejected[];
};

/**
 * Walk the ladder in order. A rung with no volume is tried and passed over without a model call; a rung with volume above
 * zero must pass the meaning check to be chosen, and is recorded with its reason when it does not.
 */
export async function pickMeaningful(ladder: readonly Rung[], volumes: ReadonlyMap<string, number | null>, ctx: MeaningContext, judge: Judge): Promise<MeaningPicked> {
  const tried: Tried[] = [];
  const rejected: Rejected[] = [];
  for (const r of ladder) {
    const v = volumes.get(r.phrase);
    const t: Tried = { ...r, volume: typeof v === "number" ? v : null };
    tried.push(t);
    if (typeof t.volume !== "number" || t.volume <= 0) continue;
    const verdict = await checkMeaning(r.phrase, ctx, judge);
    if (verdict.ok) return { chosen: t, tried, rejected };
    rejected.push({ phrase: r.phrase, volume: t.volume, reason: verdict.reason });
  }
  return { chosen: null, tried, rejected };
}

/**
 * What the row stores as its search term and volume: the chosen phrase and its volume, or NOTHING. A sector with no phrase
 * that passed shows the customer only its recommendation, never a phrase or a figure that was not accepted.
 */
export function storedMeaningful(p: Pick<MeaningPicked, "chosen">): { term: string | null; volume: number | null } {
  return { term: p.chosen?.phrase ?? null, volume: p.chosen?.volume ?? null };
}
