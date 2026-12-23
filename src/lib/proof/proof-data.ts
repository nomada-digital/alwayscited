import "server-only";

import { dashFixturePath, fixtureProof } from "@/lib/dash/fixture";
import { supabaseAdmin } from "@/lib/supabase/admin";

import type { OnSiteRow } from "./content";
import { type ActionRow, type Audience, type AuditRow, EMPTY_VIEW, type GapRow, type ItemRow, type ProofView, type SectorRow, audienceOf, shapeProof } from "./rules";

const ITEM_COLS = "id, audit_id, kind, title, quote, person, role, organisation, url, own_page, problem_first, has_numbers, named_quote, linked_from_service, linked_from, services, evidence, override";
const SECTOR_COLS = "id, audit_id, run_at, sector, proof_item_ids, claimed, claimed_url, search_term, volume, volume_source, recommendation, override, detail";
// hold_reason, check_state and status_set_by are staff only and removed by shapeProof; held rows are not asked for either.
const ACTION_COLS = "id, month, title, detail, status, needs_client, brief_id, archived_at, theme, position, prompt, held, hold_reason, check_state, status_set_by";

/**
 * The latest proof audit for a client, its items and gaps, and the live actions (Danny, 20 Dec 2026). Older audits stay
 * in the table and are not read here. `internal_note` is selected only for staff (the hub's view-as); for anyone else
 * the column is never asked for, and shapeProof removes it again from whatever came back. Never fatal: an empty view
 * when the tables are missing or unreadable, so a page cannot be taken down by this section.
 *
 * The suggestions do not need an audit behind them (23 Dec 2026), and come with who makes the change (client_onsite).
 */
export async function readProof(clientId: string, staff: boolean): Promise<ProofView> {
  // A local run on a snapshot (fixture.ts, refused in production): the section's rows come from the file, shaped as below.
  if (dashFixturePath()) {
    const f = fixtureProof();
    return f ? shapeProof(f, staff) : EMPTY_VIEW;
  }
  const db = supabaseAdmin();
  const empty = EMPTY_VIEW;
  try {
    const { data: audit, error } = await db.from("proof_audits").select("id, run_at, source, pages_read").eq("client_domain_id", clientId).order("run_at", { ascending: false }).limit(1).maybeSingle();
    if (error) return empty;
    const [{ data: itemRows, error: itemErr }, { data: gapRows, error: gapErr }, { data: actionRows, error: actionErr }, { data: sectorRows, error: sectorErr }, { data: onsiteRow, error: onsiteErr }] = await Promise.all([
      audit ? db.from("proof_items").select(staff ? `${ITEM_COLS}, internal_note` : ITEM_COLS).eq("audit_id", (audit as AuditRow).id).order("kind").order("title") : Promise.resolve({ data: [], error: null }),
      audit ? db.from("proof_gaps").select("id, label, kind, proof_count, sold_on_url").eq("audit_id", (audit as AuditRow).id) : Promise.resolve({ data: [], error: null }),
      (() => {
        const q = db.from("proof_actions").select(staff ? `${ACTION_COLS}, internal_note` : ACTION_COLS).eq("client_domain_id", clientId).is("archived_at", null);
        return (staff ? q : q.eq("held", false)).order("month", { ascending: false }).order("position").order("created_at");
      })(),
      // The sector rows are an add-on to the section: a read that fails (table missing, say) leaves the rest of the page intact.
      audit ? db.from("proof_sectors").select(staff ? `${SECTOR_COLS}, internal_note` : SECTOR_COLS).eq("audit_id", (audit as AuditRow).id).order("run_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
      // No row, or a read that fails, reads as "the customer makes the change" (content.ts ONSITE_DEFAULT).
      db.from("client_onsite").select("made_by, confirmed, uses_claude, site_mode").eq("client_domain_id", clientId).maybeSingle(),
    ]);
    if (itemErr || gapErr || actionErr) return empty;
    if (sectorErr) console.warn(`[proof] sectors not read, the rest of the page shows without them: ${sectorErr.message}`);
    if (onsiteErr) console.warn(`[proof] who makes the change not read, shown as the customer: ${onsiteErr.message}`);
    return shapeProof(
      { audit: (audit as AuditRow | null) ?? null, items: (itemRows ?? []) as unknown as ItemRow[], gaps: (gapRows ?? []) as GapRow[], actions: (actionRows ?? []) as unknown as ActionRow[], sectors: sectorErr ? [] : ((sectorRows ?? []) as unknown as SectorRow[]), onsite: (onsiteRow ?? null) as OnSiteRow | null },
      staff,
    );
  } catch {
    return empty;
  }
}

/** B2B or B2C wording for this client (client_domains.business_type; null reads as B2B). Never fatal. */
export async function readAudience(clientId: string): Promise<Audience> {
  if (dashFixturePath()) return audienceOf(fixtureProof()?.business_type);
  try {
    const { data, error } = await supabaseAdmin().from("client_domains").select("business_type").eq("id", clientId).maybeSingle();
    if (error) return "b2b";
    return audienceOf((data as { business_type?: string | null } | null)?.business_type);
  } catch {
    return "b2b";
  }
}
