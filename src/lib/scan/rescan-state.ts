/**
 * The edited rescan: three per domain per 30 days (Danny, 15 Dec 2026, "anyone
 * can get up to 3 rescans for each domain"; it was one, from 1 Dec 2026, hub
 * suggestion 101).
 *
 * A free scan for a domain that already has a report is served that report.
 * The visitor can start fresh scans for the same domain with their own
 * keywords and prompts, up to RESCAN_LIMIT of them: the cap is enforced here, on the server,
 * keyed on the normalised domain (scheme, www and trailing slash stripped by
 * normalizeDomain), never on anything the browser sends.
 *
 * The marker is `site_facts.rescan = true` on the new row, not a column: the
 * alwayscited database is not reachable from the build queue, so this ships
 * with no migration. A rescan reads nothing new off the site and calls no
 * model - the new row copies the brand read from the report - so the spend is
 * the confirm step's, which keeps its own ceilings.
 */
export const RESCAN_WINDOW_DAYS = 30;
/** Edited rescans one domain gets per window, on every page and every partner link. The one place this number lives. */
export const RESCAN_LIMIT = 3;
/**
 * Rescans one caller (hashed IP) may start in a rolling day, across all domains - a guard against a script walking the
 * button, separate from the per-domain limit. Counted from the rows on the server.
 */
export const RESCAN_PER_IP_PER_DAY = 20;
export const DAY_MS = 86_400_000;

/**
 * A rescan counts against the allowance once it has started (16 Dec 2026, Danny, after vital.agency showed "1 rescan left"
 * with two rows that were only ever opened). Edit & rescan creates the row at the confirm step as `pending_topic`; if the
 * visitor never presses Run it never ran, so it must not use one up. Started is any status past `pending_topic`:
 * queued, running, complete or failed (a failed pass was started and has spent the engines).
 */
export const RESCAN_NOT_STARTED = "pending_topic";
export function rescanStarted(status: string | null | undefined): boolean {
  return typeof status === "string" && status !== "" && status !== RESCAN_NOT_STARTED;
}

export type RescanState = { allowed: boolean; nextAt: string | null; left: number };

/**
 * Pure: given the creation times of the rescans already made, what is allowed. `nextAt` is when the next one frees up,
 * only set once none is left (the oldest live rescan leaves the window).
 */
export function rescanState(usedAt: string[], now = Date.now()): RescanState {
  const live = usedAt
    .map((t) => Date.parse(t))
    .filter((t) => Number.isFinite(t) && t > now - RESCAN_WINDOW_DAYS * DAY_MS)
    .sort((a, b) => a - b);
  const left = Math.max(0, RESCAN_LIMIT - live.length);
  if (left > 0) return { allowed: true, nextAt: null, left };
  const freeing = live[live.length - RESCAN_LIMIT];
  return { allowed: false, nextAt: new Date(freeing + RESCAN_WINDOW_DAYS * DAY_MS).toISOString(), left: 0 };
}

/** Pure: whether this caller has used up today's rescans. */
export function ipRescanCapped(todayByIp: number): boolean {
  return todayByIp >= RESCAN_PER_IP_PER_DAY;
}
