import { RESCAN_WINDOW_DAYS, DAY_MS, ipRescanCapped, rescanState } from "./rescan-state";
import { normalizeDomain } from "@/lib/scan/domain";
import { supabaseAdmin } from "@/lib/supabase/admin";

export { RESCAN_LIMIT, RESCAN_PER_IP_PER_DAY, RESCAN_WINDOW_DAYS, rescanState, type RescanState } from "./rescan-state";

/**
 * Reads the allowance for a domain. Failure to read refuses the rescan
 * (allowed: false, nextAt: null): a cap that fails open spends money.
 */
export async function readRescanState(domainRaw: string): Promise<{ allowed: boolean; nextAt: string | null; left: number; failed?: boolean }> {
  const domain = normalizeDomain(domainRaw);
  const since = new Date(Date.now() - RESCAN_WINDOW_DAYS * DAY_MS).toISOString();
  const { data, error } = await supabaseAdmin()
    .from("scans")
    .select("created_at")
    .eq("domain", domain)
    .contains("site_facts", { rescan: true })
    .gte("created_at", since);
  if (error) {
    console.warn(`[scan] could not read the rescan allowance for ${domain}: ${error.message}`);
    return { allowed: false, nextAt: null, left: 0, failed: true };
  }
  return rescanState((data ?? []).map((r) => r.created_at as string));
}

/** This caller's rescans in the last day against RESCAN_PER_IP_PER_DAY. A read that fails refuses. */
export async function readIpRescanCap(ipHash: string, since: string): Promise<{ capped: boolean; failed?: boolean }> {
  const { count, error } = await supabaseAdmin()
    .from("scans")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .contains("site_facts", { rescan: true })
    .gte("created_at", since);
  if (error) {
    console.warn(`[scan] could not read the rescan count for a caller: ${error.message}`);
    return { capped: true, failed: true };
  }
  return { capped: ipRescanCapped(count ?? 0) };
}
