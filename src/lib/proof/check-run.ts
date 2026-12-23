import "server-only";

import { logProofWork } from "@/lib/dash/work";
import { supabaseAdmin } from "@/lib/supabase/admin";

import { type CheckSpec, applyCheck, runCheck } from "./check";
import { get } from "./reader";
import type { ActionStatus } from "./rules";

/** `app_settings` key: the weekly check runs only while this is the JSON true. Missing reads as off. */
export const WEEKLY_CHECK_SETTING = "content_check_weekly";
/** A run stops starting new reads after this long, inside the route's maxDuration; the rest wait for the next run. */
export const CHECK_BUDGET_MS = 240_000;

type Row = { id: string; client_domain_id: string; title: string; detail: string | null; status: ActionStatus; status_set_by: string | null; held: boolean; check_spec: CheckSpec | null };
type Site = { id: string; domain: string };

/**
 * The weekly read: open suggestions of active customers, except those waiting for a new site. Writes the result, moves a
 * status forward only (check.ts), and a suggestion that becomes done joins Work completed by the same path an edit uses.
 */
export async function runContentChecks(): Promise<{ read: number; changed: number; done: number; left: number }> {
  const db = supabaseAdmin();
  const started = Date.now();
  const [{ data: sites, error: e1 }, { data: waiting, error: e2 }] = await Promise.all([
    db.from("client_domains").select("id, domain").eq("status", "active").is("archived_at", null),
    db.from("client_onsite").select("client_domain_id").eq("site_mode", "redesign"),
  ]);
  if (e1 || e2) throw new Error(`content check: ${(e1 ?? e2)!.message}`);
  const skip = new Set((waiting ?? []).map((w) => w.client_domain_id as string));
  const byId = new Map(((sites ?? []) as Site[]).filter((s) => !skip.has(s.id)).map((s) => [s.id, s]));
  if (!byId.size) return { read: 0, changed: 0, done: 0, left: 0 };
  const { data, error } = await db
    .from("proof_actions")
    .select("id, client_domain_id, title, detail, status, status_set_by, held, check_spec")
    .in("client_domain_id", [...byId.keys()])
    .is("archived_at", null)
    .neq("status", "done")
    .eq("held", false)
    .not("check_spec", "is", null)
    // never read first, then the longest since
    .order("check_state->>checked_at", { ascending: true, nullsFirst: true });
  if (error) throw new Error(`content check: ${error.message}`);
  const rows = (data ?? []) as unknown as Row[];
  const out = { read: 0, changed: 0, done: 0, left: 0 };
  for (const row of rows) {
    if (Date.now() - started > CHECK_BUDGET_MS) { out.left++; continue; }
    const patch = applyCheck(row, await runCheck(row.check_spec, byId.get(row.client_domain_id)!.domain, get), new Date().toISOString());
    if (!patch) continue;
    out.read++;
    // the status moves only if nobody has touched it while the pages were being read
    const unsetOnly = patch.status ? "status_set_by" : "archived_at";
    const { data: wrote, error: e3 } = await db.from("proof_actions").update(patch).eq("id", row.id).eq("status", row.status).is(unsetOnly, null).select("id");
    if (e3) { console.warn(`[content-check] ${row.id}: ${e3.message}`); continue; }
    if (!wrote?.length || !patch.status) continue;
    out.changed++;
    if (patch.status === "done") {
      out.done++;
      await logProofWork(row.client_domain_id, "content-check", row.title, row.detail);
    }
  }
  return out;
}
