import "server-only";

import { supabaseAdmin } from "@/lib/supabase/admin";

import { engineTotals } from "./share-text";
import { parseEngineResults } from "./engine-results";

/**
 * What the public card and the share tags may say about a finished scan: the domain, the market, the keyword and the
 * headline figure, read by token. Never the address, the name or anything off the lead.
 */
export async function readShareFigure(token: string): Promise<{ domain: string; market: string | null; keyword: string | null; named: number; total: number } | null> {
  const { data, error } = await supabaseAdmin()
    .from("scans")
    .select("domain, market, cluster_keyword, cluster_keyword_status, engine_results, status")
    .eq("public_token", token)
    .maybeSingle();
  if (error || !data || data.status !== "complete") return null;
  const t = engineTotals(parseEngineResults(data.engine_results));
  const kw = typeof data.cluster_keyword === "string" ? data.cluster_keyword.trim() : "";
  return {
    domain: data.domain as string,
    market: (data.market as string | null) ?? null,
    keyword: data.cluster_keyword_status === "chosen" && kw ? kw : null,
    ...t,
  };
}
