/**
 * "How well do you articulate your experience?" (Danny, 20 Dec 2026): the proof gap view's rules, pure so `node --test`
 * loads them. The four checks, the agency's override on each, the score line, the strengths-first framing, the
 * B2B / B2C wording and the client-safe shaping all live here, once, so the customer page, the Overview card and the
 * agency view-as cannot drift apart.
 */

import { type CheckState, type OnSite, ONSITE_DEFAULT, type OnSiteRow, type Theme, shapeAction, shapeOnSite } from "./content.ts";

export const CHECKS = ["problem_first", "has_numbers", "named_quote", "linked_from_service"] as const;
export type Check = (typeof CHECKS)[number];
export type Kind = "case_study" | "testimonial" | "review";
export type ActionStatus = "planned" | "in_progress" | "with_you" | "done";

export type ItemRow = {
  id: string;
  audit_id: string;
  kind: Kind;
  title: string | null;
  quote: string | null;
  person: string | null;
  role: string | null;
  organisation: string | null;
  url: string | null;
  own_page: boolean;
  problem_first: boolean;
  has_numbers: boolean;
  named_quote: boolean;
  linked_from_service: boolean;
  linked_from: string[];
  services: string[];
  evidence: Record<string, unknown>;
  override: Record<string, unknown>;
  internal_note?: string | null;
};
export type GapRow = { id: string; label: string; kind: "service" | "sector"; proof_count: number; sold_on_url: string | null };
export type ActionRow = {
  id: string;
  month: string;
  title: string;
  detail: string | null;
  status: ActionStatus;
  needs_client: boolean;
  brief_id: string | null;
  internal_note?: string | null;
  theme?: Theme | null;
  position?: number;
  prompt?: string | null;
  /** When the customer's site was last read for this suggestion. */
  checked_at?: string | null;
  // staff only (content.ts shapeAction)
  held?: boolean;
  hold_reason?: string | null;
  check_state?: CheckState | null;
  status_set_by?: string | null;
};
export type AuditRow = { id: string; run_at: string; source: "auto" | "manual"; pages_read: number };

/** Null business_type counts as B2B (Danny, 20 Dec 2026). */
export type Audience = "b2b" | "b2c";
export const audienceOf = (businessType: string | null | undefined): Audience => (businessType === "b2c" ? "b2c" : "b2b");

export function wording(a: Audience) {
  return a === "b2c"
    ? {
        proof: "reviews and customer stories",
        proofOne: "review or customer story",
        checks: {
          problem_first: "Names the situation or use case",
          has_numbers: "Real numbers",
          named_quote: "Named quote",
          linked_from_service: "Linked from the relevant service page",
        } as Record<Check, string>,
        hint: {
          problem_first: "Says what was going on for the customer, in their words, before anything about you.",
          has_numbers: "A sourced figure: a time, a percentage, a price or a volume.",
          named_quote: "A person, with their role or town and, where it fits, who they are.",
          linked_from_service: "Linked from the text of the service page it belongs to, not just the menu or footer.",
        } as Record<Check, string>,
      }
    : {
        proof: "case studies",
        proofOne: "case study or testimonial",
        checks: {
          problem_first: "Leads with a specific problem",
          has_numbers: "Real numbers",
          named_quote: "Named quote",
          linked_from_service: "Linked from the relevant service page",
        } as Record<Check, string>,
        hint: {
          problem_first: "Opens with the buyer's situation, in their words, before the firm's own story.",
          has_numbers: "A sourced figure: a time, a percentage, a price or a volume.",
          named_quote: "A person, their role and their organisation.",
          linked_from_service: "Linked from the body text of the matching service page, not just the menu or footer.",
        } as Record<Check, string>,
      };
}

export const STATUS_LABEL: Record<ActionStatus, string> = { planned: "Not started", in_progress: "In progress", with_you: "With you", done: "Done" };

/** A tick's final value: the agency's correction when there is one, else what the audit found. The auto value stays in the row. */
export function effective(item: Pick<ItemRow, Check | "override">, check: Check): boolean {
  const o = item.override?.[check];
  return typeof o === "boolean" ? o : item[check];
}
export const corrected = (item: Pick<ItemRow, "override">, check: Check): boolean => typeof item.override?.[check] === "boolean";
export const passesAll = (item: Pick<ItemRow, Check | "override">): boolean => CHECKS.every((c) => effective(item, c));
export const passCount = (item: Pick<ItemRow, Check | "override">): number => CHECKS.filter((c) => effective(item, c)).length;
export const ownPage = (item: Pick<ItemRow, "own_page" | "override">): boolean => (typeof item.override?.own_page === "boolean" ? (item.override.own_page as boolean) : item.own_page);

export type Level = "strong" | "some_gaps" | "big_gaps";
export const LEVEL_LABEL: Record<Level, string> = { strong: "Strong", some_gaps: "Some gaps", big_gaps: "Big gaps" };

export function score(items: Pick<ItemRow, Check | "override">[]): { pass: number; total: number; level: Level } {
  const total = items.length;
  const pass = items.filter(passesAll).length;
  const share = total ? pass / total : 0;
  return { pass, total, level: share >= 0.7 ? "strong" : share >= 0.3 ? "some_gaps" : "big_gaps" };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Always at least one genuine strength first, never an all-red page. Built only from counts the data supports, strongest
 * first. Returns an empty list only when there is truly nothing to say (no proof and no services found).
 */
export function strengths(items: Pick<ItemRow, Check | "override" | "kind" | "own_page">[], gaps: Pick<GapRow, "proof_count">[], a: Audience): string[] {
  const w = wording(a);
  const out: string[] = [];
  const named = items.filter((i) => effective(i, "named_quote"));
  if (named.length) out.push(`${plural(named.length, "named quote", "named quotes")}, ${named.length === 1 ? "" : "each "}with a person and where they are from`);
  const numbers = items.filter((i) => effective(i, "has_numbers"));
  if (numbers.length) out.push(`${plural(numbers.length, "piece of proof", "pieces of proof")} with a real, sourced number`);
  const own = items.filter(ownPage);
  if (own.length) out.push(`${plural(own.length, "piece of proof", "pieces of proof")} with ${own.length === 1 ? "its" : "their"} own page, so AI can cite ${own.length === 1 ? "it" : "them"}`);
  const covered = gaps.filter((g) => g.proof_count > 0).length;
  if (gaps.length && covered)
    out.push(
      gaps.length === 1
        ? "Your one service or sector already has proof behind it"
        : `${covered} of ${gaps.length} services and sectors already ${covered === 1 ? "has" : "have"} proof behind ${covered === 1 ? "it" : "them"}`,
    );
  if (!out.length && items.length) out.push(`You already have ${plural(items.length, `${w.proofOne} on your site`, "pieces of proof on your site")}, which is the hard part`);
  if (!out.length && gaps.length) out.push(`Your site says clearly what you sell: ${plural(gaps.length, "service or sector", "services and sectors")} found`);
  return out.slice(0, 3);
}

export function checkTotals(items: Pick<ItemRow, Check | "override">[]): Record<Check, number> {
  const t = { problem_first: 0, has_numbers: 0, named_quote: 0, linked_from_service: 0 } as Record<Check, number>;
  for (const i of items) for (const c of CHECKS) if (effective(i, c)) t[c]++;
  return t;
}

/** Zero-proof rows first, then the least covered. */
export const sortGaps = <T extends Pick<GapRow, "proof_count" | "label">>(g: T[]): T[] => [...g].sort((a, b) => a.proof_count - b.proof_count || a.label.localeCompare(b.label));

const squash = (v: string | null | undefined) => (v ?? "").toLowerCase().replace(/&amp;/g, "and").replace(/[^a-z0-9]+/g, " ").trim();
const urlKey = (u: string | null | undefined) => { try { const x = new URL(u ?? ""); return `${x.host.replace(/^www\./, "")}${x.pathname.replace(/\/+$/, "")}`.toLowerCase(); } catch { return squash(u); } };

/**
 * The same quote or story is often found twice (a homepage carousel repeats, a page and its print view). One row per
 * normalised quote, or per title and address when there is no quote (Danny, 20 Dec 2026). The row kept is the one that
 * passes the most checks, then the one with its own page; the order of the rest is unchanged. Used by the page and by
 * the audit script, so the count on the card is the count in the list.
 */
export function dedupeItems<T extends Pick<ItemRow, Check | "override" | "own_page" | "quote" | "title" | "url">>(items: T[]): T[] {
  const keyOf = (i: T) => { const q = squash(i.quote).slice(0, 140); return q.length >= 20 ? `q:${q}` : `t:${squash(i.title)}|${urlKey(i.url)}`; };
  const best = new Map<string, T>();
  for (const i of items) {
    const k = keyOf(i);
    const had = best.get(k);
    if (!had || passCount(i) > passCount(had) || (passCount(i) === passCount(had) && ownPage(i) && !ownPage(had))) best.set(k, i);
  }
  return items.filter((i) => best.get(keyOf(i)) === i);
}

/** A quote with the person's role counts as named where the client keeps its own clients anonymous on purpose (MOR: UHNW clients). */
export const ROLE_COUNTS_AS_NAMED = ["mortalentboutique-com"] as const;
export const roleIsNamed = (slug: string) => (ROLE_COUNTS_AS_NAMED as readonly string[]).includes(slug);

export type ProofView = { audit: AuditRow | null; items: ItemRow[]; gaps: GapRow[]; actions: ActionRow[]; sectors: SectorRow[]; onsite: OnSite };
export const EMPTY_VIEW: ProofView = { audit: null, items: [], gaps: [], actions: [], sectors: [], onsite: shapeOnSite(ONSITE_DEFAULT, false) };

/**
 * The client-safe shape. Staff (the hub's view-as) keep internal_note; every other reader - the customer, a demo link -
 * gets none, and the notes are removed here from the rows themselves, not hidden by the page. Archived actions never show,
 * and a held suggestion shows to staff only (Danny, 23 Dec 2026).
 */
export function shapeProof(raw: { audit: AuditRow | null; items: (ItemRow & { internal_note?: string | null })[]; gaps: GapRow[]; actions: (ActionRow & { archived_at?: string | null })[]; sectors?: SectorRow[]; onsite?: Partial<OnSiteRow> | null }, staff: boolean): ProofView {
  const strip = <T extends { internal_note?: string | null }>(r: T): T => {
    if (staff) return r;
    const { internal_note: _drop, ...rest } = r;
    void _drop;
    return rest as T;
  };
  const onsite = shapeOnSite(raw.onsite, staff);
  return {
    onsite,
    audit: raw.audit,
    items: dedupeItems(raw.items).map(strip),
    gaps: raw.gaps,
    actions: raw.actions.filter((a) => !a.archived_at && (staff || a.held !== true)).map((a) => { const { archived_at: _a, ...rest } = a; void _a; return shapeAction(rest as ActionRow, staff, onsite); }),
    // Why a phrase was rejected is for the agency: the customer's copy of a row never carries it.
    sectors: latestSectorRun(raw.sectors ?? []).map((r) => {
      const row = strip(r);
      if (staff || !row.detail?.rejected_phrases) return row;
      const { rejected_phrases: _r, ...detail } = row.detail;
      void _r;
      return { ...row, detail };
    }),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// "Sectors your work proves but your site doesn't say" (Danny, 20 Dec 2026): the fifth block. Case studies often prove
// experience in a sector without the site saying so. Where it is worth it, a "[service] for [sector]" page ranks for that
// search, showcases the case studies, and gives an internal link path case study -> sector page -> service page. The rule,
// the labels and the data shape here are copied by the hub for shared clients: change them in both or in neither.
// ---------------------------------------------------------------------------------------------------------------------

export type SectorRec = "new_page" | "say_clearly" | "link_existing";
export type SectorRow = {
  id: string;
  audit_id: string;
  run_at: string;
  sector: string;
  proof_item_ids: string[];
  claimed: boolean;
  claimed_url: string | null;
  search_term: string | null;
  /** Monthly Google searches in the customer's market. Null is "no volume data", never zero. */
  volume: number | null;
  volume_source: string | null;
  recommendation: SectorRec;
  override: Record<string, unknown>;
  /** service and service_url: the page the sector page links on to. market: where the volume was read. claimed_kind: what the site already says it with. */
  detail: { service?: string | null; service_url?: string | null; market?: string | null; claimed_kind?: "sector_page" | "service_page" | null; claimed_evidence?: string | null; phrase_ladder?: { phrase: string; volume: number | null }[]; chosen_phrase?: string | null; rejected_phrases?: { phrase: string; volume: number; reason: string }[] };
  internal_note?: string | null;
};

/** A new page needs at least two pieces of proof for the sector; three or more passing most checks is a strong case. */
export const SECTOR_MIN_PROOF = 2;
export const SECTOR_STRONG_PROOF = 3;
/** A piece of proof is strong for this purpose when at least three of the four checks pass. */
export const STRONG_MIN_CHECKS = 3;
export const isStrong = (item: Pick<ItemRow, Check | "override">): boolean => passCount(item) >= STRONG_MIN_CHECKS;

/**
 * The rule. Exists already (the site has a page for the sector, or a service page that says "for <sector>") -> link the
 * proof to it. Otherwise a new page only with at least two pieces of proof AND a search volume above zero; anything else
 * is "say it more clearly". No volume figure is never enough: unmeasured is not demand.
 */
export function sectorRecommendation(x: { proofCount: number; claimed: boolean; volume: number | null }): SectorRec {
  if (x.claimed) return "link_existing";
  if (x.proofCount >= SECTOR_MIN_PROOF && typeof x.volume === "number" && x.volume > 0) return "new_page";
  return "say_clearly";
}
/** The agency's correction wins; the audit's own value stays in the row. */
export const finalRecommendation = (r: Pick<SectorRow, "recommendation" | "override">): SectorRec => {
  const o = r.override?.recommendation;
  return o === "new_page" || o === "say_clearly" || o === "link_existing" ? o : r.recommendation;
};
export const sectorAccepted = (r: Pick<SectorRow, "override">): boolean => typeof r.override?.action_id === "string";

/** Audits are appended, never rewritten: the rows of the newest run for the audit show, older runs stay in the table. */
export function latestSectorRun<T extends { run_at: string; audit_id: string }>(rows: T[]): T[] {
  const newest = new Map<string, string>();
  for (const r of rows) if (!newest.has(r.audit_id) || r.run_at > newest.get(r.audit_id)!) newest.set(r.audit_id, r.run_at);
  return rows.filter((r) => newest.get(r.audit_id) === r.run_at);
}

const REC_ORDER: Record<SectorRec, number> = { new_page: 0, link_existing: 1, say_clearly: 2 };
/** New pages first, then the ones to link, then the ones to say more clearly; the biggest search first within each. */
export const sortSectors = <T extends Pick<SectorRow, "recommendation" | "override" | "volume" | "sector">>(rows: T[]): T[] =>
  [...rows].sort((a, b) => REC_ORDER[finalRecommendation(a)] - REC_ORDER[finalRecommendation(b)] || (b.volume ?? -1) - (a.volume ?? -1) || a.sector.localeCompare(b.sector));

export function sectorWording(a: Audience) {
  const b2c = a === "b2c";
  return {
    heading: b2c ? "Customers and uses your stories prove but your site doesn't say" : "Sectors your work proves but your site doesn't say",
    intro: b2c
      ? "Your reviews and customer stories show who you have helped and what for, without your pages saying it. Where people search for it, a page for that customer type or use can rank, show the stories and send people on to the page that sells."
      : "Your case studies show the sectors you have worked in, without your pages saying it. Where people search for it, a page for that sector can rank, show the case studies and send people on to the service page that sells.",
    noun: b2c ? "use-case page" : "sector page",
    nounMany: b2c ? "use-case pages" : "sector pages",
    swap: b2c
      ? "Each page has to be genuinely about that customer type or use: their own questions, language and stories, not the service page with a few words swapped."
      : "Each page has to be genuinely about that sector: its own problems, language and proof, not the service page with the sector name swapped in.",
    label: { new_page: "Add a page", say_clearly: "Say it more clearly", link_existing: "Link to your existing page" } as Record<SectorRec, string>,
    empty: b2c ? "We did not find a customer type or use that your stories prove and your site leaves unsaid." : "We did not find a sector your case studies prove and your site leaves unsaid.",
    strong: "Strong case",
    worth: "Worth a page",
    planned: "Planned",
  };
}

export const volumeLabel = (v: number | null, market?: string | null): string =>
  typeof v === "number" ? `${v.toLocaleString("en-GB")} ${v === 1 ? "search" : "searches"} a month${market ? ` in ${market}` : ""}` : "No volume data";

/** "case study" / "case studies", or "story" / "stories" for a consumer business. */
export const proofWord = (n: number, a: Audience): string => (a === "b2c" ? (n === 1 ? "story" : "stories") : n === 1 ? "case study" : "case studies");

/** Where and when a volume was read, in the customer's words (the stored source is "google_ads_search_volume:UK:2026-12-21"). */
export function volumeSourceLine(src: string | null | undefined): string | null {
  const m = /^google_ads_search_volume:([A-Za-z]{2,4}):(\d{4})-(\d{2})-(\d{2})$/.exec(src ?? "");
  if (!m) return null;
  const month = new Date(`${m[2]}-${m[3]}-${m[4]}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return `Google search volume, ${m[1]}, read ${month}`;
}

/** The recommendation as the customer reads it, with the sector named. */
export function sectorHeadline(r: Pick<SectorRow, "recommendation" | "override" | "sector" | "search_term">, a: Audience): string {
  const w = sectorWording(a);
  switch (finalRecommendation(r)) {
    case "new_page": return `Add a page: ${r.search_term ?? r.sector}`;
    case "link_existing": return `Link these case studies to your existing ${r.sector} page`;
    default: return w.label.say_clearly;
  }
}

/** The one-line linking plan: case studies, the sector page, the service page, and the way back. */
export function linkingPlan(r: Pick<SectorRow, "recommendation" | "override" | "sector" | "search_term" | "detail" | "proof_item_ids">, a: Audience): string {
  const n = r.proof_item_ids.length;
  const what = proofWord(n, a);
  const svc = r.detail?.service?.trim() || "service";
  switch (finalRecommendation(r)) {
    case "new_page": return `Link the ${n} ${what} for ${r.sector} to the new "${r.search_term ?? r.sector}" page, that page on to your ${svc} page, and your ${svc} page back to it.`;
    case "link_existing": return `Link the ${n} ${what} for ${r.sector} to your ${r.sector} page, check that page links on to your ${svc} page, and that your ${svc} page links back.`;
    default: return `Name ${r.sector} in your ${svc} page text and in the titles of the ${n} ${what} for ${r.sector}, so the page says what the work already shows.`;
  }
}

/** The planned action an accepted suggestion creates (title within the 200 characters an action allows). */
export function sectorAction(r: Pick<SectorRow, "recommendation" | "override" | "sector" | "search_term" | "detail" | "proof_item_ids">, a: Audience): { title: string; detail: string } {
  const w = sectorWording(a);
  const title = (() => {
    switch (finalRecommendation(r)) {
      case "new_page": return `Write a "${r.search_term ?? r.sector}" page`;
      case "link_existing": return `Link the ${r.sector} proof to your existing ${r.sector} page`;
      default: return `Say ${r.sector} more clearly on your ${r.detail?.service?.trim() || "service"} page`;
    }
  })();
  return { title: title.slice(0, 200), detail: `${linkingPlan(r, a)} ${finalRecommendation(r) === "new_page" ? w.swap : ""}`.trim().slice(0, 1000) };
}

/** The first of next month, as the planned action's month (a suggestion accepted now is for next month). */
export function nextMonthStart(today: string): string {
  const [y, m] = today.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

/** The Your plan card's one line, or null when there is nothing to say. */
export function sectorSummary(rows: Pick<SectorRow, "recommendation" | "override">[], a: Audience): string | null {
  const w = sectorWording(a);
  const pages = rows.filter((r) => finalRecommendation(r) === "new_page").length;
  if (pages) return `${pages} ${pages === 1 ? w.noun : w.nounMany} your ${a === "b2c" ? "reviews and stories" : "case studies"} could support`;
  const other = rows.length;
  return other ? `${other} ${a === "b2c" ? (other === 1 ? "customer type or use" : "customer types or uses") : other === 1 ? "sector" : "sectors"} your ${a === "b2c" ? "stories prove" : "case studies prove"} that your site could say more clearly` : null;
}

/** The Overview card's figures: the score line, the first strength and the plain status. */
export function summary(view: Pick<ProofView, "items" | "gaps">, a: Audience) {
  const s = score(view.items);
  const zero = view.gaps.filter((g) => g.proof_count === 0).length;
  return { ...s, zero, strength: strengths(view.items, view.gaps, a)[0] ?? null, label: LEVEL_LABEL[s.level] };
}

/** Words never shown to a customer in this section (vendors, placement costs). A guard on seeded and typed copy. */
export const NOT_FOR_CUSTOMERS = /\b(fatgrid|getreach|dataforseo|windsor|serpapi|placement cost|per link|\$\d)/i;
