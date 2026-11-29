/**
 * The dashboards "beta" switch (28 Nov 2026, Danny): changes that have been merged but not yet turned on for customers.
 * Off by default, so production looks as it did. A reviewer turns it on for their own browser by opening any dashboards page
 * with `?beta=ac28` (the proxy sets the cookie and drops the parameter) and off with `?beta=off`.
 *
 * Plain module, no imports, so proxy.ts and `node --test` can load it. Whether the cookie counts is decided on the server
 * (beta.ts): only a staff session, a demo link or the hub's view-as link sees the beta, never a customer, even with the cookie.
 */
/**
 * 29 Nov 2026 (Danny): the switch is on for everyone. The independent QA ran on production without the cookie and failed every item
 * because the cookie was off, so the reviewer's route (the cookie) stays in the code but no longer decides: set this false to put
 * the merged-but-not-live changes behind the cookie again.
 */
export const BETA_FOR_ALL = true;

export const BETA_PARAM = "beta";
export const BETA_COOKIE = "ac_beta";
export const BETA_CODE = "ac28";
export const BETA_MAX_AGE_S = 7 * 24 * 60 * 60;

/** True only for the exact code. */
export const betaCookieOn = (value: string | null | undefined): boolean => value === BETA_CODE;

/** What `?beta=` asks for: turn on (the code), turn off ("off"), or nothing. */
export function betaAsk(value: string | null | undefined): "on" | "off" | null {
  if (value === BETA_CODE) return "on";
  if (value === "off") return "off";
  return null;
}

/**
 * The rank-source switch (29 Nov 2026, Danny): Search Console's real-search average as a keyword's position, the simulated check
 * as the fallback. Its own switch, off by default for everyone, so turning the general beta on for all did not turn it on.
 * `?beta=gsc` sets the reviewer cookie, `?beta=gsc-off` clears it; like the general beta it counts only for a staff session, a demo
 * link or a view-as link. Set RANK_FOR_ALL true to make it everyone's.
 */
export const RANK_FOR_ALL = false;
/**
 * The clients the rank source is on for, for everyone who opens their dashboard (29 Nov 2026, Danny: COMMON first; every customer with
 * Search Console connected only after the report back). Slugs.
 */
export const RANK_CLIENTS: readonly string[] = ["common-agency"];
export const RANK_COOKIE = "ac_rank_beta";
export const RANK_CODE = "gsc";
export const rankCookieOn = (value: string | null | undefined): boolean => value === RANK_CODE;
export function rankAsk(value: string | null | undefined): "on" | "off" | null {
  if (value === RANK_CODE) return "on";
  if (value === "gsc-off") return "off";
  return null;
}
