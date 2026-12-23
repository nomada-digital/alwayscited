import "server-only";

import { PROOF_LIMITS } from "@/config/contact";
import { audit } from "@/lib/agency/edit";
import { logProofWork } from "@/lib/dash/work";
import { supabaseAdmin } from "@/lib/supabase/admin";

import { MADE_BY, type MadeBy, SITE_MODES, type SiteMode, isTheme, monthFull, monthLimit } from "./content";
import { CHECKS, type ActionStatus, type SectorRow, audienceOf, nextMonthStart, sectorAccepted, sectorAction } from "./rules";

/**
 * The agency's edits to the proof section (Danny, 20 Dec 2026), made from the hub's view-as page by the staff member who
 * opened it (route /api/dash/proof checks the view token). Every write is one agency_edits line with the value before
 * and after, and nothing is deleted: a corrected tick is stored in `override` beside the audit's own value, an action is
 * archived, never removed, and an audit run is never rewritten.
 *
 * 23 Dec 2026, the monthly suggestions: theme and example prompt, a hold with a staff-only reason and its release, a
 * status set by staff (which the checker then never changes), two new suggestions a month from February 2027, and who
 * makes the change for this customer (client_onsite).
 */
export type Done = { ok: true } | { ok: false; message: string };
const UUID = /^[0-9a-f-]{36}$/;
const STATUSES: ActionStatus[] = ["planned", "in_progress", "with_you", "done"];
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** The reason a month cannot take another suggestion, or null. Counts every live row of the month, held ones too. */
async function monthIsFull(db: ReturnType<typeof supabaseAdmin>, clientId: string, month: string): Promise<string | null> {
  const { count, error } = await db.from("proof_actions").select("id", { count: "exact", head: true }).eq("client_domain_id", clientId).eq("month", month).is("archived_at", null);
  if (error) return error.message;
  return (count ?? 0) >= monthLimit(month) ? monthFull(month) : null;
}

export async function proofEdit(clientId: string, by: string, b: Record<string, unknown>): Promise<Done> {
  const db = supabaseAdmin();
  const op = typeof b.op === "string" ? b.op : "";
  const id = typeof b.id === "string" && UUID.test(b.id) ? b.id : "";
  switch (op) {
    case "tick": {
      const check = String(b.check);
      const allowed = [...CHECKS, "own_page"];
      if (!id || !allowed.includes(check) || !(b.value === null || typeof b.value === "boolean")) return { ok: false, message: "bad tick" };
      const { data, error } = await db.from("proof_items").select("override").eq("id", id).eq("client_domain_id", clientId).maybeSingle();
      if (error || !data) return { ok: false, message: "item not found" };
      const before = (data.override ?? {}) as Record<string, unknown>;
      const after = { ...before };
      if (b.value === null) delete after[check]; else after[check] = b.value;
      const { error: e2 } = await db.from("proof_items").update({ override: after }).eq("id", id).eq("client_domain_id", clientId);
      if (e2) return { ok: false, message: e2.message };
      await audit(db, clientId, by, "proof_tick", id, before, after);
      return { ok: true };
    }
    case "item_note": {
      if (!id) return { ok: false, message: "bad item" };
      const note = text(b.note, PROOF_LIMITS.note);
      const { data, error: e0 } = await db.from("proof_items").select("internal_note").eq("id", id).eq("client_domain_id", clientId).maybeSingle();
      if (e0) return { ok: false, message: e0.message };
      const { error } = await db.from("proof_items").update({ internal_note: note }).eq("id", id).eq("client_domain_id", clientId);
      if (error) return { ok: false, message: error.message };
      await audit(db, clientId, by, "proof_item_note", id, data?.internal_note ?? null, note);
      return { ok: true };
    }
    case "action_add":
    case "action_update": {
      const title = text(b.title, PROOF_LIMITS.title);
      const status = String(b.status ?? "planned") as ActionStatus;
      const month = typeof b.month === "string" && b.month.length <= PROOF_LIMITS.month && /^\d{4}-\d{2}-01$/.test(b.month) ? b.month : null;
      if (!title || title.length < 3 || !STATUSES.includes(status) || !month) return { ok: false, message: "title, month (first of the month) and a valid status are needed" };
      const row = {
        title, detail: text(b.detail, PROOF_LIMITS.detail), status, month, needs_client: b.needs_client === true, internal_note: text(b.internal_note, PROOF_LIMITS.note),
        // only what the caller sent: an edit that says nothing about these leaves them as they are
        ...("theme" in b ? { theme: isTheme(b.theme) ? b.theme : null } : {}),
        ...("prompt" in b ? { prompt: text(b.prompt, PROOF_LIMITS.prompt) } : {}),
        ...("held" in b ? { held: b.held === true, hold_reason: b.held === true ? text(b.hold_reason, PROOF_LIMITS.reason) : null } : {}),
      };
      if (op === "action_add") {
        const full = await monthIsFull(db, clientId, month);
        if (full) return { ok: false, message: full };
        const { error } = await db.from("proof_actions").insert({ ...row, ...(status !== "planned" ? { status_set_by: by } : {}), client_domain_id: clientId, created_by: by });
        if (error) return { ok: false, message: error.message };
        await audit(db, clientId, by, "proof_action_add", null, null, row);
        if (status === "done" && b.held !== true) await logProofWork(clientId, by, title, row.detail);
        return { ok: true };
      }
      if (!id) return { ok: false, message: "bad action" };
      const { data: old, error: e3 } = await db.from("proof_actions").select("title, detail, status, month, needs_client, internal_note, held").eq("id", id).eq("client_domain_id", clientId).maybeSingle();
      if (e3) return { ok: false, message: e3.message };
      if (!old) return { ok: false, message: "action not found" };
      // moving a suggestion into another month adds to that month; an edit in place never trips the limit
      if (old.month !== month) {
        const full = await monthIsFull(db, clientId, month);
        if (full) return { ok: false, message: full };
      }
      const { error } = await db.from("proof_actions").update({ ...row, ...(status !== old.status ? { status_set_by: by } : {}) }).eq("id", id).eq("client_domain_id", clientId);
      if (error) return { ok: false, message: error.message };
      await audit(db, clientId, by, "proof_action_update", id, old, row);
      const held = "held" in b ? b.held === true : old.held === true;
      if (status === "done" && old.status !== "done" && !held) await logProofWork(clientId, by, title, row.detail);
      return { ok: true };
    }
    case "sector_note": {
      if (!id) return { ok: false, message: "bad sector" };
      const note = text(b.note, PROOF_LIMITS.note);
      const { data, error: e0 } = await db.from("proof_sectors").select("internal_note").eq("id", id).eq("client_domain_id", clientId).maybeSingle();
      if (e0 || !data) return { ok: false, message: e0?.message ?? "sector not found" };
      const { error } = await db.from("proof_sectors").update({ internal_note: note }).eq("id", id).eq("client_domain_id", clientId);
      if (error) return { ok: false, message: error.message };
      await audit(db, clientId, by, "proof_sector_note", id, data.internal_note ?? null, note);
      return { ok: true };
    }
    case "sector_rec": {
      // The agency's correction of a recommendation: stored in override beside the audit's own value, which stays.
      const value = b.value === null ? null : String(b.value);
      if (!id || !(value === null || value === "new_page" || value === "say_clearly" || value === "link_existing")) return { ok: false, message: "bad sector" };
      const { data, error: e0 } = await db.from("proof_sectors").select("override").eq("id", id).eq("client_domain_id", clientId).maybeSingle();
      if (e0 || !data) return { ok: false, message: e0?.message ?? "sector not found" };
      const before = (data.override ?? {}) as Record<string, unknown>;
      const after = { ...before };
      if (value === null) delete after.recommendation; else after.recommendation = value;
      const { error } = await db.from("proof_sectors").update({ override: after }).eq("id", id).eq("client_domain_id", clientId);
      if (error) return { ok: false, message: error.message };
      await audit(db, clientId, by, "proof_sector_rec", id, before, after);
      return { ok: true };
    }
    case "sector_accept": {
      // Accepting a suggestion makes one planned action for next month (title and linking plan from the rules), once.
      if (!id) return { ok: false, message: "bad sector" };
      const { data: row, error: e0 } = await db.from("proof_sectors").select("id, sector, proof_item_ids, search_term, recommendation, override, detail").eq("id", id).eq("client_domain_id", clientId).maybeSingle();
      if (e0 || !row) return { ok: false, message: e0?.message ?? "sector not found" };
      const sector = row as unknown as SectorRow;
      if (sectorAccepted(sector)) return { ok: false, message: "already accepted" };
      const { data: cd, error: eCd } = await db.from("client_domains").select("business_type").eq("id", clientId).maybeSingle();
      if (eCd) return { ok: false, message: eCd.message };
      const month = nextMonthStart(new Date().toISOString().slice(0, 10));
      const full = await monthIsFull(db, clientId, month);
      if (full) return { ok: false, message: full };
      const planned = sectorAction(sector, audienceOf((cd as { business_type?: string | null } | null)?.business_type));
      const { data: made, error: e2 } = await db.from("proof_actions").insert({ ...planned, status: "planned", month, needs_client: false, created_by: by, client_domain_id: clientId }).select("id").single();
      if (e2 || !made) return { ok: false, message: e2?.message ?? "action not created" };
      const after = { ...(sector.override ?? {}), action_id: made.id, accepted_at: new Date().toISOString(), accepted_by: by };
      const { error: e3 } = await db.from("proof_sectors").update({ override: after }).eq("id", id).eq("client_domain_id", clientId);
      if (e3) {
        await db.from("proof_actions").update({ archived_at: new Date().toISOString() }).eq("id", made.id as string); // archived, never deleted
        return { ok: false, message: e3.message };
      }
      await audit(db, clientId, by, "proof_sector_accept", id, sector.override ?? {}, { ...after, month, title: planned.title });
      return { ok: true };
    }
    case "action_release": {
      // A held suggestion goes to the customer. One already done joins Work completed now, not before.
      if (!id) return { ok: false, message: "bad action" };
      const { data, error } = await db.from("proof_actions").update({ held: false, hold_reason: null }).eq("id", id).eq("client_domain_id", clientId).eq("held", true).is("archived_at", null).select("title, detail, status").maybeSingle();
      if (error || !data) return { ok: false, message: error?.message ?? "not held" };
      await audit(db, clientId, by, "proof_action_release", id, { held: true }, { held: false });
      if (data.status === "done") await logProofWork(clientId, by, data.title as string, data.detail as string | null);
      return { ok: true };
    }
    case "action_confirm_done": {
      // "Looks done, please confirm": the staff member's yes is what marks it, with the checker's evidence on the row.
      if (!id) return { ok: false, message: "bad action" };
      const { data, error } = await db.from("proof_actions").update({ status: "done", status_set_by: by }).eq("id", id).eq("client_domain_id", clientId).neq("status", "done").is("archived_at", null).select("title, detail, held").maybeSingle();
      if (error || !data) return { ok: false, message: error?.message ?? "already done" };
      await audit(db, clientId, by, "proof_action_confirm_done", id, null, { status: "done" });
      if (data.held !== true) await logProofWork(clientId, by, data.title as string, data.detail as string | null);
      return { ok: true };
    }
    case "action_checker": {
      // Hand the status back to the checker.
      if (!id) return { ok: false, message: "bad action" };
      const { error } = await db.from("proof_actions").update({ status_set_by: null }).eq("id", id).eq("client_domain_id", clientId);
      if (error) return { ok: false, message: error.message };
      await audit(db, clientId, by, "proof_action_checker", id, null, { status_set_by: null });
      return { ok: true };
    }
    case "onsite_set": {
      const madeBy = String(b.made_by) as MadeBy;
      const siteMode = String(b.site_mode) as SiteMode;
      if (!MADE_BY.includes(madeBy) || !SITE_MODES.includes(siteMode)) return { ok: false, message: "bad setting" };
      const { data: before, error: e0 } = await db.from("client_onsite").select("made_by, confirmed, uses_claude, site_mode").eq("client_domain_id", clientId).maybeSingle();
      if (e0) return { ok: false, message: e0.message };
      const row = { made_by: madeBy, confirmed: b.confirmed === true, uses_claude: b.uses_claude === true, site_mode: siteMode };
      const { error } = await db.from("client_onsite").upsert({ client_domain_id: clientId, ...row, updated_at: new Date().toISOString(), updated_by: by }, { onConflict: "client_domain_id" });
      if (error) return { ok: false, message: error.message };
      await audit(db, clientId, by, "proof_onsite_set", null, before ?? null, row);
      return { ok: true };
    }
    case "action_archive": {
      if (!id) return { ok: false, message: "bad action" };
      const { error } = await db.from("proof_actions").update({ archived_at: new Date().toISOString() }).eq("id", id).eq("client_domain_id", clientId).is("archived_at", null);
      if (error) return { ok: false, message: error.message };
      await audit(db, clientId, by, "proof_action_archive", id, null, { archived: true });
      return { ok: true };
    }
    default:
      return { ok: false, message: "unknown edit" };
  }
}
