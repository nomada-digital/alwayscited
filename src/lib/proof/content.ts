/**
 * "Content opportunity this month" (Danny, 23 Dec 2026): the monthly on-site suggestions, pure so `node --test` loads
 * them. They are the same rows as the experience section's actions (proof_actions); this file holds the themes, the
 * months, the status a customer reads, the two-a-month limit and who makes the change, once, for every surface.
 */
import type { ActionRow, ActionStatus } from "./rules.ts";

/** Working name. One constant, so renaming the section is one line. */
export const CONTENT_SECTION_NAME = "Content opportunity this month";
export const REDESIGN_HEADING = "Ideas to build into your new site";
export const REDESIGN_LINE = "There is nothing to change on your current site for now.";

export const THEMES = ["case_studies", "faqs", "video", "site_structure", "other"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_LABEL: Record<Theme, string> = { case_studies: "Case studies", faqs: "FAQs", video: "Video", site_structure: "Site structure", other: "Other" };
export const isTheme = (v: unknown): v is Theme => typeof v === "string" && (THEMES as readonly string[]).includes(v);

/** At most two suggestions for each new month, from February 2027 (January keeps the three already written to customers). */
export const TWO_A_MONTH_FROM = "2027-02-01";
export const monthLimit = (month: string): number => (month >= TWO_A_MONTH_FROM ? 2 : 5);
export const monthFull = (month: string): string =>
  month >= TWO_A_MONTH_FROM ? "two suggestions a month is the most from February 2027" : "five actions a month is the most this section shows";

// ---- who makes the change (client_onsite) ----

export const MADE_BY = ["us", "customer", "customer_agency"] as const;
export type MadeBy = (typeof MADE_BY)[number];
export const MADE_BY_LABEL: Record<MadeBy, string> = { us: "We make the changes", customer: "The customer makes the changes", customer_agency: "The customer's own agency or developer" };
export const SITE_MODES = ["live", "redesign"] as const;
export type SiteMode = (typeof SITE_MODES)[number];

export type OnSiteRow = { made_by: MadeBy; confirmed: boolean; uses_claude: boolean; site_mode: SiteMode };
/** Anything unset reads as the customer making the change, on the site they have today. */
export const ONSITE_DEFAULT: OnSiteRow = { made_by: "customer", confirmed: false, uses_claude: false, site_mode: "live" };

/** `by` picks the wording. `staff` is the stored row, present only for a staff view: a customer never sees "not confirmed". */
export type OnSite = { by: "team" | "us" | "redesign"; usesClaude: boolean; redesign: boolean; staff?: OnSiteRow };

export function shapeOnSite(row: Partial<OnSiteRow> | null | undefined, staff: boolean): OnSite {
  const full: OnSiteRow = {
    made_by: MADE_BY.includes(row?.made_by as MadeBy) ? (row!.made_by as MadeBy) : ONSITE_DEFAULT.made_by,
    confirmed: row?.confirmed === true,
    uses_claude: row?.uses_claude === true,
    site_mode: row?.site_mode === "redesign" ? "redesign" : "live",
  };
  const redesign = full.site_mode === "redesign";
  return { by: redesign ? "redesign" : full.made_by === "us" ? "us" : "team", usesClaude: full.uses_claude, redesign, ...(staff ? { staff: full } : {}) };
}

// ---- client-safe shaping of one suggestion ----

export type CheckResult = "done" | "partial" | "none" | "looks_done";
export type Evidence = { what: string; url: string; snippet: string };
export type CheckState = { result: CheckResult; checked_at: string; evidence: Evidence[]; missing?: string[] };

type StaffOnly = "internal_note" | "hold_reason" | "check_state" | "status_set_by" | "held";

/**
 * One row as this reader may have it. Staff keep everything. A customer's copy never carries the internal note, the hold,
 * the reason, what the checker was unsure about or who set the status; the prompt only where they use Claude; the date the
 * site was last read only where the checker runs. Held rows are dropped by the caller (rules.ts shapeProof).
 */
export function shapeAction<T extends ActionRow>(row: T, staff: boolean, site: OnSite): ActionRow {
  const checked = row.check_state?.checked_at;
  if (staff) return { ...row, checked_at: !site.redesign && checked ? checked : null };
  const { internal_note: _a, hold_reason: _b, check_state: _c, status_set_by: _d, held: _e, prompt, checked_at: _f, ...rest } = row;
  void [_a, _b, _c, _d, _e, _f];
  const out: ActionRow = rest;
  if (prompt && site.usesClaude && !site.redesign) out.prompt = prompt;
  if (checked && !site.redesign) out.checked_at = checked;
  return out;
}

export const STAFF_ONLY_FIELDS: readonly StaffOnly[] = ["internal_note", "hold_reason", "check_state", "status_set_by", "held"];

// ---- status and months ----

export type StatusView = { label: string; pill: string };

export function statusView(status: ActionStatus, redesign: boolean): StatusView {
  if (status === "done") return { label: "Done", pill: "pill good" };
  if (status === "with_you") return { label: "With you", pill: "pill warn" };
  if (redesign) return { label: "For your new site", pill: "pill accent" };
  return status === "in_progress" ? { label: "In progress", pill: "pill accent" } : { label: "Not started", pill: "pill" };
}

export const monthName = (iso: string): string => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

const nextOf = (month: string): string => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
};

export type MonthGroup<T> = { month: string; label: string; tag: "This month" | "Next month" | null; items: T[] };

/**
 * The months that have something, oldest first, and the one that opens: this month; when it is empty, the next month that
 * has anything (clearly labelled by `tag` and the heading); failing that, the latest earlier one.
 */
export function monthGroups<T extends { month: string; position?: number }>(rows: T[], today: string): { months: MonthGroup<T>[]; open: string | null } {
  const now = `${today.slice(0, 7)}-01`;
  const keys = [...new Set(rows.map((r) => r.month))].sort();
  const months = keys.map((month) => ({
    month,
    label: monthName(month),
    tag: month === now ? ("This month" as const) : month === nextOf(now) ? ("Next month" as const) : null,
    items: rows.filter((r) => r.month === month).sort((a, b) => (a.position ?? 100) - (b.position ?? 100)),
  }));
  const open = keys.includes(now) ? now : (keys.find((k) => k > now) ?? keys.at(-1) ?? null);
  return { months, open };
}
