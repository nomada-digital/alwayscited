import { SCAN_LIMITS } from "../../config/contact.ts";

/**
 * A scan handed over from a partner site (18 Oct 2026): nomadadigital.co.uk's
 * scan box GETs alwayscited.com/scan?domain=...&ref=nomada&market=uk. The page
 * starts the scan itself (LiveScanChecker autoStart) and the start route keeps
 * `ref` on the scan, so these leads can be routed to the alwayscited side.
 * Both values come from a URL anyone can type, so each is checked here and
 * dropped, never trusted, when it does not fit. Pure; the page, the checker and
 * the route all use these.
 */

/** A ref is a short lowercase code - letters, digits, '-' and '_' - or nothing. scans.ref's check is the same. */
export const SCAN_REF_PATTERN = new RegExp(`^[a-z0-9][a-z0-9_-]{0,${SCAN_LIMITS.ref - 1}}$`);

export function scanRef(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const r = raw.trim().toLowerCase();
  return r.length <= SCAN_LIMITS.ref && SCAN_REF_PATTERN.test(r) ? r : null;
}

/** UK, US or JM in any case ("uk" is what the partner form sends), else nothing - the start route then picks the market itself. */
export function handoffMarket(raw: unknown): "UK" | "US" | "JM" | null {
  const m = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return m === "UK" || m === "US" || m === "JM" ? m : null;
}

/**
 * Markets beyond UK and US, by the partner whose scans may use them (29 Oct 2026). The LAB (Kingston) offers its
 * clients US and Jamaica on /partners/the-lab. A scan with any other ref, or none, is UK or US whatever it sends.
 */
export const PARTNER_MARKETS: ReadonlyMap<string, readonly ("JM")[]> = new Map([["thelab", ["JM"] as const]]);

/**
 * Outside partners: agencies whose clients run the check from their own page, so the scan is the partner's prospect,
 * never Nomada's lead (Danny, 4 Nov 2026: "make sure the email gate doesn't affect the partner links"). A scan whose
 * ref is exactly one of these skips the report gate, as the partner's flow did before 3 Nov, and is stored with
 * scans.partner so the hub leaves it out of new business. Not HANDOFF_PARTNERS: `nomada` and `blog` are our own
 * entry points, and their scans are ours. A new partner (Cliff's planned link) is one entry here and its page.
 */
export const EXTERNAL_PARTNERS: ReadonlySet<string> = new Set(["thelab", "thelane", "vitalagency"]);

/** The partner a ref names, or null. Exact match only: an arbitrary ?ref= never skips the gate. */
export function externalPartner(ref: string | null | undefined): string | null {
  return ref && EXTERNAL_PARTNERS.has(ref) ? ref : null;
}

/** Whether a scan with this ref may be run in this market: UK and US always, JM only for a partner that offers it. */
export function partnerMayUse(ref: string | null | undefined, market: string): boolean {
  if (market === "UK" || market === "US") return true;
  return market === "JM" && !!ref && (PARTNER_MARKETS.get(ref) ?? []).includes("JM");
}

/**
 * Partners whose hand-off may start a scan by itself, and the hosts their visitors arrive from (19 Oct 2026).
 *
 * The 20 Sep rule was that a GET to /scan never starts a paid scan, because crawlers follow GETs. The hand-off has to
 * break that rule for nomadadigital.co.uk ("one entry and one click", Danny, 18 Oct), and this is how far it breaks
 * it: a known ref AND that partner's own Referer AND a plausible domain, then Turnstile as for a press. A crawler sends
 * no Referer and a link pasted anywhere else carries the wrong one, so both get the prefilled step 1 form instead.
 * The site's own scan cards are unaffected: with JavaScript they start in place and never GET /scan.
 */
export const HANDOFF_PARTNERS: ReadonlyMap<string, readonly string[]> = new Map([
  ["nomada", ["nomadadigital.co.uk", "www.nomadadigital.co.uk"]],
  // 1 Nov 2026: the blog's inline scan box (components/BlogScanCta.tsx) on our own posts and category pages
  ["blog", ["alwayscited.com", "www.alwayscited.com"]],
]);

/**
 * The partner a ref belongs to: the partner's own code, or it followed by "-" and a detail (1 Nov 2026) - a blog
 * post's box sends ref=blog-<slug> and nomadadigital.co.uk's posts send ref=nomada-blog-<slug>, so each post's scans
 * can be counted while the hand-off still checks the partner's own Referer.
 */
export function handoffPartner(ref: string | null | undefined): string | null {
  if (!ref) return null;
  for (const k of HANDOFF_PARTNERS.keys()) if (ref === k || ref.startsWith(`${k}-`)) return k;
  return null;
}

/** A blog page's ref: "blog-" and the post's slug, cut to the ref's length (the full slug rides in utm_content). */
export function blogRef(slug: string, prefix = "blog"): string {
  const full = `${prefix}-${slug}`.toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
  if (full.length <= SCAN_LIMITS.ref) return full.replace(/-+$/, "");
  // cut at the last whole word that fits, so a ref reads as the slug's start, not a fragment
  const cut = full.slice(0, SCAN_LIMITS.ref);
  return (full[SCAN_LIMITS.ref] === "-" ? cut : cut.slice(0, Math.max(cut.lastIndexOf("-"), prefix.length))).replace(/-+$/, "");
}

export function handoffMayStart(ref: string | null, referer: string | null | undefined): boolean {
  const partner = handoffPartner(ref);
  const hosts = partner ? HANDOFF_PARTNERS.get(partner) : undefined;
  if (!hosts || !referer) return false;
  try {
    return hosts.includes(new URL(referer).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** The campaign tags a partner's page was opened with, kept by name, trimmed and capped. Anything else is dropped. */
export const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;
export type Utm = Partial<Record<(typeof UTM_KEYS)[number], string>>;

export function cleanUtm(input: unknown): Utm | null {
  if (!input || typeof input !== "object") return null;
  const out: Utm = {};
  for (const k of UTM_KEYS) {
    const raw = (input as Record<string, unknown>)[k];
    const v = Array.isArray(raw) ? raw[0] : raw;
    if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, SCAN_LIMITS.utm);
  }
  return Object.keys(out).length ? out : null;
}
