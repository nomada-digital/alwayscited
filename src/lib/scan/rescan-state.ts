/**
 * The edited rescan: one per domain per 30 days (Danny, 1 Dec 2026, hub
 * suggestion 101).
 *
 * A free scan for a domain that already has a report is served that report.
 * The visitor can now start one fresh scan for the same domain with their own
 * keywords and prompts, and only one: the cap is enforced here, on the server,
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
export const DAY_MS = 86_400_000;

export type RescanState = { allowed: boolean; nextAt: string | null };

/** Pure: given the creation times of the rescans already made, what is allowed. */
export function rescanState(usedAt: string[], now = Date.now()): RescanState {
  const live = usedAt
    .map((t) => Date.parse(t))
    .filter((t) => Number.isFinite(t) && t > now - RESCAN_WINDOW_DAYS * DAY_MS)
    .sort((a, b) => b - a);
  if (live.length === 0) return { allowed: true, nextAt: null };
  return { allowed: false, nextAt: new Date(live[0] + RESCAN_WINDOW_DAYS * DAY_MS).toISOString() };
}

