/**
 * "How well do you articulate your experience?" (Danny, 20 Dec 2026): the proof gap view's rules, pure so `node --test`
 * loads them. The four checks, the agency's override on each, the score line, the strengths-first framing, the
 * B2B / B2C wording and the client-safe shaping all live here, once, so the customer page, the Overview card and the
 * agency view-as cannot drift apart.
 */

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
export type ActionRow = { id: string; month: string; title: string; detail: string | null; status: ActionStatus; needs_client: boolean; brief_id: string | null; internal_note?: string | null };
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

export const STATUS_LABEL: Record<ActionStatus, string> = { planned: "Planned", in_progress: "In progress", with_you: "With you", done: "Done" };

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
  if (named.length) out.push(`${plural(named.length, "named quote", "named quotes")}, each with a person and where they are from`);
  const numbers = items.filter((i) => effective(i, "has_numbers"));
  if (numbers.length) out.push(`${plural(numbers.length, "piece of proof", "pieces of proof")} with a real, sourced number`);
  const own = items.filter(ownPage);
  if (own.length) out.push(`${plural(own.length, "piece of proof", "pieces of proof")} with ${own.length === 1 ? "its" : "their"} own page, so AI can cite ${own.length === 1 ? "it" : "them"}`);
  const covered = gaps.filter((g) => g.proof_count > 0).length;
  if (gaps.length && covered) out.push(`${covered} of ${gaps.length} services and sectors already have proof behind them`);
  if (!out.length && items.length) out.push(`You already have ${plural(items.length, `${w.proofOne} on your site`, `pieces of ${w.proof.split(" and ")[0]} on your site`)}, which is the hard part`);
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

export type ProofView = { audit: AuditRow | null; items: ItemRow[]; gaps: GapRow[]; actions: ActionRow[] };

/**
 * The client-safe shape. Staff (the hub's view-as) keep internal_note; every other reader - the customer, a demo link -
 * gets none, and the notes are removed here from the rows themselves, not hidden by the page. Archived actions never show.
 */
export function shapeProof(raw: { audit: AuditRow | null; items: (ItemRow & { internal_note?: string | null })[]; gaps: GapRow[]; actions: (ActionRow & { archived_at?: string | null })[] }, staff: boolean): ProofView {
  const strip = <T extends { internal_note?: string | null }>(r: T): T => {
    if (staff) return r;
    const { internal_note: _drop, ...rest } = r;
    void _drop;
    return rest as T;
  };
  return {
    audit: raw.audit,
    items: dedupeItems(raw.items).map(strip),
    gaps: raw.gaps,
    actions: raw.actions.filter((a) => !a.archived_at).map((a) => { const { archived_at: _a, ...rest } = a; void _a; return strip(rest as ActionRow); }),
  };
}

/** The Overview card's figures: the score line, the first strength and the plain status. */
export function summary(view: ProofView, a: Audience) {
  const s = score(view.items);
  const zero = view.gaps.filter((g) => g.proof_count === 0).length;
  return { ...s, zero, strength: strengths(view.items, view.gaps, a)[0] ?? null, label: LEVEL_LABEL[s.level] };
}

/** Words never shown to a customer in this section (vendors, placement costs). A guard on seeded and typed copy. */
export const NOT_FOR_CUSTOMERS = /\b(fatgrid|getreach|dataforseo|windsor|serpapi|placement cost|per link|\$\d)/i;
