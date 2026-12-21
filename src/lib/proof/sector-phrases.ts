/**
 * The phrasing ladder for the sector check (Danny, 21 Dec 2026). The fifth experience check asks "is there real search
 * demand for a page about <service> for <sector>?". The first version let the model write 6-8 long phrases such as
 * "director disqualification solicitors for events companies", and the keyword source returned no volume for nearly all
 * of them, so no sector ever qualified. People search short: "ppc for saas", "saas ppc agency", "saas marketing agency".
 *
 * So for each sector we build candidate phrasings from short to long out of three small word lists the model supplies
 * (sector names, service terms, business nouns) and take the FIRST one with real volume (above zero). Pure functions, no
 * network: the audit script reads the volumes and `pickFromLadder` decides, so what was tried and why one was chosen can
 * be stored and tested. The rule that decides a page (2+ proof and volume > 0) is unchanged, in rules.ts.
 */

/** A phrase this long is not how anyone searches; the ladder stops generating before it. */
export const LADDER_MAX_WORDS = 6;
/** Per sector: enough rungs to reach a long variant, few enough that 16 sectors (480) stay under one keyword task (1000). */
export const LADDER_MAX_RUNGS = 30;

export type LadderInput = {
  /** The sector as a buyer says it, shortest first: ["saas", "saas companies"]. The canonical name is added last. */
  sectors: string[];
  /** The service as a buyer says it, shortest first: ["ppc", "ppc agency", "ppc management"]. */
  services: string[];
  /** What the business is called in a search, shortest first: ["agency", "marketing agency"]. */
  nouns: string[];
};

export type Template = "sector service" | "service for sector" | "sector noun" | "noun for sector";
export type Rung = { phrase: string; template: Template; words: number };

/** Ties on word count go in this order: the two forms Danny named first, then the noun forms. */
const TEMPLATE_RANK: Record<Template, number> = { "sector service": 0, "service for sector": 1, "sector noun": 2, "noun for sector": 3 };

const clean = (s: string): string => s.toLowerCase().replace(/[^a-z0-9£&' -]+/g, " ").replace(/\s+/g, " ").trim();
export const wordCount = (s: string): number => (s.trim() ? s.trim().split(/\s+/).length : 0);

/** Lower-case, de-duplicated, in order, empties and over-long entries dropped, ordered shortest first (stable). */
export function tidyTerms(xs: readonly string[] | null | undefined, maxWords = 4): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of xs ?? []) {
    if (typeof x !== "string") continue;
    const c = clean(x);
    if (c.length < 2 || wordCount(c) > maxWords || seen.has(c)) continue;
    seen.add(c);
    out.push(c);
  }
  return out.map((t, i) => ({ t, i })).sort((a, b) => wordCount(a.t) - wordCount(b.t) || a.i - b.i).map((x) => x.t);
}

/**
 * The sector as a modifier in front of a word ("hospice volunteer software", "food bank rota"): the last word singular.
 * Only a plain plural is changed (ies -> y, trailing s); "ss", "us", "is" and "as" endings (saas, campus, business) are left alone.
 */
export function modifierForm(s: string): string {
  const w = s.split(" ");
  const last = w[w.length - 1] ?? "";
  if (last.length > 3 && last.endsWith("ies")) w[w.length - 1] = `${last.slice(0, -3)}y`;
  else if (last.length > 3 && last.endsWith("s") && !/(ss|us|is|as)$/.test(last)) w[w.length - 1] = last.slice(0, -1);
  return w.join(" ");
}

/** A phrase that says the same word twice in a row, or lets one word list swallow another, reads as a mistake. */
const sensible = (p: string): boolean => {
  const w = p.split(" ");
  return w.every((x, i) => x !== w[i - 1]);
};

/**
 * All candidate phrasings, shortest first. Four shapes, each over every sector, service and noun form:
 *   "<sector> <service>"      saas ppc agency   (the sector as a modifier, so singular: "hospice volunteer software")
 *   "<service> for <sector>"  ppc for saas
 *   "<sector> <noun>"         saas marketing agency
 *   "<noun> for <sector>"     agency for saas
 * Ordered by word count, then shape, then the order the lists were given in (short forms first), so 2-3 word phrases come
 * first and longer variants follow. A phrase appears once. At most LADDER_MAX_RUNGS are returned.
 */
export function phraseLadder(input: LadderInput): Rung[] {
  const sectors = tidyTerms(input.sectors, 4);
  const services = tidyTerms(input.services, 4);
  const nouns = tidyTerms(input.nouns, 3);
  const all: (Rung & { order: number })[] = [];
  let order = 0;
  const add = (phrase: string, template: Template) => {
    const p = clean(phrase);
    const words = wordCount(p);
    if (words < 2 || words > LADDER_MAX_WORDS || !sensible(p)) return;
    all.push({ phrase: p, template, words, order: order++ });
  };
  for (const s of sectors) {
    for (const v of services) {
      // A service term that already contains the sector's words ("saas ppc") would only repeat it.
      if (v.includes(s) || s.includes(v)) continue;
      add(`${modifierForm(s)} ${v}`, "sector service");
      add(`${v} for ${s}`, "service for sector");
    }
    for (const n of nouns) {
      if (n.includes(s) || s.includes(n)) continue;
      add(`${modifierForm(s)} ${n}`, "sector noun");
      add(`${n} for ${s}`, "noun for sector");
    }
  }
  const seen = new Set<string>();
  return all
    .sort((a, b) => a.words - b.words || TEMPLATE_RANK[a.template] - TEMPLATE_RANK[b.template] || a.order - b.order)
    .filter((r) => (seen.has(r.phrase) ? false : (seen.add(r.phrase), true)))
    .slice(0, LADDER_MAX_RUNGS)
    .map(({ phrase, template, words }) => ({ phrase, template, words }));
}

export type Tried = { phrase: string; template: Template; words: number; volume: number | null };
export type Picked = {
  /** The first rung with volume above zero, or null when none had any. */
  chosen: Tried | null;
  /** Every rung tried, in order, up to and including the chosen one (all of them when none qualified). */
  tried: Tried[];
};

/**
 * Walk the ladder in order and take the first phrase with real volume. "Real" is above zero: null is "not measured" and
 * zero is a measured zero, and neither is demand. `volumes` is keyed by the lower-case, single-spaced phrase.
 */
export function pickFromLadder(ladder: readonly Rung[], volumes: ReadonlyMap<string, number | null>): Picked {
  const tried: Tried[] = [];
  for (const r of ladder) {
    const v = volumes.get(r.phrase);
    const t: Tried = { ...r, volume: typeof v === "number" ? v : null };
    tried.push(t);
    if (typeof t.volume === "number" && t.volume > 0) return { chosen: t, tried };
  }
  return { chosen: null, tried };
}

/**
 * What the row stores as its search term and volume. A chosen phrase gives both. With none, the shortest phrase tried is
 * kept with what the source said about it (null = no data, 0 = measured zero), so the row still shows what was looked for;
 * the rule in rules.ts reads the volume, so it cannot become a page.
 */
export function storedChoice(p: Picked): { term: string | null; volume: number | null } {
  const t = p.chosen ?? p.tried[0] ?? null;
  return { term: t?.phrase ?? null, volume: t?.volume ?? null };
}
